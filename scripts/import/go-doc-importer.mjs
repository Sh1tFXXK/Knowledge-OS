/**
 * Go 文档（pkg.go.dev）链接导入 —— 把「包官方文档」铺成宇宙树的四层目录。
 *
 * 与 `web-link-importer.mjs` 的分工
 * --------------------------------
 * 通用网页导入产出的是**扁平大纲**（文章 → 章节 → 子章节，`structureMode: 'outline'`）。
 * pkg.go.dev 的文档页有稳定的官方结构（Index 的 Constants/Variables/Functions/Types
 * 分区 + 每个类型的「取值常量 / 构造函数 / 方法」子块），扁平大纲会把这份结构碾平。
 * 本模块改为**按官方分类铺四层**：
 *
 *   L1 包本体（nodeRef = k_godoc_<pkg>）
 *   L2 类别   常量 / 变量 / 函数 / 类型（group = 'API 组成'）
 *   L3 元素   每个真实 API 符号 = 一个树条目（常量符号 / 变量符号 / 包级函数 / 类型）
 *   L3.5 成员 每个类型的取值常量 / 构造函数与相关函数 / 方法，挂在类型条目下
 *   L2' 子包  官方直接子目录（group = '子包'，恒排在四个类别之后）
 *
 * 每层只做「总览 + 指路」，具体内容落在最底层卡片上 —— 与 `time`／`net` 两批手作
 * 子树的形状保持一致（字段口径见 data/node-pool.json 里的 `k_go_std_net/*`）。
 *
 * 两种落位模式（`mergeIntoParent`）
 * -------------------------------
 * 1. **新建模式**（默认）：目标目录下没有本包的本体 ⇒ 新建 L1 包节点，整棵四层挂在它下面。
 *    典型用法：把 `net/mail` 导入到 `标准库`。
 * 2. **合并模式**：「导入到」的目录**就是**本包在库里的本体（目录名 == 包名，或该目录下
 *    已有同名条目）⇒ **不新建包节点**，四个类别与子包直接成为本体的子级。
 *    典型用法：库里的 `bufio` 本已有手写卡，再导入官方文档应该**补进这张卡所在的节点**，
 *    而不是造一个 `bufio > bufio` 的同名空壳。
 *    ⛔ 本体自身的卡片**一个字节都不动**（它多半是手写的，带【坑】/页签），绝不能被官方
 *    概述整体覆盖 —— 本项目有 `rootcontent-backfill-regression` 的前车之鉴。
 *
 * 为什么解析页面而不是跑 `go doc -all`
 * -----------------------------------
 * `scripts/go-doc-parse.mjs::loadDoc()` 依赖本地 Go 工具链与可解析的模块缓存，适合
 * 离线批处理；而链接导入是**运行时由 URL 触发**的（部署环境不一定有 Go），所以这里
 * 直接抓 pkg.go.dev 的服务端渲染 HTML 来解析。页面就是官方文档本身，且天然按官方
 * 分类排版（正是我们要的四层）。
 *
 * ⚠️ 已知与手作子树的**一处口径差异**：pkg.go.dev 把「返回某个类型的函数」排在**该类型
 * 的区块**里。手作的 net 子树把其中 30 个挪进了「函数」类别（只留 6 个在类型下）；本导入
 * 器**一律跟随官方排版**（留在类型下），不做启发式搬移 —— 判据可复现，不会因包而异。
 * 该差异在「函数」类别卡片的【口径】段里明写。
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { JSDOM } from 'jsdom';
import { fetchWebPage, normalizeLanguage, writeFileAtomically } from './web-link-importer.mjs';
import { createTranslationService } from './translation.mjs';

export const GO_DOC_HOST = 'pkg.go.dev';

/**
 * 分组标签 —— 与 `src/knowledge/packageAxes.ts` 是**同一套约定**（那边是前端唯一判据源：
 * `PACKAGE_AXIS_VERTICAL_LABEL` 纵轴 / `PACKAGE_AXIS_HORIZONTAL_GROUP` 横轴）。
 * 本模块在服务端，没法直接 import TS，故此处以字面量复刻；改动请同步两处。
 */
export const API_COMPOSITION_GROUP = 'API 组成';
export const SUBPACKAGE_GROUP = '子包';

/** 类别轴：顺序即目录里的排列顺序（四个类别恒在子包之前） */
const CATEGORY_AXIS = Object.freeze([
  { key: 'constants', label: '常量', suffix: '/constants' },
  { key: 'variables', label: '变量', suffix: '/variables' },
  { key: 'functions', label: '函数', suffix: '/functions' },
  { key: 'types', label: '类型', suffix: '/types' },
]);

/** pkg.go.dev 自身不是包的页面，识别到就直接拦掉，别去抓 */
const NON_PACKAGE_PATHS = new Set(['std', 'builtin', 'cmd', '-', 'golang.org']);

const PAGE_MAX_BYTES = 24 * 1024 * 1024;

// ---------------------------------------------------------------------------
// 1. URL 识别
// ---------------------------------------------------------------------------

export function isGoDocUrl(value) {
  try {
    return new URL(String(value).trim()).hostname.toLowerCase() === GO_DOC_HOST;
  } catch {
    return false;
  }
}

/**
 * `https://pkg.go.dev/net@go1.27.1`        → { pkgPath: 'net',              version: 'go1.27.1' }
 * `https://pkg.go.dev/net/http@go1.27.1`   → { pkgPath: 'net/http',         version: 'go1.27.1' }
 * `https://pkg.go.dev/github.com/x/y@v1.2` → { pkgPath: 'github.com/x/y',   version: 'v1.2' }
 * 版本可省（`https://pkg.go.dev/net`）——此时页面上是该包的最新版。
 */
export function parseGoDocUrl(value) {
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw new Error('请输入完整的 pkg.go.dev 链接，例如 https://pkg.go.dev/net@go1.27.1');
  }
  if (url.hostname.toLowerCase() !== GO_DOC_HOST) {
    throw new Error('只支持 pkg.go.dev 的 Go 文档链接');
  }
  const raw = decodeURIComponent(url.pathname.replace(/^\/+/, '')).replace(/\/+$/, '');
  if (!raw) throw new Error('链接缺少包路径，例如 https://pkg.go.dev/net@go1.27.1');
  // 版本锚点取**最后一个** @（模块域名里不含 @，包路径里的 @ 只可能是版本分隔符）
  const at = raw.lastIndexOf('@');
  const pkgPath = (at > 0 ? raw.slice(0, at) : raw).trim();
  const version = at > 0 ? raw.slice(at + 1).trim() : '';
  if (!pkgPath) throw new Error('链接缺少包路径，例如 https://pkg.go.dev/net@go1.27.1');
  if (NON_PACKAGE_PATHS.has(pkgPath)) {
    throw new Error(`https://pkg.go.dev/${pkgPath} 不是单个包的文档页，请给出具体包路径`);
  }
  return { pkgPath, version, pageUrl: `https://${GO_DOC_HOST}/${raw}` };
}

/** 标准库判定：首段不含点（`net` / `net/http` 是官方包；`github.com/...` 不是） */
export function isStandardLibraryPackage(pkgPath) {
  return !String(pkgPath).split('/')[0].includes('.');
}

// ---------------------------------------------------------------------------
// 2. 文本工具
// ---------------------------------------------------------------------------

function cleanText(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function hasClass(element, className) {
  return Boolean(element?.classList?.contains(className));
}

/** 取**直接子级**声明代码块。必须限定直接子级 —— 类型块里还嵌着成员块的声明。 */
function directDeclaration(container) {
  for (const child of container.children) {
    if (!hasClass(child, 'Documentation-declaration')) continue;
    const pre = child.querySelector('pre');
    if (pre) return cleanText(pre.textContent);
  }
  return '';
}

/** 取**直接子级**段落（文档注释）。嵌进成员块的段落归成员，不该混进类型正文。 */
function directParagraphs(container) {
  const out = [];
  for (const child of container.children) {
    if (child.tagName !== 'P') continue;
    const text = cleanText(child.textContent);
    if (text) out.push(text);
  }
  return out.join('\n\n');
}

function directExamples(container) {
  const out = [];
  for (const details of container.children) {
    if (!hasClass(details, 'Documentation-exampleDetails')) continue;
    const code = cleanText(details.querySelector('pre.Documentation-exampleCode')?.textContent);
    if (!code) continue;
    out.push({
      name: cleanText(details.querySelector('summary')?.textContent).replace(/¶/g, '').trim(),
      code,
      output: cleanText(details.querySelector('.Documentation-exampleOutput')?.textContent),
    });
  }
  return out;
}

/**
 * 从 `const` / `var` 块里切出**导出的符号名**。
 *
 * ⛔ 不能按「一行一个符号」粗暴切：块里既有 `Name Type = value`（带类型标注），也有
 *    复合字面量的续行（`0, 0, 0, 0,` / `"k": v,`）。判据是「行首是标识符，且其后到 `=` 之间
 *    只允许出现一个类型表达式」——续行要么不以标识符开头，要么冒号先出现（被挡掉）。
 */
function symbolsInDeclaration(declaration) {
  const lines = declaration.split('\n');
  const head = lines[0] ?? '';
  const keywordMatch = /^\s*(const|var)\b/.exec(head);
  if (!keywordMatch) return [];
  const keyword = keywordMatch[1];
  const isBlock = /^\s*(?:const|var)\s*\(/.test(head);

  const exported = (name) => /^[A-Z][A-Za-z0-9_]*$/.test(name);
  const stripComment = (value) => value.replace(/\s*\/\/.*$/, '').trim();
  const collect = (name, line) => (exported(name) ? [{ name, decl: `${keyword} ${stripComment(line)}` }] : []);

  if (!isBlock) {
    const match = /^\s*(?:const|var)\s+([A-Za-z_]\w*)/.exec(head);
    return match ? collect(match[1], head) : [];
  }

  const out = [];
  const body = lines.slice(1);
  const end = body.findIndex((line) => /^\s*\)/.test(line));
  for (const line of (end >= 0 ? body.slice(0, end) : body)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) continue;
    // `Name Type = value` / `Name = value`
    const assigned = /^([A-Za-z_]\w*)(?:\s+[\w.\[\]*{}]+)?\s*=/.exec(trimmed);
    // iota 续行：光秃秃一个标识符，**可能带行尾注释**
    // （实测 net 的 `FlagBroadcast  // interface supports broadcast access capability`）
    const bare = /^([A-Za-z_]\w*)(?:\s*\/\/.*)?$/.exec(trimmed);
    const name = assigned?.[1] ?? bare?.[1];
    if (!name) continue;
    out.push(...collect(name, trimmed));
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. 页面解析
// ---------------------------------------------------------------------------

function parseOverview(section) {
  if (!section) return '';
  const clone = section.cloneNode(true);
  // 章节目录是页面导航，不是正文
  for (const nav of clone.querySelectorAll('[role="navigation"]')) nav.remove();
  const parts = [];
  for (const child of clone.children) {
    if (child.tagName === 'H3') continue;
    if (child.tagName === 'H4') {
      const title = cleanText(child.textContent).replace(/¶/g, '').trim();
      if (title) parts.push(`#### ${title}`);
      continue;
    }
    if (child.tagName === 'P') {
      const text = cleanText(child.textContent);
      if (text) parts.push(text);
      continue;
    }
    if (child.tagName === 'PRE') {
      parts.push(`\`\`\`\n${cleanText(child.textContent)}\n\`\`\``);
      continue;
    }
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      const items = [...child.querySelectorAll(':scope > li')]
        .map((li) => cleanText(li.textContent))
        .filter(Boolean);
      if (items.length) parts.push(items.map((item) => `- ${item}`).join('\n'));
    }
  }
  return parts.join('\n\n');
}

function parseNotes(doc) {
  const note = doc.querySelector('.Documentation-note');
  if (!note) return '';
  // BUG 说明是 `h3(pkg-note-BUG) + ul > li > p`；标题不重复带进卡片（卡内用【BUG】callout）
  const items = [...note.querySelectorAll('li')]
    .map((li) => cleanText(li.textContent).replace(/\s*\n\s*/g, ' '))
    .filter(Boolean);
  if (items.length) return items.map((item) => `- ${item}`).join('\n');
  const clone = note.cloneNode(true);
  for (const heading of clone.querySelectorAll('h3')) heading.remove();
  return cleanText(clone.textContent).replace(/\s*\n\s*/g, ' ');
}

/** 常量 / 变量段：`DIV.Documentation-declaration` 与紧随其后的 `P.`（块级文档）成对出现 */
function parseSymbolBlocks(section) {
  const out = [];
  if (!section) return out;
  for (const child of section.children) {
    if (!hasClass(child, 'Documentation-declaration')) continue;
    const declaration = cleanText(child.querySelector('pre')?.textContent);
    if (!declaration) continue;
    const next = child.nextElementSibling;
    const blockDoc = next?.tagName === 'P' ? cleanText(next.textContent) : '';
    for (const symbol of symbolsInDeclaration(declaration)) {
      out.push({ ...symbol, doc: blockDoc, examples: [] });
    }
  }
  return out;
}

function parsePackageFunctions(section) {
  const out = [];
  if (!section) return out;
  for (const block of section.children) {
    if (!hasClass(block, 'Documentation-function')) continue;
    const name = block.querySelector('h4')?.id ?? '';
    if (!name) continue;
    out.push({
      name,
      decl: directDeclaration(block),
      doc: directParagraphs(block),
      examples: directExamples(block),
    });
  }
  return out;
}

/** 具名类型判定（用于卡片上的「接口 / 结构体 / 其它」标注与接口成员口径） */
function typeKindOf(declaration) {
  const first = declaration.split('\n')[0] ?? '';
  if (/^type \w+ interface\b/.test(first)) return 'interface';
  if (/^type \w+ struct\b/.test(first)) return 'struct';
  if (/^type \w+ func\b/.test(first)) return 'func';
  return 'named';
}

const TYPE_KIND_LABEL = Object.freeze({
  interface: '接口',
  struct: '结构体',
  func: '函数类型',
  named: '具名类型',
});

function parseTypes(section) {
  const out = [];
  if (!section) return out;
  for (const block of section.children) {
    if (!hasClass(block, 'Documentation-type')) continue;
    const header = [...block.children].find((child) => hasClass(child, 'Documentation-typeHeader'));
    const name = header?.id ?? '';
    if (!name) continue;
    const declaration = directDeclaration(block);
    const doc = directParagraphs(block);
    const type = {
      name,
      kind: typeKindOf(declaration),
      decl: declaration,
      doc,
      examples: directExamples(block),
      constants: [],
      variables: [],
      functions: [],
      methods: [],
    };

    for (const child of block.children) {
      if (hasClass(child, 'Documentation-typeConstant') || hasClass(child, 'Documentation-typeVariable')) {
        const keyword = hasClass(child, 'Documentation-typeVariable') ? 'var' : 'const';
        const declarationText = cleanText(child.querySelector('pre')?.textContent);
        if (!declarationText) continue;
        const next = child.nextElementSibling;
        const memberDoc = next?.tagName === 'P' ? cleanText(next.textContent) : '';
        const bucket = keyword === 'var' ? type.variables : type.constants;
        for (const symbol of symbolsInDeclaration(declarationText)) {
          bucket.push({ ...symbol, doc: memberDoc, examples: [] });
        }
        continue;
      }
      const isMethod = hasClass(child, 'Documentation-typeMethod');
      if (!isMethod && !hasClass(child, 'Documentation-typeFunc')) continue;
      const memberHeader = child.querySelector('h4');
      const fullName = memberHeader?.id ?? '';
      if (!fullName) continue;
      const shortName = fullName.includes('.') ? fullName.slice(fullName.indexOf('.') + 1) : fullName;
      type[isMethod ? 'methods' : 'functions'].push({
        name: fullName,
        shortName,
        decl: directDeclaration(child),
        doc: directParagraphs(child),
        examples: directExamples(child),
      });
    }
    out.push(type);
  }
  return out;
}

/**
 * 官方直接子目录。pkg.go.dev 的 Directories 表里：
 * · 一级目录的 `data-id` 挂在该行的 `<td>` 上；
 * · 更深层级挂在 `<tr data-id>` 上（含 `/`）。
 * 只取 `td[data-id]` 且不含 `/` 的 —— 正好是官方目录的一级子包，与手作 net 子树的 7 个自包一致。
 * `internal` 是内部包，不属于公开 API 面，排除（手作子树同样没有）。
 */
function parseSubdirectories(doc) {
  const out = [];
  for (const cell of doc.querySelectorAll('td[data-id]')) {
    const relPath = cell.getAttribute('data-id') ?? '';
    if (!relPath || relPath.includes('/') || relPath.endsWith('-button')) continue;
    if (relPath === 'internal' || relPath.startsWith('internal')) continue;
    const row = cell.closest('tr');
    const link = row?.querySelector('a[href]');
    if (!link) continue;
    out.push({
      relPath,
      name: cleanText(link.textContent),
      synopsis: cleanText(row?.querySelector('.UnitDirectories-desktopSynopsis')?.textContent),
    });
  }
  return out;
}

export function parseGoDocPage(html, pageUrl = '') {
  const dom = new JSDOM(html);
  const doc = dom.window.document;
  const overview = parseOverview(doc.querySelector('.Documentation-overview'));
  if (!overview) {
    throw new Error('没有从该页面解析到包文档 —— 确认链接指向的是包文档页（形如 https://pkg.go.dev/net@go1.27.1）');
  }
  const title = cleanText(doc.querySelector('h1')?.textContent) || cleanText(pageUrl).split('/').pop() || '';
  const parsed = {
    title,
    synopsis: cleanText(doc.querySelector('.UnitHeader-synopsis')?.textContent),
    overview,
    notes: parseNotes(doc),
    constants: parseSymbolBlocks(doc.querySelector('.Documentation-constants')),
    variables: parseSymbolBlocks(doc.querySelector('.Documentation-variables')),
    functions: parsePackageFunctions(doc.querySelector('.Documentation-functions')),
    types: parseTypes(doc.querySelector('.Documentation-types')),
    subdirectories: parseSubdirectories(doc),
  };
  parsed.language = normalizeLanguage('', `${parsed.title} ${parsed.overview}`);
  parsed.stats = {
    constants: parsed.constants.length,
    variables: parsed.variables.length,
    functions: parsed.functions.length,
    types: parsed.types.length,
    typeConstants: parsed.types.reduce((sum, type) => sum + type.constants.length, 0),
    typeVariables: parsed.types.reduce((sum, type) => sum + type.variables.length, 0),
    typeFunctions: parsed.types.reduce((sum, type) => sum + type.functions.length, 0),
    methods: parsed.types.reduce((sum, type) => sum + type.methods.length, 0),
    subdirectories: parsed.subdirectories.length,
  };
  return parsed;
}

// ---------------------------------------------------------------------------
// 4. 译文层
// ---------------------------------------------------------------------------

/**
 * 翻译单元总数（概述 1 + BUG 说明 + 每个符号/子包/类型注释 + 每个成员注释）。
 * **进度上报与 `translateDocumentation` 共用同一个函数** —— 两处各算一遍必然漂移，
 * 那样进度条会走到 120% 或者永远差一截。
 */
export function countTranslationUnits(parsed) {
  return 1
    + (parsed.notes ? 1 : 0)
    + parsed.constants.length + parsed.variables.length + parsed.functions.length
    + parsed.subdirectories.length
    + parsed.types.reduce((sum, type) => (
      sum + 1 + type.constants.length + type.variables.length + type.functions.length + type.methods.length
    ), 0);
}

/**
 * 逐条翻译文档正文。**只译自然语言**（概述 / 文档注释 / 子包摘要），
 * 不碰声明、符号名与示例代码（代码译了就不是代码了）。
 * 串行 + 引擎自带节流，大包（数百条）会明显耗时 —— 前端有「翻译」开关，关掉即纯英文入库。
 *
 * ⛔ **翻译失败绝不能中断导入**：单条失败保留原文（引擎整体不可用由 `translation.mjs`
 * 内部降级处理，这里兜的是「调用方注入了自定义翻译服务」这种外部抛错）。
 * 历史上的事故正是 `translate()` 抛 `fetch failed` 一路炸穿到主入口，抓取与解析
 * 白做、零落盘 —— 见 `translation.mjs::createTranslationService` 的注释。
 */
async function translateDocumentation(parsed, translator, onProgress, onWarning) {
  const total = countTranslationUnits(parsed);
  let done = 0;
  const track = async (text) => {
    done += 1;
    if (onProgress && (done === 1 || done % 10 === 0 || done === total)) onProgress(done, total);
    if (!text) return text;
    try {
      return await translator.translate(text, parsed.language);
    } catch (error) {
      onWarning?.(`翻译失败，该条保留原文：${error?.message ?? error}`);
      return text;
    }
  };

  parsed.overview = await track(parsed.overview);
  if (parsed.notes) parsed.notes = await track(parsed.notes);
  for (const symbol of parsed.constants) symbol.doc = await track(symbol.doc);
  for (const symbol of parsed.variables) symbol.doc = await track(symbol.doc);
  for (const fn of parsed.functions) fn.doc = await track(fn.doc);
  for (const sub of parsed.subdirectories) sub.synopsis = await track(sub.synopsis);
  for (const type of parsed.types) {
    type.doc = await track(type.doc);
    for (const bucket of [type.constants, type.variables, type.functions, type.methods]) {
      for (const member of bucket) member.doc = await track(member.doc);
    }
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// 5. 建节点 / 建树
// ---------------------------------------------------------------------------

function slugifyIdentifier(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9_]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}

function slugifyPackagePath(pkgPath) {
  return String(pkgPath).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'pkg';
}

function slugifySubdirectory(relPath) {
  return String(relPath).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sub';
}

function memberSummary(type) {
  const parts = [];
  if (type.constants.length) parts.push(`取值常量 ${type.constants.length}`);
  if (type.variables.length) parts.push(`变量 ${type.variables.length}`);
  if (type.functions.length) parts.push(`构造函数与相关函数 ${type.functions.length}`);
  if (type.methods.length) parts.push(`方法 ${type.methods.length}`);
  return parts.length ? parts.join(' · ') : '0 个成员';
}

function elementIndexLine(symbol) {
  return `- **\`${symbol.name}\`** —— \`${symbol.decl.replace(/\s+/g, ' ')}\``;
}

function examplesBlock(examples) {
  const blocks = [];
  for (const example of examples) {
    const label = example.name && !/^Example$/i.test(example.name) ? `（${example.name}）` : '';
    blocks.push(`**示例**${label}：\n\n\`\`\`go\n${example.code}\n\`\`\``);
    if (example.output) blocks.push(`**输出**：\n\n\`\`\`\n${example.output}\n\`\`\``);
  }
  return blocks.join('\n\n');
}

export function buildGoDocNodes(parsed, options = {}) {
  const { pkgPath, version = '', pageUrl = '' } = options;
  const std = isStandardLibraryPackage(pkgPath);
  const tags = [`${pkgPath}`, 'go'];
  if (std) tags.push('标准库');

  const nodePrefix = `k_godoc_${slugifyPackagePath(pkgPath)}`;
  const treePrefix = `tree_godoc_${slugifyPackagePath(pkgPath)}`;
  const used = new Set();
  const claim = (suffix) => {
    let candidate = suffix;
    let attempt = 2;
    while (used.has(candidate)) {
      candidate = `${suffix}-${attempt}`;
      attempt += 1;
    }
    used.add(candidate);
    return candidate;
  };

  const nodes = [];
  const rootChildren = [];

  const pushNode = ({ suffix, label, title, rootContent, nodeTags, group, children }) => {
    const nodeId = `${nodePrefix}${suffix}`;
    const treeId = `${treePrefix}${suffix}`;
    nodes.push({
      id: nodeId,
      label,
      kind: 'concept',
      tags: nodeTags,
      card: { nodeId, title, rootContent, tabs: [] },
    });
    const treeNode = { id: treeId, name: label };
    treeNode.nodeRef = nodeId;
    if (group) treeNode.group = group;
    treeNode.children = children ?? [];
    return { nodeId, treeId, treeNode };
  };

  const stats = parsed.stats;
  const versionLabel = version ? `@${version}` : '';
  // pageUrl 本身通常已带 @版本（parseGoDocUrl 从链接原文取），别拼成 `net@go1.27.1@go1.27.1`
  const sourceRef = version && !pageUrl.endsWith(versionLabel) ? `${pageUrl}${versionLabel}` : pageUrl;

  const mergeIntoParent = options.mergeIntoParent === true;

  // ── L1 包本体 ─────────────────────────────────────────────────────────────
  // ★ **合并模式**（「导入到」的目标与包同名 ⇒ 那个目标就是本包在库里的**本体**）：
  //   **不新建包节点**，四个类别与子包直接成为目标节点的子级。
  //   不这么做就会出现 `bufio > bufio` 这种「同名子文件夹、不是本体」的空壳层。
  // ⛔ 目标节点自身的卡片**一个字节都不动** —— 它很可能是手写的（带【坑】/ 页签），
  //    绝不能被官方概述覆盖（本项目有 `rootcontent-backfill-regression` 的前车之鉴）。
  const memberTotal = stats.typeConstants + stats.typeVariables + stats.typeFunctions + stats.methods;
  const axisCounts = [
    ['常量', stats.constants],
    ['变量', stats.variables],
    ['函数', stats.functions],
    ['类型', stats.types],
  ].filter(([, count]) => count > 0);
  const memberBreakdown = [
    `取值常量 ${stats.typeConstants}`,
    stats.typeVariables ? `变量 ${stats.typeVariables}` : '',
    `构造函数与相关函数 ${stats.typeFunctions}`,
    `方法 ${stats.methods}`,
  ].filter(Boolean).join(' · ');

  let root = null;
  if (!mergeIntoParent) {
    const structureSentence = axisCounts.length
      ? `**本包的 API 面按官方分类物化为 ${axisCounts.length} 个子节点**：${axisCounts.map(([label, count]) => `**${label}**（${count}）`).join('／')}`
        + (memberTotal ? `；类型下另有 **${memberTotal}** 个成员（${memberBreakdown}）` : '')
        + (stats.subdirectories
          ? `；还有 **${stats.subdirectories}** 个官方直接子包（${parsed.subdirectories.map((sub) => `\`${sub.name}\``).join('／')}）`
          : '')
        + '。'
      : '';
    root = pushNode({
      suffix: '',
      label: parsed.title || pkgPath,
      title: pkgPath,
      rootContent: [
        parsed.overview,
        structureSentence,
        parsed.notes ? `【BUG】${parsed.notes}` : '',
        `**来源**：${sourceRef}`,
      ].filter(Boolean).join('\n\n'),
      nodeTags: tags,
    });
  }
  const rootTreeId = root ? root.treeId : treePrefix;
  const rootNodeId = root ? root.nodeId : nodePrefix;

  // ── L2 类别 + L3 元素 + L3.5 成员 ─────────────────────────────────────────
  const categoriesWithContent = CATEGORY_AXIS.filter((axis) => stats[axis.key] > 0);
  const categoryTreeIds = new Map();

  for (const axis of categoriesWithContent) {
    const suffix = claim(axis.suffix);
    const label = axis.label;

    let rootContentCategory = '';
    if (axis.key === 'constants' || axis.key === 'variables') {
      const symbols = parsed[axis.key];
      rootContentCategory = [
        `本包导出${label}共 **${symbols.length}** 个，逐个见本节点的子条目。`,
        symbols.slice(0, 80).map(elementIndexLine).join('\n'),
        symbols.length > 80 ? `……其余 ${symbols.length - 80} 个见子条目。` : '',
        '【口径】pkg.go.dev 把常量／变量按 `const`／`var` **块**给出，页面 Index 只列「Constants」「Variables」一项、不列单个符号；这里按**块内符号**逐个展开，与手作 std 子树的粒度一致。块级注释（同一块内多个符号共用）重复出现在各符号卡片的「说明」里。',
      ].filter(Boolean).join('\n\n');
    } else if (axis.key === 'functions') {
      const functions = parsed.functions;
      rootContentCategory = [
        `本包包级函数共 **${functions.length}** 个，逐个见本节点的子条目。`,
        functions.slice(0, 80).map(elementIndexLine).join('\n'),
        functions.length > 80 ? `……其余 ${functions.length - 80} 个见子条目。` : '',
        `【口径】**返回某个类型的函数不在这里**，而在该类型的「构造函数与相关函数」区块（pkg.go.dev 的排版规则）：本包共 ${stats.typeFunctions} 个这样的函数，作为对应类型节点的子条目出现 —— 同一函数不会在「函数」与「类型」两处重复。接口的方法写在接口声明里，不单列子条目。`,
      ].filter(Boolean).join('\n\n');
    } else {
      const types = parsed.types;
      rootContentCategory = [
        `本包导出类型共 **${types.length}** 个，连同它们的 **${memberTotal}** 个成员（取值常量 ${stats.typeConstants} · 构造函数与相关函数 ${stats.typeFunctions} · 方法 ${stats.methods}${stats.typeVariables ? ` · 变量 ${stats.typeVariables}` : ''}）逐个见本节点的子条目。`,
        types.slice(0, 80).map((type) => {
          const members = type.constants.length + type.variables.length + type.functions.length + type.methods.length;
          return `- **\`${type.name}\`**（${TYPE_KIND_LABEL[type.kind]}）—— ${members ? `${members} 个成员（${memberSummary(type)}）` : '无成员'}`;
        }).join('\n'),
        types.length > 80 ? `……其余 ${types.length - 80} 个见子条目。` : '',
        '【口径】接口的成员写在声明里，**不单列子条目**（pkg.go.dev 亦不在接口下列成员块）；结构体／具名类型的方法与「构造函数与相关函数」逐个列出。',
      ].filter(Boolean).join('\n\n');
    }

    const memberChildren = [];
    const category = pushNode({
      suffix,
      label,
      title: `${pkgPath} · ${label}`,
      rootContent: rootContentCategory,
      nodeTags: [`${pkgPath}${axis.suffix}`, 'go', ...(std ? ['标准库'] : [])],
      group: API_COMPOSITION_GROUP,
      children: memberChildren,
    });
    categoryTreeIds.set(axis.key, category.treeId);
    rootChildren.push(category.treeNode);

    if (axis.key === 'constants' || axis.key === 'variables') {
      const categorySlug = axis.suffix.replace('/', '');
      for (const symbol of parsed[axis.key]) {
        const elementSuffix = claim(`${axis.suffix}/${slugifyIdentifier(symbol.name)}`);
        const symbolSlug = elementSuffix.slice(axis.suffix.length + 1);
        const rootContent = [
          `**声明**：\`${symbol.decl.replace(/\s+/g, ' ')}\``,
          `**归属**：包级${label}`,
          symbol.doc ? `**说明**：${symbol.doc}` : '',
        ].filter(Boolean).join('\n\n');
        const element = pushNode({
          suffix: elementSuffix,
          label: symbol.name,
          title: `${pkgPath} · ${symbol.name}`,
          rootContent,
          nodeTags: [`${pkgPath}/${categorySlug}`, `${pkgPath}/${symbolSlug}`, 'go', ...(std ? ['标准库'] : [])],
        });
        memberChildren.push(element.treeNode);
      }
      continue;
    }

    if (axis.key === 'functions') {
      for (const fn of parsed.functions) {
        const elementSuffix = claim(`${axis.suffix}/${slugifyIdentifier(fn.name)}`);
        const fnSlug = elementSuffix.slice(axis.suffix.length + 1);
        const rootContent = [
          `**签名**：\`${fn.decl.replace(/\s+/g, ' ')}\``,
          '**归属**：包级函数',
          fn.doc,
          examplesBlock(fn.examples),
        ].filter(Boolean).join('\n\n');
        const element = pushNode({
          suffix: elementSuffix,
          label: fn.name,
          title: `${pkgPath} · ${fn.name}`,
          rootContent,
          nodeTags: [`${pkgPath}/functions`, `${pkgPath}/${fnSlug}`, 'go', ...(std ? ['标准库'] : [])],
        });
        memberChildren.push(element.treeNode);
      }
      continue;
    }

    // 类型：类型节点下挂成员
    for (const type of parsed.types) {
      const typeSuffix = claim(`${axis.suffix}/${slugifyIdentifier(type.name)}`);
      const typeSlug = typeSuffix.slice(axis.suffix.length + 1);
      const memberChildrenOfType = [];
      const rootContent = [
        '**声明**：',
        `\`\`\`go\n${type.decl}\n\`\`\``,
        type.doc,
        `**成员**：${memberSummary(type)}，见本节点的子条目。`,
        examplesBlock(type.examples),
      ].filter(Boolean).join('\n\n');
      const typeNode = pushNode({
        suffix: typeSuffix,
        label: type.name,
        title: `${pkgPath} · ${type.name}`,
        rootContent,
        nodeTags: [`${pkgPath}/types`, `${pkgPath}/${typeSlug}`, 'go', ...(std ? ['标准库'] : [])],
        children: memberChildrenOfType,
      });
      memberChildren.push(typeNode.treeNode);

      const pushMember = (member, kind) => {
        const memberSlug = slugifyIdentifier(`${type.name}-${member.shortName ?? member.name}`);
        const memberSuffix = claim(`/method/${memberSlug}`);
        const memberRootContent = [
          `**签名**：\`${member.decl.replace(/\s+/g, ' ')}\``,
          `**归属**：\`${type.name}\`（${TYPE_KIND_LABEL[type.kind]}）· ${kind}`,
          member.doc,
          examplesBlock(member.examples),
        ].filter(Boolean).join('\n\n');
        const memberNode = pushNode({
          suffix: memberSuffix,
          label: member.name,
          title: `${pkgPath} · ${member.name}`,
          rootContent: memberRootContent,
          nodeTags: [`${pkgPath}/method`, `${pkgPath}/${memberSlug}`, 'go', ...(std ? ['标准库'] : [])],
        });
        memberChildrenOfType.push(memberNode.treeNode);
      };

      for (const constant of type.constants) {
        pushMember(
          { name: `${type.name}.${constant.name}`, shortName: `${type.name}-${constant.name}`, decl: constant.decl, doc: constant.doc, examples: [] },
          '取值常量',
        );
      }
      for (const variable of type.variables) {
        pushMember(
          { name: `${type.name}.${variable.name}`, shortName: `${type.name}-${variable.name}`, decl: variable.decl, doc: variable.doc, examples: [] },
          '变量',
        );
      }
      for (const fn of type.functions) pushMember(fn, '构造函数与相关函数');
      for (const method of type.methods) pushMember(method, '方法');
    }
  }

  // ── L2' 子包（恒排在四个类别之后）─────────────────────────────────────────
  for (const sub of parsed.subdirectories) {
    const suffix = claim(`/${slugifySubdirectory(sub.relPath)}`);
    const subPath = `${pkgPath}/${sub.relPath}`;
    const subNode = pushNode({
      suffix,
      label: sub.name,
      title: subPath,
      rootContent: [sub.synopsis, `**来源**：https://${GO_DOC_HOST}/${subPath}${versionLabel}`].filter(Boolean).join('\n\n'),
      nodeTags: [subPath, 'go', ...(std ? ['标准库'] : [])],
      group: SUBPACKAGE_GROUP,
    });
    rootChildren.push(subNode.treeNode);
  }

  if (root) root.treeNode.children = rootChildren;

  const elementCount = stats.constants + stats.variables + stats.functions + stats.types;
  const totalMembers = stats.typeConstants + stats.typeVariables + stats.typeFunctions + stats.methods;

  return {
    nodes,
    /**
     * 实际要挂到目标节点下的树条目。
     * 新建模式 = `[包节点]`（包节点自己带着四个类别与子包）；
     * 合并模式 = `[四个类别…, 子包…]`（直接摊在已有本体下，没有包节点这一层）。
     */
    mountedChildren: root ? [root.treeNode] : rootChildren,
    merged: mergeIntoParent,
    rootTreeId,
    rootNodeId,
    categories: categoriesWithContent.map((axis) => axis.label),
    structureMode: 'go-doc',
    stats: {
      ...stats,
      elementCount,
      memberCount: totalMembers,
      nodeCount: nodes.length,
    },
  };
}

// ---------------------------------------------------------------------------
// 6. 幂等挂载
// ---------------------------------------------------------------------------

function findTreeNodeById(tree, treeNodeId) {
  if (tree.id === treeNodeId) return tree;
  for (const child of tree.children ?? []) {
    const found = findTreeNodeById(child, treeNodeId);
    if (found) return found;
  }
  return null;
}

function findTreeParent(tree, nodeId, parent = null) {
  if (tree.id === nodeId) return parent;
  for (const child of tree.children ?? []) {
    const found = findTreeParent(child, nodeId, tree);
    if (found) return found;
  }
  return null;
}

/**
 * 摘掉上一轮导入留下的树条目。判据是 **`rootTreeId` 与 `rootTreeId + '/'` 前缀**，
 * 因为同一个包在不同落位模式下留痕不同：
 *   - 新建模式：留一个 `tree_godoc_<pkg>` 空壳节点（含其整棵子树）；
 *   - 合并模式：四个类别与子包**直接摊在本体下**，id 形如 `tree_godoc_<pkg>/constants`。
 * 两种都要清，否则换挂载目录后会留孤儿，或本体下叠出两份同名类别。
 * 前缀判据必须带 `/` —— 否则导入 `net` 会连带把 `net/mail` 的条目一起摘掉。
 */
function detachSubtree(tree, rootTreeId) {
  const prefix = `${rootTreeId}/`;
  let removed = 0;
  const walk = (node) => {
    if (!node.children) return;
    node.children = node.children.filter((child) => {
      const owned = child.id === rootTreeId || child.id.startsWith(prefix);
      if (owned) removed += 1;
      return !owned;
    });
    for (const child of node.children) walk(child);
  };
  walk(tree);
  return removed;
}

/**
 * 挂载（幂等）：同一包的重复导入 = **整棵子树重建**。
 * 先把旧条目从它当前所在位置摘掉（用户可能换了挂载目录），再挂到目标下；
 * 池里按 `k_godoc_<pkg>` 前缀清干净，不留上一轮的孤儿节点。
 *
 * `parentTreeNodeId` 由调用方决定：新建模式传**目录**，合并模式传**本体节点**。
 */
export function mountGoDocNodes(pool, tree, built, parentTreeNodeId) {
  const parent = findTreeNodeById(tree, parentTreeNodeId);
  if (!parent) {
    throw new Error(`父目录 treeNodeId="${parentTreeNodeId}" 未在目录树中找到`);
  }
  // 先做自身包含检查，再摘旧条目 —— 反过来的话，若目标是上一轮留下的空壳，
  // 会先把它从树上摘掉、再把新内容挂进一个已经不在树里的对象。
  if (parent.id === built.rootTreeId || parent.id.startsWith(`${built.rootTreeId}/`)) {
    throw new Error(`不能把「${built.rootNodeId}」导入到它自己（或它自己的子目录）里面`);
  }
  detachSubtree(tree, built.rootTreeId);

  const nodePrefix = built.rootNodeId;
  for (const id of Object.keys(pool)) {
    if (id === nodePrefix || id.startsWith(`${nodePrefix}/`)) delete pool[id];
  }
  for (const node of built.nodes) pool[node.id] = node;

  parent.children ??= [];

  // ★ **并入已有同轴子节点，而不是在本体下再挂一套同名节点。**
  // 库里的手作子树已经按官方分类铺好了四个轴（`tree_go_std_net/constants` 等），
  // 而 godoc 自建的轴在**另一个 id 命名空间**（`tree_godoc_net/constants`）。
  // 两者 name 完全相同、内容完全重复 ⇒ 直接 push 会让树上出现
  //   `net > 常量 ×2 · http ×2 · mail ×2 …`（实测 20 个领域节点、97 个冗余条目）。
  // 所以并入模式下：按 **name**（官方分类标签）找已有同轴节点，命中就挂进去。
  // ⛔ 判据只能用 name —— id 命名不规则（`net` 下 http 是 `tree_go_http`，
  //    mail 却是 `tree_go_std_net/mail`），拼 id 必错。
  const nameOf = (node) => (typeof node?.name === 'string' ? node.name.trim() : '');
  const isOwnShell = (node) => String(node?.id ?? '').startsWith(`${built.rootTreeId}/`);
  const mounted = [];

  for (const child of built.mountedChildren) {
    // 包级子包（`net/http` 这种）也可能是领域节点下已有的领域分支（`net > http`）
    const existing = built.merged
      ? (parent.children ?? []).find((node) => !isOwnShell(node) && nameOf(node) === nameOf(child))
      : null;
    if (existing) {
      const grandChildren = child.children ?? [];
      existing.children ??= [];
      for (const grandChild of grandChildren) {
        // 同理：元素级（`aes > functions`）也要并进已有同轴节点
        const existingAxis = (existing.children ?? [])
          .find((node) => !String(node?.id ?? '').startsWith(`${built.rootTreeId}/`)
            && nameOf(node) === nameOf(grandChild));
        if (existingAxis) {
          existingAxis.children ??= [];
          existingAxis.children.push(...(grandChild.children ?? []));
        } else {
          existing.children.push(grandChild);
        }
      }
      continue;
    }
    mounted.push(child);
  }

  parent.children.push(...mounted);
}

/**
 * 判断「导入到」的目录是不是本包在库里的**本体**，返回实际落位的节点。
 *
 * ⛔ **必须按包路径逐级下钻，不能只看直接子级、也不能按 id 拼**。
 * 库里的领域结构是「标准库 > net > http」这种两级，而 id 命名**不规则**：
 * `net` 下的 http 是 `tree_go_http`，而 mail 是 `tree_go_std_net/mail`
 * （同一个领域节点下两种风格）。所以唯一的可靠判据是 **name 逐段匹配**：
 *
 *   `net/http` ⇒ 先在「导入到」下找 name=`net` ⇒ 再在它下面找 name=`http`
 *              ⇒ 命中 `tree_go_http` ⇒ **合并**（官方四层摊进这个已有节点）
 *   `crypto/aes` ⇒ `标准库 > crypto > aes` ⇒ 合并
 *   `time`      ⇒ 直接命中 `tree_go_time` ⇒ 合并（单段包就是老逻辑）
 *   `api`       ⇒ 下钻到最后一段没命中 ⇒ **新建**，挂在「导入到」下
 *
 * 早先只看直接子级 ⇒ `net/http` 的本体藏在 `net` 下一层看不见 ⇒ 判成「无同名本体」
 * ⇒ 在 `标准库` 下另建一个 `tree_godoc_net_http` ⇒ **同一个包在树上出现两次**。
 *
 * 中间段缺失（本该有 `net` 却没有）时**不自动补建领域链**，退回挂在当前层并保持新建模式 ——
 * 自动造领域节点会凭空造出用户没规划过的分类，判据必须可复现、不擅自决策。
 *
 * `tree_godoc_*` 是导入器自己的命名空间，永远不是「本体」：
 *   用户若恰好选中上一轮导入留下的同名空壳（它的名字也叫 `bufio`），要**上溯一层**再判断，
 *   否则会「合并进空壳」，等于把同名套娃原样保留下来。
 */
export function resolveMergeTarget(tree, requestedId, pkgPath) {
  let target = findTreeNodeById(tree, requestedId);
  if (!target) return null;
  if (target.id.startsWith('tree_godoc_')) {
    const up = findTreeParent(tree, target.id);
    if (up) target = up;
  }

  const nameOf = (node) => (typeof node.name === 'string' ? node.name.trim().toLowerCase() : '');
  const isOwnShell = (node) => node.id.startsWith('tree_godoc_');
  const findChildByName = (node, name) => (node.children ?? [])
    .find((child) => nameOf(child) === name && !isOwnShell(child));

  const segments = String(pkgPath).split('/').map((part) => part.trim().toLowerCase()).filter(Boolean);
  if (!segments.length) segments.push(String(pkgPath).toLowerCase());

  let cursor = target;
  for (let index = 0; index < segments.length; index += 1) {
    const hit = findChildByName(cursor, segments[index]);
    if (hit) {
      cursor = hit;
      continue;
    }
    // 本体不存在 ⇒ 新建模式，挂在**当前已下钻到的这一层**下。
    // （中间段缺失也走这里：宁可平铺，也不凭空造领域节点。）
    return {
      treeNodeId: cursor.id,
      nodeRef: null,
      merged: false,
      name: cursor.name,
      missingSegment: segments[index],
    };
  }
  return { treeNodeId: cursor.id, nodeRef: cursor.nodeRef, merged: true, name: cursor.name };
}

// ---------------------------------------------------------------------------
// 7. 笔记文件
// ---------------------------------------------------------------------------

function slugifyFileSegment(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'pkg';
}

function buildNoteMarkdown(parsed, options) {
  const { pkgPath, version, pageUrl, createdOn } = options;
  const frontMatter = [
    '---',
    `title: ${JSON.stringify(pkgPath)}`,
    `source_url: ${JSON.stringify(pageUrl)}`,
    `source_language: ${JSON.stringify(parsed.language)}`,
    `translated_to: ${parsed.translated ? JSON.stringify('zh-CN') : 'null'}`,
    `imported_at: ${JSON.stringify(createdOn)}`,
    'structure_mode: "go-doc"',
    `package_path: ${JSON.stringify(pkgPath)}`,
    `package_version: ${version ? JSON.stringify(version) : 'null'}`,
    `node_count: ${parsed.stats.constants + parsed.stats.variables + parsed.stats.functions + parsed.stats.types}`,
    '---',
  ].join('\n');

  const lines = [frontMatter, '', `# ${pkgPath}`, '', parsed.overview];
  const emitSymbols = (label, symbols) => {
    if (!symbols.length) return;
    lines.push('', `## ${label}`);
    for (const symbol of symbols) {
      lines.push('', `### ${symbol.name}`, '', `\`${symbol.decl.replace(/\s+/g, ' ')}\``);
      if (symbol.doc) lines.push('', symbol.doc);
    }
  };
  emitSymbols('常量', parsed.constants);
  emitSymbols('变量', parsed.variables);
  emitSymbols('函数', parsed.functions);
  if (parsed.types.length) {
    lines.push('', '## 类型');
    for (const type of parsed.types) {
      lines.push('', `### ${type.name}`, '', '```go', type.decl, '```');
      if (type.doc) lines.push('', type.doc);
      emitSymbols('取值常量', type.constants);
      emitSymbols('变量', type.variables);
      emitSymbols('构造函数与相关函数', type.functions);
      emitSymbols('方法', type.methods);
    }
  }
  if (parsed.subdirectories.length) {
    lines.push('', '## 官方直接子包');
    for (const sub of parsed.subdirectories) {
      lines.push('', `### ${sub.name}`, '', sub.synopsis || '_（页面未提供摘要）_');
    }
  }
  if (parsed.notes) lines.push('', '## BUG 说明', '', parsed.notes);
  return `${lines.join('\n').trim()}\n`;
}

// ---------------------------------------------------------------------------
// 8. 派生索引
// ---------------------------------------------------------------------------

/**
 * 重建 `data/node-index.json`（派生文件）。
 * 首屏只拉索引 + 目录树；索引不刷新时新节点在标签库 / 节点检索里是**看不见的**
 * （点开目录还能靠 `/api/node` 兜底，但那不是完整可用）。失败不致命 —— 只提示。
 */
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

// ---------------------------------------------------------------------------
// 9. 主入口
// ---------------------------------------------------------------------------

export async function importGoDocLink(options) {
  const projectRoot = path.resolve(options.projectRoot ?? process.cwd());
  const runtimeEnv = options.runtimeEnv ?? process.env;
  const dataDir = runtimeEnv.KNOWLEDGE_OS_DATA_DIR
    ? path.resolve(runtimeEnv.KNOWLEDGE_OS_DATA_DIR)
    : path.join(projectRoot, 'data');

  if (!options.parentTreeNodeId) throw new Error('请选择要挂载的项目目录');
  const { pkgPath, version, pageUrl } = parseGoDocUrl(options.url);
  // 进度上报：导入在**后台任务**里跑（前端弹窗不再锁死），所以阶段要报出来，
  // 否则用户面对一个几分钟没反应的界面会以为卡死了。见 scripts/import/link-import-api.mjs。
  const report = typeof options.onProgress === 'function' ? options.onProgress : () => {};

  report({ stage: 'read', message: '正在读取知识库数据' });
  const poolPath = path.join(dataDir, 'node-pool.json');
  const treePath = path.join(dataDir, 'tree-data.json');
  const [pool, tree] = await Promise.all([
    fs.readFile(poolPath, 'utf8').then(JSON.parse),
    fs.readFile(treePath, 'utf8').then(JSON.parse),
  ]);

  report({ stage: 'fetch', message: `正在抓取 ${GO_DOC_HOST} 文档页` });
  const page = await fetchWebPage(pageUrl, { maxBytes: PAGE_MAX_BYTES });
  report({ stage: 'parse', message: '正在解析官方分类结构（常量／变量／函数／类型／子包）' });
  const parsed = parseGoDocPage(page.content, pageUrl);

  // ★ 用 **pkgPath**（不是页面标题）做落位判据：`net/http` 要按 `net` → `http`
  //   两级 name 逐段下钻，才能找到藏在领域节点下一层的那个本体。详见 resolveMergeTarget。
  const mergeTarget = resolveMergeTarget(tree, options.parentTreeNodeId, pkgPath);
  if (!mergeTarget) {
    throw new Error(`挂载目录 treeNodeId="${options.parentTreeNodeId}" 未在目录树中找到`);
  }

  const shouldTranslate = options.translate !== false && parsed.language !== 'zh';
  let translator = null;
  if (shouldTranslate) {
    translator = options.translationService ?? createTranslationService({
      engine: options.translationEngine ?? 'auto',
      // 自建翻译服务的地址（`KNOWLEDGE_OS_TRANSLATE_ENDPOINT`）从**运行时 env** 读，
      // 所以 dev server / 线上都能用环境变量配，不用改代码。
      runtimeEnv,
      onWarning: options.onWarning,
    });
    const translationTotal = countTranslationUnits(parsed);
    const translationMessage = '正在逐条翻译文档正文（大包耗时较长）';
    report({ stage: 'translate', message: translationMessage, done: 0, total: translationTotal });
    await translateDocumentation(
      parsed,
      translator,
      (done, total) => {
        report({ stage: 'translate', message: translationMessage, done, total });
        options.onTranslationProgress?.(done, total);
      },
      options.onWarning,
    );
  }
  // ★ **如实回报**：引擎全挂时 `translator.degraded` 为真 —— 正文其实还是原文，
  //   结果面板里不能写「en → 中文」（那是假话），笔记的 `translated_to` 也不能说谎。
  const actuallyTranslated = shouldTranslate && !translator?.degraded;
  if (shouldTranslate && translator?.degraded) {
    report({
      stage: 'translate',
      message: `翻译引擎不可用，已保留原语言入库（${translator.degradedReason ?? '未知原因'}）`,
    });
  }
  parsed.translated = actuallyTranslated;

  // 合并模式：目标就是本包在库里的本体 ⇒ 不新建包节点，四个类别与子包直接成为它的子级。
  // 合并**不碰本体卡片**（它多半是手写的），只往它下面加树条目与池节点。
  const mergeIntoParent = mergeTarget.merged;
  const built = buildGoDocNodes(parsed, { pkgPath, version, pageUrl, mergeIntoParent });
  mountGoDocNodes(pool, tree, built, mergeTarget.treeNodeId);
  report({
    stage: 'build',
    message: mergeIntoParent
      ? `正在把 ${built.stats.nodeCount} 个节点并入已有本体「${mergeTarget.name}」`
      : `正在生成 ${built.stats.nodeCount} 个节点`,
  });

  const createdOn = (options.now ?? new Date()).toISOString().slice(0, 10);
  const noteMarkdown = buildNoteMarkdown(parsed, { pkgPath, version, pageUrl, createdOn });
  const notesDirectory = path.join(projectRoot, 'docs', 'notes');
  const notesPath = path.join(
    notesDirectory,
    `godoc-${slugifyFileSegment(pkgPath)}-${crypto.createHash('sha256').update(pageUrl).digest('hex').slice(0, 6)}.md`,
  );

  report({ stage: 'write', message: '正在写入数据文件与笔记' });
  await Promise.all([
    writeFileAtomically(poolPath, `${JSON.stringify(pool, null, 2)}\n`),
    writeFileAtomically(treePath, `${JSON.stringify(tree, null, 2)}\n`),
    writeFileAtomically(notesPath, noteMarkdown),
  ]);

  report({ stage: 'index', message: '正在重建派生索引' });
  const indexResult = await rebuildDerivedIndex(projectRoot, dataDir, runtimeEnv);
  if (!indexResult.ok) {
    options.onWarning?.(`派生索引重建失败（不影响已落盘的节点，可稍后手动重建）：${indexResult.message || '未知原因'}`);
  }

  return {
    ok: true,
    // 合并模式下 `k_godoc_<pkg>` 这个包节点**根本没建**，返回它会给前端一个悬空 id；
    // 此时应返回**已有本体**的 nodeRef（树条目上 `nodeRef` 指向的那个节点）。
    nodeId: mergeTarget.merged ? mergeTarget.nodeRef : built.rootNodeId,
    // 实际落位：合并模式下导入的是**已有本体**，返回它的 treeId（前端据此高亮/跳转）
    treeNodeId: mergeTarget.merged ? mergeTarget.treeNodeId : built.rootTreeId,
    merged: mergeTarget.merged,
    mergedInto: mergeTarget.merged
      ? { treeNodeId: mergeTarget.treeNodeId, nodeId: mergeTarget.nodeRef, name: mergeTarget.name }
      : null,
    title: parsed.title || pkgPath,
    sourceUrl: pageUrl,
    sourceHost: GO_DOC_HOST,
    language: parsed.language,
    translated: actuallyTranslated,
    nodeCount: built.stats.nodeCount,
    rootCount: mergeTarget.merged ? 0 : 1,
    relationCount: 0,
    sectionCount: built.stats.elementCount,
    questionCount: 0,
    categories: built.categories,
    structureMode: built.structureMode,
    markdownPath: path.relative(projectRoot, notesPath).replace(/\\/g, '/'),
    packagePath: pkgPath,
    packageVersion: version,
    elementCount: built.stats.elementCount,
    memberCount: built.stats.memberCount,
    subpackageCount: built.stats.subdirectories,
  };
}
