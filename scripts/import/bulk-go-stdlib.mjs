/**
 * 批量导入整个 Go 标准库 —— 从 `https://pkg.go.dev/std` 抓包清单，逐包走四层目录导入。
 *
 * 为什么要单独一个脚本，而不是循环调 `importGoDocLink`
 * -----------------------------------------------------
 * `importGoDocLink` 是**单包**入口：读盘 → 抓取 → 解析 → 建节点 → **原子写盘** → 重建索引。
 * 标准库有 190 个包，逐个调它意味着**读 + 写 190 次 80MB 级文件**（写盘本身就是分钟级），
 * 而且中途失败会留下半批数据。本脚本改成：
 *   **读盘一次 → 内存里循环 190 次挂载 → 原子写一次 → 重建索引一次**。
 *
 * 落位靠 `resolveMergeTarget` 的**逐级 name 下钻**：库里的结构是
 * `标准库 > net > http > 常量/变量/函数/类型`，而 id 命名不规则
 * （`net` 下的 http 是 `tree_go_http`，mail 却是 `tree_go_std_net/mail`），
 * 所以只能按 name 逐段匹配。**绝不能按 id 拼路径**。
 *
 * 用法
 * ----
 *   # 隔离数据目录先验形态（强烈建议先跑这个）
 *   KNOWLEDGE_OS_DATA_DIR=.tmp-std-probe node scripts/import/bulk-go-stdlib.mjs
 *
 *   # 只导指定包
 *   node scripts/import/bulk-go-stdlib.mjs --only net/http,crypto/aes,time
 *   # 跳过已导入的（断点续跑）
 *   node scripts/import/bulk-go-stdlib.mjs --skip-existing
 *   # 写真源（破坏性：会新增约 2.5 万节点，先备份、先在隔离目录验过形态）
 *   node scripts/import/bulk-go-stdlib.mjs
 *
 * 排除清单
 * --------
 *   任何路径段含 `internal`（含 `log/internal`、`crypto/internal/boring` 这类领域内的内部包）、
 *   以及 `builtin` / `unsafe` / `vendor` / `cmd`。这些不是公开 API 面，
 *   手作子树同样没有（对齐 `parseSubdirectories` 排除 `internal` 的既有口径）。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { JSDOM } from 'jsdom';
import {
  buildGoDocNodes, mountGoDocNodes, parseGoDocPage, resolveMergeTarget,
} from './go-doc-importer.mjs';
import { fetchWebPage, writeFileAtomically } from './web-link-importer.mjs';
import { createTranslationService } from './translation.mjs';

const STD_INDEX_URL = 'https://pkg.go.dev/std';
const GO_HOST = 'pkg.go.dev';

/** 任何一段命中就整包排除（对齐手作子树「只覆盖公开 API 面」的口径） */
const EXCLUDED_SEGMENTS = new Set(['internal', 'builtin', 'unsafe', 'vendor', 'cmd']);

/**
 * 外部模块整体排除。`/std` 页面把 vendored 依赖（如 `golang.org/x/...`）也列进了包表，
 * 它们不属于标准库，且带 `@版本` 后缀访问会被 pkg.go.dev 拒（实测 HTTP 400）。
 */
const EXCLUDED_PREFIXES = ['golang.org/x', 'golang.org/toolchain', 'cmd/'];

export function isExcludedPackage(pkgPath) {
  const segments = String(pkgPath).split('/').filter(Boolean);
  if (segments.length === 0) return true;
  const lower = segments.map((part) => part.toLowerCase());
  if (lower.some((part) => EXCLUDED_SEGMENTS.has(part))) return true;
  return EXCLUDED_PREFIXES.some((prefix) => pkgPath.startsWith(prefix));
}

/** 从 `https://pkg.go.dev/std` 抽出全部公开包路径（去重、排除内部包） */
export async function listStandardLibraryPackages(options = {}) {
  const fetchImpl = options.fetchImpl ?? fetchWebPage;
  const page = await fetchImpl(STD_INDEX_URL, {});
  const doc = new JSDOM(page.content).window.document;
  const paths = new Set();
  for (const anchor of doc.querySelectorAll('a[href]')) {
    const match = /^\/([a-z0-9][a-z0-9_\/.]*)(?:@[a-z0-9.]+)?$/.exec(anchor.getAttribute('href') || '');
    if (!match) continue;
    const pkgPath = match[1];
    if (pkgPath === 'std' || isExcludedPackage(pkgPath)) continue;
    paths.add(pkgPath);
  }
  return [...paths].sort();
}

function rebuildDerivedIndex(projectRoot, dataDir, runtimeEnv) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(projectRoot, 'scripts', 'rebuild-node-index.mjs')], {
      cwd: projectRoot,
      env: { ...runtimeEnv, KNOWLEDGE_OS_DATA_DIR: dataDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', (error) => resolve({ ok: false, message: error.message }));
    child.on('close', (code) => resolve({ ok: code === 0, message: stderr.trim() }));
  });
}

function parseArgs(argv) {
  const options = {
    only: null, skipExisting: false, delayMs: 250, translate: true, version: 'go1.27.1', parent: 'tree_go_标准库',
  };
  for (const arg of argv) {
    if (arg.startsWith('--only=')) options.only = arg.slice(7).split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg.startsWith('--delay=')) options.delayMs = Number(arg.slice(8)) || 0;
    else if (arg.startsWith('--version=')) options.version = arg.slice(10);
    else if (arg.startsWith('--parent=')) options.parent = arg.slice(9);
    else if (arg === '--skip-existing') options.skipExisting = true;
    // 验证形态时关掉翻译：省掉逐条请求，也避免降级噪音掩盖真实告警
    else if (arg === '--no-translate') options.translate = false;
  }
  return options;
}

/**
 * 抓一个包的文档页，**带限流退避**。
 *
 * ⚠️ pkg.go.dev 有速率限制：并发轰 HEAD/GET 会拿到 `HTTP 429`（实测 8 并发必触发）。
 * 所以全量导入必须**串行 + 包间延时**（`--delay`，默认 250ms），且单个包命中 429 时
 * 要**指数退避后重试** —— `fetchWebPage` 自带的 1s/2s 退避对 429 远远不够
 * （限流窗口通常是分钟级）。否则 190 个包里会有一大批被误判成「包不存在」。
 */
async function fetchPackagePage(pageUrl, { wait, onRetry }) {
  const backoffs = [5_000, 15_000, 45_000];
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fetchWebPage(pageUrl, {});
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const rateLimited = /HTTP 429/.test(message);
      if (!rateLimited || attempt >= backoffs.length) throw error;
      onRetry?.(pageUrl, attempt + 1, message);
      await wait(backoffs[attempt]);
    }
  }
}

export async function importStandardLibrary(options = {}) {
  const projectRoot = path.resolve(options.projectRoot ?? process.cwd());
  const runtimeEnv = options.runtimeEnv ?? process.env;
  const dataDir = runtimeEnv.KNOWLEDGE_OS_DATA_DIR
    ? path.resolve(runtimeEnv.KNOWLEDGE_OS_DATA_DIR)
    : path.join(projectRoot, 'data');
  const report = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const onWarning = typeof options.onWarning === 'function' ? options.onWarning : () => {};
  const wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  let allPackages = options.only ?? (await listStandardLibraryPackages({ fetchImpl: options.fetchImpl }));
  if (options.only) allPackages = allPackages.filter((p) => !isExcludedPackage(p));

  report({ stage: 'read', message: '正在读取知识库数据', total: allPackages.length });
  const poolPath = path.join(dataDir, 'node-pool.json');
  const treePath = path.join(dataDir, 'tree-data.json');
  const [pool, tree] = await Promise.all([
    fs.readFile(poolPath, 'utf8').then(JSON.parse),
    fs.readFile(treePath, 'utf8').then(JSON.parse),
  ]);

  const translator = options.translate === false ? null : createTranslationService({
    engine: options.translationEngine ?? 'auto',
    runtimeEnv,
    onWarning,
  });

  const succeeded = [];
  const failed = [];
  const skipped = [];
  const merged = [];
  let created = 0;
  let totalNodes = 0;
  let totalTranslationUnits = 0;

  for (let index = 0; index < allPackages.length; index += 1) {
    const pkgPath = allPackages[index];
    const pageUrl = `https://${GO_HOST}/${pkgPath}@${options.version}`;
    try {
      const page = await fetchPackagePage(pageUrl, {
        wait,
        onRetry: (url, round, message) => report({
          stage: 'package', done: index + 1, total: allPackages.length, pkgPath,
          message: `${pkgPath} 被限流（${message}），第 ${round} 轮退避重试`,
        }),
      });
      const parsed = parseGoDocPage(page.content, pageUrl);
      const translationTotal = parsed
        ? 1 + (parsed.notes ? 1 : 0)
          + parsed.constants.length + parsed.variables.length + parsed.functions.length
          + parsed.types.length + parsed.subdirectories.length
          + parsed.types.reduce((sum, t) => sum + 1 + t.constants.length + t.variables.length + t.functions.length + t.methods.length, 0)
        : 0;
      totalTranslationUnits += translationTotal;

      if (translator && parsed.language !== 'zh') {
        // 逐条翻译；translation.mjs 内部已做熔断/降级，绝不会因翻译失败中断整批
        parsed.overview = await translator.translate(parsed.overview, parsed.language);
        if (parsed.notes) parsed.notes = await translator.translate(parsed.notes, parsed.language);
        for (const bucket of [parsed.constants, parsed.variables, parsed.functions]) {
          for (const symbol of bucket) symbol.doc = await translator.translate(symbol.doc, parsed.language);
        }
        for (const sub of parsed.subdirectories) sub.synopsis = await translator.translate(sub.synopsis, parsed.language);
        for (const type of parsed.types) {
          type.doc = await translator.translate(type.doc, parsed.language);
          for (const bucket of [type.constants, type.variables, type.functions, type.methods]) {
            for (const member of bucket) member.doc = await translator.translate(member.doc, parsed.language);
          }
        }
        parsed.translated = !translator.degraded;
      }

      const mergeTarget = resolveMergeTarget(tree, options.parent, pkgPath);
      if (!mergeTarget) throw new Error(`挂载节点 "${options.parent}" 未在目录树中找到`);
      if (options.skipExisting && mergeTarget.merged && (findChildCount(tree, mergeTarget.treeNodeId) > 0)) {
        succeeded.push({ pkgPath, skipExisting: true, treeNodeId: mergeTarget.treeNodeId });
        report({ stage: 'package', done: index + 1, total: allPackages.length, message: `${pkgPath} 已存在，跳过`, pkgPath });
        continue;
      }

      const built = buildGoDocNodes(parsed, { pkgPath, version: options.version, pageUrl, mergeIntoParent: mergeTarget.merged });
      mountGoDocNodes(pool, tree, built, mergeTarget.treeNodeId);
      totalNodes += built.stats.nodeCount;
      if (mergeTarget.merged) merged.push(pkgPath); else created += 1;
      succeeded.push({
        pkgPath, merged: mergeTarget.merged, nodeCount: built.stats.nodeCount,
        treeNodeId: mergeTarget.treeNodeId, target: mergeTarget.name,
      });
      report({
        stage: 'package', done: index + 1, total: allPackages.length, pkgPath,
        message: `${pkgPath} → ${mergeTarget.merged ? '并入 ' : '新建于 '}${mergeTarget.name}（${built.stats.nodeCount} 节点）`,
      });
    } catch (error) {
      // 单个包失败**不中断整批** —— 190 个包里一个的网络抖动不该毁掉全部
      const message = error instanceof Error ? error.message : String(error);
      // 404 = 该版本下不存在（如 `api` 在 go1.27.1 没有）⇒ 记为跳过，不是失败
      if (/HTTP 404/.test(message)) {
        skipped.push({ pkgPath, reason: message });
        report({ stage: 'package', done: index + 1, total: allPackages.length, pkgPath, message: `${pkgPath} 在 ${options.version} 不存在（404），跳过` });
      } else {
        failed.push({ pkgPath, error: message });
        report({ stage: 'package', done: index + 1, total: allPackages.length, pkgPath, message: `${pkgPath} 失败：${message}` });
      }
    }
    if (options.delayMs > 0 && index < allPackages.length - 1) await wait(options.delayMs);
  }

  report({ stage: 'write', message: '正在一次性写入数据文件' });
  await Promise.all([
    writeFileAtomically(poolPath, `${JSON.stringify(pool, null, 2)}\n`),
    writeFileAtomically(treePath, `${JSON.stringify(tree, null, 2)}\n`),
  ]);

  report({ stage: 'index', message: '正在重建派生索引' });
  const indexResult = await rebuildDerivedIndex(projectRoot, dataDir, runtimeEnv);
  if (!indexResult.ok) onWarning(`派生索引重建失败（节点已落盘，可稍后手动重建）：${indexResult.message || '未知原因'}`);

  return {
    ok: true,
    dataDir,
    packages: allPackages.length,
    succeeded: succeeded.length,
    skipped: skipped.length,
    failed: failed.length,
    mergedCount: merged.length,
    createdCount: created,
    totalNodes,
    poolSize: Object.keys(pool).length,
    translated: translator ? !translator.degraded : false,
    degraded: translator ? translator.degraded : false,
    unavailableEngines: translator ? translator.unavailableEngines : [],
    indexRebuilt: indexResult.ok,
    details: succeeded,
    skippedPackages: skipped,
    failures: failed,
  };
}

function findChildCount(tree, treeNodeId) {
  const walk = (node) => {
    if (node.id === treeNodeId) return (node.children ?? []).length;
    for (const child of node.children ?? []) {
      const found = walk(child);
      if (found !== -1) return found;
    }
    return -1;
  };
  return walk(tree);
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (invokedDirectly) {
  const options = parseArgs(process.argv.slice(2));
  const started = Date.now();
  let lastLine = '';
  const result = await importStandardLibrary({
    ...options,
    onProgress: (event) => {
      if (event.stage !== 'package') { console.log(`[${event.stage}] ${event.message}`); return; }
      lastLine = `[${event.done}/${event.total}] ${event.message}`;
      console.log(lastLine);
    },
    onWarning: (message) => console.warn(`[警告] ${message}`),
  });
  console.log('');
  console.log('=== 汇总 ===');
  console.log(`包总数        ${result.packages}`);
  console.log(`成功          ${result.succeeded}（其中已存在跳过 ${result.details.filter((d) => d.skipExisting).length}）`);
  console.log(`跳过          ${result.skipped}（该版本不存在）`);
  console.log(`失败          ${result.failed}`);
  console.log(`并入已有本体  ${result.mergedCount}`);
  console.log(`新建包节点    ${result.createdCount}`);
  console.log(`新增节点      ${result.totalNodes}（池现有 ${result.poolSize}）`);
  console.log(`翻译          ${result.translated ? '已完成' : result.degraded ? `降级为原文（不可用引擎：${result.unavailableEngines.join(',') || '未配置'}）` : '未开启'}`);
  console.log(`索引重建      ${result.indexRebuilt ? '成功' : '失败'}`);
  console.log(`数据目录      ${result.dataDir}`);
  console.log(`耗时          ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (result.skippedPackages.length) {
    console.log('');
    console.log('跳过明细（该版本不存在）:');
    for (const item of result.skippedPackages) console.log(`  ${item.pkgPath}`);
  }
  if (result.failures.length) {
    console.log('');
    console.log('失败明细:');
    for (const item of result.failures) console.log(`  ${item.pkgPath}: ${item.error}`);
  }
}
