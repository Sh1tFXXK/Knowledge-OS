#!/usr/bin/env node
/**
 * 生成某个 Go 包的完整文档：包概述 + API 索引 + 常量/变量/函数/类型说明 + 官方示例。
 *
 * 用法：
 *   node scripts/extract-go-pkg-doc.mjs <包导入路径> [选项]
 *
 * 选项：
 *   --examples-notes <file>  示例配置（分组/中文要点/附录），格式同 extract-go-pkg-examples
 *   --out <dir>              输出目录（默认 outputs）
 *   --slug <name>            输出文件主体名（默认 <pkg>-doc）
 *   --page-url <url>         pkg.go.dev 页面地址（用于标注与核对）
 *   --page-api <file>        页面 Index 符号清单（JSON 字符串数组），用于逐条核对 API
 *   --zh <file>              译文层（指针→译文，见 go-doc-zh.mjs），产出中文正文
 *   --zh-bilingual           中文正文下附带可折叠的英文原文
 *
 * 产出：<out>/<slug>.{md,html,json}
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadDoc } from './go-doc-parse.mjs';
import { loadExamples } from './go-examples-parse.mjs';
import { applyZh } from './go-doc-body.mjs';

// ---------- 参数 ----------
const argv = process.argv.slice(2);
const pkg = argv.find((a) => !a.startsWith('--'));
if (!pkg || pkg === '--help' || pkg === '-h') {
  console.error('用法: node scripts/extract-go-pkg-doc.mjs <包导入路径> [--examples-notes <file>] [--out <dir>] [--slug <name>] [--page-url <url>] [--page-api <file>] [--zh <file>] [--zh-bilingual]');
  process.exit(1);
}
const getOpt = (name, dflt = null) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const notesPath = getOpt('--examples-notes');
const outDir = path.resolve(getOpt('--out', 'outputs'));
const zhPath = getOpt('--zh');
const zhBilingual = argv.includes('--zh-bilingual');
const outSlug = getOpt('--slug', pkg.replace(/\//g, '-') + '-doc' + (zhPath ? '-zh' : ''));
const pageUrl = getOpt('--page-url', `https://pkg.go.dev/${pkg}`);
const pageApiPath = getOpt('--page-api');

const doc = loadDoc(pkg);
const ex = loadExamples(pkg);

// ---------- 示例配置 ----------
const notes = {};
let groups = [{ title: '示例', desc: '按源码出现顺序。', keys: ex.examples.map((e) => e.name) }];
let appendix = null;
let exampleTitle = null;
if (notesPath) {
  const cfg = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
  if (cfg.groups) groups = cfg.groups;
  if (cfg.appendix) appendix = cfg.appendix;
  if (cfg.title) exampleTitle = cfg.title;
  Object.assign(notes, cfg.notes || {});
  const known = new Set(ex.examples.map((e) => e.name));
  const covered = new Set(groups.flatMap((g) => g.keys));
  const missing = ex.examples.map((e) => e.name).filter((n) => !covered.has(n));
  const extra = [...covered].filter((n) => !known.has(n));
  if (missing.length) throw new Error('示例配置未覆盖: ' + missing.join(', '));
  if (extra.length) throw new Error('示例配置引用了不存在的示例: ' + extra.join(', '));
}
const exByName = new Map(ex.examples.map((e) => [e.name, e]));
const groupedEx = groups.map((g) => ({
  title: g.title,
  desc: g.desc || '',
  items: g.keys.map((k) => ({ ...exByName.get(k), note: notes[k] || '' })),
}));

// ---------- 类型分组：把方法/常量块/变量归到各自类型下 ----------
const typeGroups = [];
const packageVars = [];
// ⚠️ 两段都要遍历：
//   · TYPES 段里既有 `type X` 声明，也有「**声明类型**是本包类型」的 `var X *T`
//     （go doc 把这种 var 排在该类型下面，time 的 `var Local *Location` 即如此）；
//   · `var ( ... )` 块则**一律**排进 VARIABLES 段，不会出现在 TYPES 段里。
//   ⛔ 只遍历 doc.types ⇒ 整包的包级变量块全丢（net@go1.27.1 实测：5 处 var 全丢，
//      报告成「包级变量 0」，而实际有 IPv4bcast / IPv6zero / DefaultResolver / ErrClosed …）。
for (const [e, inTypes] of [
  ...doc.types.map((e) => [e, true]),
  ...doc.variables.map((e) => [e, false]),
]) {
  const tm = /^type (\w+)/.exec(e.head);
  if (tm) {
    typeGroups.push({ name: tm[1], decl: e.head, doc: e.doc, related: [], methods: [], consts: [], vars: [] });
    continue;
  }
  if (/^var /.test(e.head)) { packageVars.push(e); continue; }
  if (!inTypes) continue; // VARIABLES 段不该出现别的形状，防御性跳过，别误挂到最后一个类型下
  const cur = typeGroups[typeGroups.length - 1];
  if (!cur) continue;
  if (/^const /.test(e.head)) cur.consts.push(e);
  else if (/^func \(/.test(e.head)) cur.methods.push(e); // 有接收者 = 方法
  else cur.related.push(e); // 无接收者但返回该类型 = 构造函数/相关函数
}

// ---------- API 核对 ----------
const apiReport = { pageCount: 0, localCount: 0, missing: [], extra: [], ok: false, pageApiProvided: !!pageApiPath };
if (pageApiPath) {
  const pageApi = JSON.parse(fs.readFileSync(pageApiPath, 'utf8'));
  const localNames = new Set(
    [...doc.constants, ...doc.functions, ...doc.types]
      .map((e) => {
        const first = e.head.split('\n')[0];
        let m;
        if ((m = /^func \([\w\s*]*\b(\w+)\) (\w+)/.exec(first))) return `${m[1]}.${m[2]}`;
        if ((m = /^func (\w+)/.exec(first))) return m[1];
        if ((m = /^type (\w+)/.exec(first))) return m[1];
        return null;
      })
      .filter(Boolean)
      .concat(packageVars.map((v) => (v.head.match(/^var (\w+)/) || [])[1]).filter(Boolean))
  );
  apiReport.pageCount = pageApi.length;
  apiReport.localCount = localNames.size;
  apiReport.missing = pageApi.filter((n) => !localNames.has(n));
  apiReport.extra = [...localNames].filter((n) => !pageApi.includes(n));
  apiReport.ok = !apiReport.missing.length && !apiReport.extra.length;
}

// ---------- 工具 ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** 文档文本 → HTML：空行分段，缩进行作预格式块（不要把每个换行都变成 <br>） */
const docToHtml = (text) => {
  if (!text) return '';
  const parts = [];
  let buf = [];
  let pre = [];
  const flushP = () => { if (buf.length) { parts.push('<p>' + esc(buf.join(' ')) + '</p>'); buf = []; } };
  const flushPre = () => { if (pre.length) { parts.push('<pre><code>' + esc(pre.join('\n')) + '</code></pre>'); pre = []; } };
  for (const l of text.split('\n')) {
    if (!l.trim()) { flushP(); flushPre(); continue; }
    if (/^\s/.test(l)) { flushP(); pre.push(l); continue; }
    // `# 子标题` → 真标题（不加这条会原样显示成 `### xxx`）
    if (/^#\s+/.test(l)) { flushP(); flushPre(); parts.push('<h3 class="sub">' + esc(l.replace(/^#\s+/, '')) + '</h3>'); continue; }
    flushPre(); buf.push(l.trim());
  }
  flushP(); flushPre();
  return parts.join('');
};
const anchorOf = (n) => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sig = (head) => head.split('\n')[0];
const nameOfEntry = (head) => {
  const first = head.split('\n')[0];
  let m;
  if ((m = /^func \([\w\s*]*\b(\w+)\) (\w+)/.exec(first))) return `${m[1]}.${m[2]}`;
  if ((m = /^func (\w+)/.exec(first))) return m[1];
  if ((m = /^type (\w+)/.exec(first))) return m[1];
  if ((m = /^var (\w+)/.exec(first))) return m[1];
  if ((m = /^const (\w+)/.exec(first))) return m[1];
  return first.slice(0, 40);
};
/**
 * 条目名列表。
 * 单行声明（`func X(...)` / `type X ...` / `const X = ...`）→ 单个名字；
 * 块声明（`const (` / `var (` / `type (`）→ 块内全部标识符（`const (` 自身不是名字，不能当兜底返回）。
 */
const entryNames = (head) => {
  const first = head.split('\n')[0].trim();
  if (/^(const|var|type) \(\s*$/.test(first)) {
    return head
      .split('\n')
      .slice(1, -1)
      .map((l) => (l.trim().match(/^([A-Za-z_]\w*)/) || [])[1])
      .filter(Boolean);
  }
  return [nameOfEntry(head)];
};
// ---------- 译文层（可选） ----------
// 关键约定：英文原文（doc / overview / bug …）一律不动，译文另存 `<key>Zh`。
// 这样英文始终是真源，译文层可随时重建、可逐段对照，译错也不污染原文。
const zhEnabled = !!zhPath;
const zhReport = { total: 0, translated: 0, missing: [] };
if (zhEnabled) {
  const cfg = JSON.parse(fs.readFileSync(zhPath, 'utf8'));
  const tr = {};
  for (const [k, v] of Object.entries(cfg.translations || {})) {
    const z = typeof v === 'string' ? v : v && v.zh;
    if (z) tr[k] = z;
  }
  // 先对齐成与 JSON 产出同构的视图再应用，保证指针与骨架生成时一致
  const view = {
    overview: doc.overview,
    bug: doc.bug,
    constants: doc.constants,
    variables: packageVars,
    functions: doc.functions.map((f) => ({ name: nameOfEntry(f.head), doc: f.doc })),
    types: typeGroups.map((g) => ({
      name: g.name,
      doc: g.doc,
      consts: g.consts,
      related: g.related.map((r) => ({ name: nameOfEntry(r.head), doc: r.doc })),
      methods: g.methods.map((m) => ({ name: nameOfEntry(m.head), doc: m.doc })),
    })),
  };
  const r = applyZh(view, tr);
  zhReport.total = r.total;
  zhReport.translated = r.translated;
  zhReport.missing = r.missing;
  if (r.missing.length) {
    console.error(`❌ 译文层未覆盖 ${r.missing.length}/${r.total} 段：`);
    for (const m of r.missing.slice(0, 20)) console.error('   ' + m);
    console.error('   修法：node scripts/go-doc-zh.mjs skeleton <doc.json> <zh.json> 补骨架，再补齐 zh 字段。');
    process.exit(1);
  }
  // *Zh 回写到真正参与渲染的对象
  doc.overviewZh = view.overviewZh;
  doc.bugZh = view.bugZh;
  doc.constants.forEach((c, k) => { c.docZh = view.constants[k].docZh; });
  packageVars.forEach((v, k) => { v.docZh = view.variables[k].docZh; });
  doc.functions.forEach((f, k) => { f.docZh = view.functions[k].docZh; });
  typeGroups.forEach((g, k) => {
    const vg = view.types[k];
    g.docZh = vg.docZh;
    g.consts.forEach((c, i) => { c.docZh = vg.consts[i].docZh; });
    g.related.forEach((r2, i) => { r2.docZh = vg.related[i].docZh; });
    g.methods.forEach((m, i) => { m.docZh = vg.methods[i].docZh; });
  });
}

/** 渲染用正文：有译文用译文，否则英文原文 */
const txt = (e) => (zhEnabled && e && e.docZh ? e.docZh : (e && e.doc) || '');
/** 英文原文（双语模式下附在译文之后） */
const enOf = (e) => (e && e.doc) || '';

/** 说明文字 → HTML；双语模式下在译文之后附可折叠的英文原文 */
const docHtml = (e) => {
  const zh = txt(e);
  if (!zh) return '';
  let s = '<div class="doc">' + docToHtml(zh) + '</div>';
  const en = enOf(e);
  if (zhBilingual && en && en !== zh) {
    s += '<details class="en"><summary>英文原文</summary><pre><code>' + esc(en) + '</code></pre></details>';
  }
  return s;
};

/** 概述里的 `# Sub` → `### Sub`（保持层级），其余原样 */
const overviewLines = (zhEnabled ? doc.overviewZh : doc.overview.join('\n'))
  .split('\n')
  .map((l) => (/^# /.test(l) ? '### ' + l.slice(2) : l));
/** BUG 说明（译文优先） */
const bugText = zhEnabled ? doc.bugZh : doc.bug;

const now = new Date();
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const withOutput = ex.examples.filter((e) => e.output);

// ---------- Markdown ----------
const md = [];
const P = (...ls) => md.push(...ls);
/** 推入一段说明文字；双语模式下在译文之后附可折叠的英文原文 */
const Pdoc = (e) => {
  const zh = txt(e);
  if (zh) { P(...zh.split('\n')); P(''); }
  const en = enOf(e);
  if (zhBilingual && en && en !== zh) {
    P('<details><summary>英文原文</summary>');
    P('');
    P('```text');
    P(...en.split('\n'));
    P('```');
    P('');
    P('</details>');
    P('');
  }
};
P(`# Go \`${pkg}\` 包文档${zhEnabled ? '（中文）' : ''}`);
P('');
P(`> **页面依据**：[${pageUrl.replace('https://', '')}](${pageUrl})　·　**内容源**：本机 \`go doc -all ${pkg}\`（${ex.goVersion}）与源码示例`);
P(`> 示例真源：\`$(go env GOROOT)/src/${pkg}\`　·　示例数：**${ex.examples.length}**（${withOutput.length} 个数带 \`Output\` 会被 \`go test\` 实测）　·　导出日期：${stamp}`);
if (apiReport.pageApiProvided) {
  P(`> **API 核对**：页面 Index 的 ${apiReport.pageCount} 个导出符号与本机逐条比对 → ${apiReport.ok ? '**完全一致**' : `存在差异（缺 ${apiReport.missing.length} / 多 ${apiReport.extra.length}）`}`);
}
if (zhEnabled) {
  P(`> **正文语言**：说明文字为 \`go doc\` **英文原文的中译**（覆盖 ${zhReport.translated}/${zhReport.total} 段正文）；英文原文逐条保留在同名 \`.json\`（字段 \`doc\`，译文位于 \`docZh\`），可逐段对照。译文层以「指针 + 英文前缀守卫」比对，原文变动会硬报错，不会静默张冠李戴。`);
}
P('');
P(`> **阅读约定**：下文代码块均为 Go 源码 / \`go doc\` 输出的**声明原文** —— 常量是 \`const (...)\` 块、类型是 \`type X struct {...}\`、方法是 \`func (r X) M(...)\`，都按源码形式原样呈现（含其中的英文注释），不是排版错误，也不是漏译。说明文字已按段落重排（\`go doc\` 原本的 80 列硬换行已合并为自然段）。`);
P('');
P('## 目录');
P('');
P('- [一、包概述](#一包概述)');
P('- [二、API 索引](#二api-索引)');
P('- [三、常量](#三常量)');
P('- [四、包级变量](#四包级变量)');
P('- [五、包级函数](#五包级函数)');
P('- [六、类型](#六类型)');
P('- [七、官方示例](#七官方示例)');
if (doc.bug) P('- [附：BUG 说明](#附bug-说明)');
P('- [附：源文件与子目录](#附源文件与子目录)');
P('');
P('---');
P('');
P('## 一、包概述');
P('');
P(...overviewLines);
P('');
if (zhBilingual && zhEnabled) {
  P('<details><summary>英文原文</summary>');
  P('');
  P('```text');
  P(...doc.overview);
  P('```');
  P('');
  P('</details>');
  P('');
}
P('---');
P('');
P('## 二、API 索引');
P('');
P('### 常量');
P('');
for (const e of doc.constants) P(`- ${entryNames(e.head).map((n) => '`' + n + '`').join('、')}`);
P('');
P('### 变量');
P('');
for (const v of packageVars) P(`- ${entryNames(v.head).map((n) => '`' + n + '`').join('、')}`);
P('');
P('### 函数');
P('');
for (const e of doc.functions) P(`- [\`${nameOfEntry(e.head)}\`](#${anchorOf(nameOfEntry(e.head))})`);
P('');
P('### 类型');
P('');
for (const g of typeGroups) {
  P(`- [\`${g.name}\`](#${anchorOf('type-' + g.name)})`);
  if (g.consts.length) P(`  - 相关常量：${g.consts.flatMap((c) => entryNames(c.head)).map((n) => '`' + n + '`').join('、')}`);
  for (const r of g.related) {
    const n = nameOfEntry(r.head);
    P(`  - [\`${n}\`](#${anchorOf(n)})　*（构造 / 返回 \`${g.name}\` 的包级函数）*`);
  }
  for (const m of g.methods) {
    const n = nameOfEntry(m.head);
    P(`  - [\`${n}\`](#${anchorOf(n)})`);
  }
}
P('');
P('---');
P('');
P('## 三、常量');
P('');
for (const e of doc.constants) {
  P('```go');
  P(...e.head.split('\n'));
  P('```');
  P('');
  if (e.doc) Pdoc(e);
}
P('---');
P('');
P('## 四、包级变量');
P('');
if (packageVars.length) {
  for (const v of packageVars) {
    P(`### \`${nameOfEntry(v.head)}\``);
    P('');
    P('```go');
    P(...v.head.split('\n'));
    P('```');
    P('');
    if (v.doc) Pdoc(v);
  }
} else P('（无）');
P('---');
P('');
P('## 五、包级函数');
P('');
for (const e of doc.functions) {
  const n = nameOfEntry(e.head);
  P(`### \`${n}\``);
  P('');
  P('```go');
  P(...e.head.split('\n'));
  P('```');
  P('');
  if (e.doc) Pdoc(e);
}
P('---');
P('');
P('## 六、类型');
P('');
for (const g of typeGroups) {
  P(`### \`type ${g.name}\``);
  P('');
  P('```go');
  P(...g.decl.split('\n'));
  P('```');
  P('');
  if (g.doc) Pdoc(g);
  for (const c of g.consts) {
    P('```go');
    P(...c.head.split('\n'));
    P('```');
    P('');
    if (c.doc) Pdoc(c);
  }
  if (g.related.length) {
    P(`*构造与相关函数（包级，返回 \`${g.name}\`）—— 共 ${g.related.length} 个*`);
    P('');
    for (const r of g.related) {
      const n = nameOfEntry(r.head);
      P(`#### \`${n}\``);
      P('');
      P('```go');
      P(...r.head.split('\n'));
      P('```');
      P('');
      if (r.doc) Pdoc(r);
    }
  }
  for (const m of g.methods) {
    const n = nameOfEntry(m.head);
    P(`#### \`${n}\``);
    P('');
    P('```go');
    P(...m.head.split('\n'));
    P('```');
    P('');
    if (m.doc) Pdoc(m);
  }
}
P('---');
P('');
P('## 七、官方示例');
P('');
P(`共 ${ex.examples.length} 个示例，其中 ${withOutput.length} 个带 \`// Output:\` 注释会被 \`go test\` 实际执行并比对输出，其余只参与编译。`);
P('');
for (const g of groupedEx) {
  P(`### ${g.title}`);
  P('');
  P(`*${g.desc}　共 ${g.items.length} 例*`);
  P('');
  for (const it of g.items) {
    P(`#### \`${it.name}\``);
    P('');
    if (it.note) { P(`**要点**：${it.note}`); P(''); }
    P('```go');
    P(...it.code);
    P('```');
    P('');
    if (it.output) {
      P('**输出**');
      P('');
      P('```text');
      P(...it.output);
      P('```');
      P('');
    } else {
      P('> 该示例没有 `// Output:` 注释（无确定性输出，或仅演示调用形式 / 含死循环）。');
      P('');
    }
  }
}
P('---');
P('');
if (doc.bug) {
  P('## 附：BUG 说明');
  P('');
  Pdoc({ doc: doc.bug, docZh: doc.bugZh });
  P('---');
  P('');
}
P('## 附：源文件与子目录');
P('');
P(`- **包定位**：\`package ${pkg}\`（源码目录 \`$(go env GOROOT)/src/${pkg}\`）`);
P(`- **示例源文件**：${ex.filesUsed.map((f) => `\`${f.file}\`（${f.count} 个示例）`).join('、')}`);
P(`- **本机 Go 版本**：${ex.goVersion}`);
P('');
if (apiReport.pageApiProvided) {
  P('### API 逐条核对');
  P('');
  P(`页面 Index 共 ${apiReport.pageCount} 个导出符号；本机 \`go doc -all\` 提取 ${apiReport.localCount} 个。`);
  P('');
  if (apiReport.ok) {
    P('**逐条比对结果：完全一致 ✅** —— 页面所属版本与本机 Go 版本的 \`time\` 包导出 API 无差异，故本文档的签名与说明可放心对应当前本机开发环境。');
  } else {
    if (apiReport.missing.length) P(`- 页面有而本机缺（${apiReport.missing.length}）：${apiReport.missing.map((n) => '`' + n + '`').join('、')}`);
    if (apiReport.extra.length) P(`- 本机有而页面缺（${apiReport.extra.length}）：${apiReport.extra.map((n) => '`' + n + '`').join('、')}`);
  }
  P('');
}
if (appendix) {
  P(`### ${appendix.title}`);
  P('');
  for (const it of appendix.items) P(`- ${it}`);
  P('');
}
fs.writeFileSync(path.join(outDir, `${outSlug}.md`), md.join('\n'), 'utf8');

// ---------- JSON ----------
// doc / overview / bug 恒为英文原文（真源）；启用 --zh 时追加 docZh / overviewZh / bugZh。
const outJson = {
  pkg, page: pageUrl, goVersion: ex.goVersion, extractedAt: stamp,
  api: {
    pageCount: apiReport.pageCount, localCount: apiReport.localCount,
    identical: apiReport.ok, missing: apiReport.missing, extra: apiReport.extra,
  },
  overview: doc.overview.join('\n'),
  bug: doc.bug,
  constants: doc.constants.map((e) => ({ names: entryNames(e.head), head: e.head, doc: e.doc })),
  variables: packageVars.map((e) => ({ head: e.head, doc: e.doc })),
  functions: doc.functions.map((e) => ({ name: nameOfEntry(e.head), head: e.head, doc: e.doc })),
  types: typeGroups.map((g) => ({
    name: g.name, decl: g.decl, doc: g.doc,
    consts: g.consts.map((c) => ({ names: entryNames(c.head), head: c.head, doc: c.doc })),
    related: g.related.map((r) => ({ name: nameOfEntry(r.head), head: r.head, doc: r.doc })),
    methods: g.methods.map((m) => ({ name: nameOfEntry(m.head), head: m.head, doc: m.doc })),
  })),
  examples: {
    total: ex.examples.length, withOutput: withOutput.length, sourceFiles: ex.filesUsed,
    items: ex.examples.map((e) => ({
      name: e.name, func: e.fn, file: e.file, note: notes[e.name] || '',
      code: e.code.join('\n'), output: e.output ? e.output.join('\n') : null,
    })),
  },
};
if (zhEnabled) {
  outJson.translation = {
    source: zhPath.replace(/\\/g, '/'),
    total: zhReport.total, translated: zhReport.translated,
    note: 'docZh / overviewZh / bugZh 为对应英文原文的中译；英文原文仍在 doc / overview / bug 字段，未改动。',
  };
  outJson.overviewZh = doc.overviewZh;
  outJson.bugZh = doc.bugZh;
  outJson.constants.forEach((o, k) => { o.docZh = doc.constants[k].docZh; });
  outJson.variables.forEach((o, k) => { o.docZh = packageVars[k].docZh; });
  outJson.functions.forEach((o, k) => { o.docZh = doc.functions[k].docZh; });
  outJson.types.forEach((o, k) => {
    const g = typeGroups[k];
    o.docZh = g.docZh;
    o.consts.forEach((c, i) => { c.docZh = g.consts[i].docZh; });
    o.related.forEach((r, i) => { r.docZh = g.related[i].docZh; });
    o.methods.forEach((m, i) => { m.docZh = g.methods[i].docZh; });
  });
}
fs.writeFileSync(path.join(outDir, `${outSlug}.json`), JSON.stringify(outJson, null, 2), 'utf8');

// ---------- HTML ----------
const html = [];
const H = (...ls) => html.push(...ls);
H('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">');
H('<meta name="viewport" content="width=device-width,initial-scale=1">');
H(`<title>Go ${esc(pkg)} 包文档</title><style>`);
H(`:root{--bg:#1b1d21;--panel:#232629;--panel2:#1f2225;--bd:#3a3f45;--fg:#e6e8ea;--dim:#9aa3ad;--acc:#7fd1b9;--code:#c8d3de;--warn:#e8c07d}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.75 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:940px;margin:0 auto;padding:40px 28px 90px}
h1{font-size:27px;margin:0 0 12px}
h2{font-size:20px;margin:48px 0 10px;padding-bottom:8px;border-bottom:1px solid var(--bd)}
h3{font-size:16px;margin:30px 0 8px;color:var(--acc)}
h4{font-size:14.5px;margin:22px 0 6px;font-family:ui-monospace,Consolas,monospace;color:var(--acc);opacity:.92}
.meta{color:var(--dim);font-size:13px;line-height:1.9;border-left:3px solid var(--bd);padding-left:12px;margin:14px 0 6px;word-break:break-word}
.note{background:var(--panel);border-left:3px solid var(--acc);border-radius:0 4px 4px 0;padding:9px 13px;margin:12px 0;font-size:14px}
.note b{color:var(--acc)}
pre{background:var(--panel2);border:1px solid var(--bd);border-radius:6px;padding:12px 14px;overflow:auto;margin:8px 0}
code{font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:13px;line-height:1.6;color:var(--code)}
.doc{font-size:14.5px;margin:8px 0 16px}
h3.sub{font-size:15.5px;margin:26px 0 6px;color:var(--acc);letter-spacing:.3px}
.lbl{font-size:12px;color:var(--dim);margin:12px 0 -2px;letter-spacing:1px;text-transform:uppercase}
.out{color:#b8e6c9}
.toc{background:var(--panel);border:1px solid var(--bd);border-radius:6px;padding:14px 18px;margin:20px 0;font-size:14px}
.toc a{color:var(--fg);text-decoration:none;border-bottom:1px dashed var(--bd)}
.toc a:hover{color:var(--acc);border-bottom-color:var(--acc)}
.toc ol{margin:6px 0 0;padding-left:22px}.toc li{margin:3px 0}
a{color:var(--acc)}
.none{color:var(--dim);font-size:13.5px;font-style:italic}
table{border-collapse:collapse;margin:12px 0;font-size:14px}
th,td{border:1px solid var(--bd);padding:6px 14px;text-align:left}
th{background:var(--panel)}
.idx{columns:2;column-gap:28px;font-size:13.5px}
.idx div{break-inside:avoid}
details.en{margin:-8px 0 16px;font-size:13px}
details.en>summary{cursor:pointer;color:var(--dim);font-size:12px;letter-spacing:.5px;list-style:none;padding:2px 0}
details.en>summary::-webkit-details-marker{display:none}
details.en>summary::before{content:"▸ ";color:var(--acc)}
details.en[open]>summary::before{content:"▾ "}
details.en>summary:hover{color:var(--acc)}
details.en pre{margin:6px 0 0;opacity:.85}`);
H('</style></head><body><div class="wrap">');
H(`<h1>Go <code>${esc(pkg)}</code> 包文档${zhEnabled ? '（中文）' : ''}</h1>`);
H(`<div class="meta">页面依据：<a href="${pageUrl}">${esc(pageUrl)}</a>　·　内容源：本机 <code>go doc -all ${esc(pkg)}</code><br>示例真源：<code>$(go env GOROOT)/src/${esc(pkg)}</code>　·　Go 版本：${esc(ex.goVersion)}　·　示例数：<b>${ex.examples.length}</b>　·　导出日期：${stamp}</div>`);
if (apiReport.pageApiProvided) {
  H(`<div class="note">${apiReport.ok ? `API 核对：页面 Index 的 ${apiReport.pageCount} 个导出符号与本机逐条比对 —— <b>完全一致</b>。` : `API 核对：页面与本地存在差异（缺 ${apiReport.missing.length} / 多 ${apiReport.extra.length}）。`}</div>`);
}
if (zhEnabled) {
  H(`<div class="note"><b>正文语言</b>：说明文字为 <code>go doc</code> <b>英文原文的中译</b>（覆盖 ${zhReport.translated}/${zhReport.total} 段正文）；英文原文逐条保留在同名 <code>.json</code>（字段 <code>doc</code>，译文位于 <code>docZh</code>）${zhBilingual ? '，并在下方以「英文原文」折叠块逐段并列' : ''}。译文层以「指针 + 英文前缀守卫」比对，原文变动会硬报错，不会静默张冠李戴。</div>`);
}
H('<div class="note"><b>阅读约定</b>：下文代码块均为 Go 源码 / <code>go doc</code> 输出的<b>声明原文</b> —— 常量是 <code>const (...)</code> 块、类型是 <code>type X struct {...}</code>、方法是 <code>func (r X) M(...)</code>，都按源码形式原样呈现（含其中的英文注释），不是排版错误，也不是漏译。说明文字已按段落重排（原本的 80 列硬换行已合并）。</div>');
H('<div class="toc"><b>目录</b><ol>');
H('<li><a href="#s1">包概述</a></li><li><a href="#s2">API 索引</a></li><li><a href="#s3">常量</a></li>');
H('<li><a href="#s4">包级变量</a></li><li><a href="#s5">包级函数</a></li><li><a href="#s6">类型</a></li>');
H(`<li><a href="#s7">官方示例（${ex.examples.length}）</a></li><li><a href="#s8">源文件与核对</a></li>`);
H('</ol></div>');
H('<h2 id="s1">一、包概述</h2>' + docToHtml(zhEnabled ? doc.overviewZh : doc.overview.join('\n')));
if (zhBilingual && zhEnabled) H('<details class="en"><summary>英文原文</summary><pre><code>' + esc(doc.overview.join('\n')) + '</code></pre></details>');
H('<h2 id="s2">二、API 索引</h2><h3>常量</h3><div class="idx">');
for (const e of doc.constants) for (const n of entryNames(e.head)) H(`<div><code>${esc(n)}</code></div>`);
H('</div><h3>变量</h3><div class="idx">');
for (const v of packageVars) for (const n of entryNames(v.head)) H(`<div><code>${esc(n)}</code></div>`);
H('</div><h3>函数</h3><div class="idx">');
for (const e of doc.functions) { const n = nameOfEntry(e.head); H(`<div><a href="#${anchorOf(n)}"><code>${esc(n)}</code></a></div>`); }
H('</div><h3>类型</h3>');
for (const g of typeGroups) {
  H(`<div class="toc"><b><a href="#${anchorOf('type-' + g.name)}">type ${esc(g.name)}</a></b>`);
  if (g.related.length || g.methods.length) {
    H('<div class="idx" style="margin-top:6px">');
    for (const r of g.related) { const n = nameOfEntry(r.head); H(`<div><a href="#${anchorOf(n)}"><code>${esc(n)}</code></a> <span style="color:var(--dim)">构造</span></div>`); }
    for (const m of g.methods) { const n = nameOfEntry(m.head); H(`<div><a href="#${anchorOf(n)}"><code>${esc(n)}</code></a></div>`); }
    H('</div>');
  }
  H('</div>');
}
H('<h2 id="s3">三、常量</h2>');
for (const e of doc.constants) {
  H(`<pre><code>${esc(e.head)}</code></pre>`);
  { const h = docHtml(e); if (h) H(h); }
}
H('<h2 id="s4">四、包级变量</h2>');
if (packageVars.length) for (const v of packageVars) {
  H(`<h3 id="${anchorOf(nameOfEntry(v.head))}">${esc(nameOfEntry(v.head))}</h3><pre><code>${esc(v.head)}</code></pre>`);
  if (v.doc) { const h = docHtml(v); if (h) H(h); }
} else H('<p class="none">（无）</p>');
H('<h2 id="s5">五、包级函数</h2>');
for (const e of doc.functions) {
  const n = nameOfEntry(e.head);
  H(`<h3 id="${anchorOf(n)}">${esc(n)}</h3><pre><code>${esc(e.head)}</code></pre>`);
  { const h = docHtml(e); if (h) H(h); }
}
H('<h2 id="s6">六、类型</h2>');
for (const g of typeGroups) {
  H(`<h3 id="${anchorOf('type-' + g.name)}">type ${esc(g.name)}</h3><pre><code>${esc(g.decl)}</code></pre>`);
  if (g.doc) { const h = docHtml(g); if (h) H(h); }
  for (const c of g.consts) { H(`<pre><code>${esc(c.head)}</code></pre>`); { const h = docHtml(c); if (h) H(h); } }
  for (const m of [...g.related, ...g.methods]) {
    const n = nameOfEntry(m.head);
    const isRel = g.related.includes(m);
    H(`<h4 id="${anchorOf(n)}">${esc(n)}${isRel ? ' <span style="color:var(--dim);font-weight:400">（构造 / 相关函数）</span>' : ''}</h4><pre><code>${esc(m.head)}</code></pre>`);
    if (m.doc) { const h = docHtml(m); if (h) H(h); }
  }
}
H(`<h2 id="s7">七、官方示例（${ex.examples.length}）</h2><div class="note">其中 ${withOutput.length} 个带 <code>// Output:</code> 会被 <code>go test</code> 实际执行并比对输出，其余仅参与编译。</div>`);
for (const g of groupedEx) {
  H(`<h3>${esc(g.title)}</h3><p class="none">${esc(g.desc)}　共 ${g.items.length} 例</p>`);
  for (const it of g.items) {
    H(`<h4>${esc(it.name)}</h4>`);
    if (it.note) H(`<div class="note"><b>要点</b>：${esc(it.note)}</div>`);
    H(`<div class="lbl">源码</div><pre><code>${esc(it.code.join('\n'))}</code></pre>`);
    if (it.output) H(`<div class="lbl">输出</div><pre><code class="out">${esc(it.output.join('\n'))}</code></pre>`);
    else H('<p class="none">该示例没有 // Output: 注释。</p>');
  }
}
if (doc.bug) H(`<h2>附：BUG 说明</h2><div class="note">${docToHtml(bugText)}</div>${zhBilingual && zhEnabled && doc.bug !== doc.bugZh ? '<details class="en"><summary>英文原文</summary><pre><code>' + esc(doc.bug) + '</code></pre></details>' : ''}`);
H('<h2 id="s8">附：源文件与核对</h2>');
H(`<div class="note"><ul><li>包定位：<code>package ${esc(pkg)}</code></li><li>示例源文件：${esc(ex.filesUsed.map((f) => f.file + '（' + f.count + ' 个）').join('、'))}</li><li>本机 Go 版本：${esc(ex.goVersion)}</li></ul></div>`);
if (apiReport.pageApiProvided) {
  H(`<div class="note"><b>API 逐条核对</b><br>页面 Index ${apiReport.pageCount} 个导出符号 vs 本机 ${apiReport.localCount} 个。<br>${apiReport.ok ? '逐条比对：<b>完全一致</b>。' : `差异：缺 ${esc(apiReport.missing.join(', '))}；多 ${esc(apiReport.extra.join(', '))}`}</div>`);
}
if (appendix) {
  H(`<div class="note"><b>${esc(appendix.title)}</b><ul>`);
  for (const it of appendix.items) H(`<li>${esc(it)}</li>`);
  H('</ul></div>');
}
H('</div></body></html>');
fs.writeFileSync(path.join(outDir, `${outSlug}.html`), html.join('\n'), 'utf8');

// ---------- 小结 ----------
console.log(`包 ${pkg} 文档：类型 ${typeGroups.length} / 函数 ${doc.functions.length} / 常量块 ${doc.constants.length} / 包级变量 ${packageVars.length} / 示例 ${ex.examples.length}`);
if (apiReport.pageApiProvided) console.log(`API 核对：页面 ${apiReport.pageCount} vs 本机 ${apiReport.localCount} → ${apiReport.ok ? '完全一致 ✅' : `差异 缺${apiReport.missing.length}/多${apiReport.extra.length}`}`);
if (zhEnabled) console.log(`译文层：${zhReport.translated}/${zhReport.total} 段正文已中译${zhBilingual ? '（附英文原文折叠块）' : ''} · 源 ${zhPath.replace(/\\/g, '/')}`);
console.log(`产出：${path.join(outDir, outSlug + '.md')} / .json / .html`);
