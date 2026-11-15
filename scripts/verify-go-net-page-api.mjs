#!/usr/bin/env node
/**
 * GO-NET-PAGE-API — 用 **pkg.go.dev 官方页面的 Index** 独立核对 net 批次的元素集是否完整。
 *
 * 为什么需要它：本批（四层目录 94 元素 + 194 成员）的完整性此前只有两个证据源 ——
 *   · `go doc -all net`（本机工具链）→ 抽取出元素集；
 *   · 落盘脚本 + 探针（都读同一份抽取件）。
 *   两者同源，**没有第三方差**。本脚本把官方页面的 Index 当第三方：页面是 Go 团队
 *   从源码生成的，与本机 `go doc` 的排版口径不同，能抓「本机工具链少列/多列」这类问题。
 *
 * 判据（两条，方向相反，缺一不可）：
 *   A. **页面有 · 我方无 = ∅** —— 页面列出的每个符号（函数/类型/方法）我方都必须覆盖。
 *      这是「不漏」；违反即为真缺陷。
 *   B. **我方有 · 页面无 = 已知口径差集** —— 必须恰好等于 KNOWN_INDEX_COLLAPSED。
 *      页面 Index 把 Constants 段折叠成一条 `Constants` 链接，不逐条列取值常量；
 *      我方按官方 Constants 段的声明原文把 `Flags` 的 6 个位标志物化成条目，
 *      所以 **我方比页面的 Index 更细**，不是多报。差集一旦变动（多出别的符号）
 *      就说明我方凭空加料 —— 立刻 FAIL。
 *
 * ⚠️ 口径提醒（避免把量具缺陷当数据缺陷）：
 *   · 页面 Index 里的 `Constants` / `Variables` 两条是**段链接不是符号**，必须剔除；
 *   · `pkg-note-BUG`（Bugs 注记）同理，是注记锚点不是 API 符号，必须剔除；
 *   · 页面 Index 不列被折叠的 Variables 段 → 本机 `var ErrClosed …` / `var DefaultResolver …`
 *     这两个独立 var 会出现「我方有·页面无」，因此**不把 Variables 纳入判据 B**
 *     （纳入就需要手工填页面清单，那是循环校验，会把量具变成橡皮图章）。
 *
 * 用法：
 *   node scripts/verify-go-net-page-api.mjs [本地页面 HTML]
 *     · 不给参数 ⇒ 现抓 https://pkg.go.dev/net@go1.27.1
 *     · 给路径   ⇒ 读本地缓存（离线复跑、或留档核对）
 * 退出码：0 = 两条判据都过；1 = 有违反（打印明细）。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const PAGE_URL = 'https://pkg.go.dev/net@go1.27.1';
const DOC_ZH = path.join(ROOT, 'outputs/go-net-doc.zh.json');

/** 页面 Index 里被折叠的 Constants 段 ⇒ 我方逐条化后必然多出来的那批 */
const KNOWN_INDEX_COLLAPSED = [
  'Flags.FlagUp', 'Flags.FlagBroadcast', 'Flags.FlagLoopback',
  'Flags.FlagPointToPoint', 'Flags.FlagMulticast', 'Flags.FlagRunning',
];

// ── 取页面 HTML ───────────────────────────────────────────────────────
const localPath = process.argv[2];
let html;
if (localPath) {
  html = fs.readFileSync(path.resolve(localPath), 'utf8');
  console.log(`页面来源：本地 ${localPath}`);
} else {
  const res = await fetch(PAGE_URL, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`抓取 ${PAGE_URL} 失败：HTTP ${res.status}`);
  html = await res.text();
  console.log(`页面来源：${PAGE_URL}`);
}

// ── 解析 Index ────────────────────────────────────────────────────────
// 从 `<ul class="Documentation-indexList">` 起到 `id="pkg-constants"`（正文起点）为止，
// 中间所有 `<a href="#X">` 都是 Index 条目。不要试图按嵌套 <ul> 配对切段 ——
// 类型下面嵌着 TypeFunctions / TypeMethods 两层，手写配对极易早退（实测只捞到 13 条）。
const iList = html.indexOf('Documentation-indexList');
if (iList < 0) throw new Error('页面里找不到 Documentation-indexList —— 页面结构可能变了，先怀疑量具');
const iBody = html.indexOf('id="pkg-constants"', iList);
const seg = html.slice(iList, iBody > 0 ? iBody : iList + 400000);
const anchors = [...seg.matchAll(/<a href="#([^"]+)">([^<]*)<\/a>/g)]
  .map((m) => ({ anchor: m[1], text: m[2].replace(/&#39;/g, "'").replace(/&amp;/g, '&') }));

/** 段链接 / 注记锚点 —— 不是 API 符号 */
const NOT_A_SYMBOL_TEXT = /^(Constants|Variables|Bugs)$/;
const pageSymbols = anchors
  .filter((a) => !NOT_A_SYMBOL_TEXT.test(a.text) && !a.anchor.startsWith('pkg-note-'))
  .map((a) => a.anchor);

// ── 我方符号集（从抽取件独立重算，不读池/树产物）──────────────────────
const DOC = JSON.parse(fs.readFileSync(DOC_ZH, 'utf8'));
const short = (q) => String(q).split('.').pop();
const mine = new Set();
for (const t of DOC.types) {
  mine.add(t.name);
  for (const m of t.methods || []) mine.add(t.name + '.' + short(m.name));
  for (const r of t.related || []) mine.add(r.name);
  for (const g of t.consts || []) for (const n of g.names || []) mine.add(t.name + '.' + n);
}
for (const f of DOC.functions) mine.add(f.name);

// ── 两条判据 ──────────────────────────────────────────────────────────
const P = new Set(pageSymbols);
const pageOnly = [...P].filter((x) => !mine.has(x));
const mineOnly = [...mine].filter((x) => !P.has(x));
const unknownExtra = mineOnly.filter((x) => !KNOWN_INDEX_COLLAPSED.includes(x));
const missingCollapsed = KNOWN_INDEX_COLLAPSED.filter((x) => !mineOnly.includes(x));

const rows = [];
const check = (name, ok, detail = '') => { rows.push({ name, ok, detail }); return ok; };

check('页面 Index 解析出符号（而非早退或空集）', pageSymbols.length > 250, `解析到 ${pageSymbols.length} 条`);
check(`A. 页面有 · 我方无 = ∅（页面 ${pageSymbols.length} 个符号全部被覆盖）`,
  pageOnly.length === 0, pageOnly.length ? JSON.stringify(pageOnly) : 'ok');
check('B. 我方有 · 页面无 = 已知口径差集（恰好 6 个 Flags 取值常量）',
  unknownExtra.length === 0 && missingCollapsed.length === 0,
  `实际差集 ${mineOnly.length} 个：${JSON.stringify(mineOnly)}`
  + (unknownExtra.length ? `｜未预期的多出项 ${JSON.stringify(unknownExtra)}` : '')
  + (missingCollapsed.length ? `｜本该出现的 ${JSON.stringify(missingCollapsed)} 不见了` : ''));
check('两集合规模自洽（我方 = 页面 + 折叠差集）',
  mine.size === P.size + KNOWN_INDEX_COLLAPSED.length,
  `我方 ${mine.size} = 页面 ${P.size} + ${KNOWN_INDEX_COLLAPSED.length}`);

for (const r of rows) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  [' + r.detail + ']' : ''}`);
const failed = rows.filter((r) => !r.ok).length;
console.log(failed === 0
  ? `\n全部通过（${rows.length} 项）—— 页面 Index 的每个符号都落进了 net 的元素集，且我方仅比它多出被折叠的 Constants。`
  : `\n失败 ${failed} / ${rows.length}`);
process.exit(failed === 0 ? 0 : 1);
