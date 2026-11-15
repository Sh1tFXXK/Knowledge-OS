#!/usr/bin/env node
/**
 * 从 Go 源码提取某个包的 Example（示例）并生成文档。
 *
 * 用法：
 *   node scripts/extract-go-pkg-examples.mjs <包导入路径> [选项]
 *
 * 选项：
 *   --notes <file>  配置 JSON：可指定 slug / title / groups（分组与顺序）/ notes（逐例中文要点）/ appendix
 *   --out <dir>     输出目录（默认 outputs）
 *   --title <text>  文档标题（未提供 notes 时生效）
 *
 * 产出：<out>/<slug>.{md,html,json}
 *
 * 为什么从源码而不是网页取：pkg.go.dev 会把示例名、代码、Output 渲染在页面里，
 * 但网页抓取易被网络策略拦截、解析 HTML 易失真；GOROOT 下的 example_test.go 才是真源，
 * 且 `// Output:` 由 `go test` 机器校验，可保证文档里的输出是真实运行结果。
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadExamples } from './go-examples-parse.mjs';

// ---------- 参数 ----------
const argv = process.argv.slice(2);
const pkg = argv.find((a) => !a.startsWith('--'));
if (!pkg || pkg === '--help' || pkg === '-h') {
  console.error('用法: node scripts/extract-go-pkg-examples.mjs <包导入路径> [--notes <file>] [--out <dir>] [--title <text>]');
  process.exit(1);
}
const getOpt = (name, dflt = null) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const notesPath = getOpt('--notes');
const outDir = path.resolve(getOpt('--out', 'outputs'));
const titleOpt = getOpt('--title');

const { goVersion, examples, filesUsed, warnings } = loadExamples(pkg);
for (const w of warnings) console.error('⚠️ ' + w);

let outSlug = pkg.replace(/\//g, '-') + '-examples';
let title = titleOpt || `Go \`${pkg}\` 包示例全集`;
let groups = [{ title: '全部示例', desc: '按源码出现顺序。', keys: examples.map((e) => e.name) }];
const notes = {};
let sourceUrl = `https://pkg.go.dev/${pkg}#pkg-examples`;
let appendix = null;

if (notesPath) {
  const cfg = JSON.parse(fs.readFileSync(notesPath, 'utf8'));
  if (cfg.title) title = cfg.title;
  if (cfg.source) sourceUrl = cfg.source;
  if (cfg.groups) groups = cfg.groups;
  if (cfg.slug) outSlug = cfg.slug;
  if (cfg.appendix) appendix = cfg.appendix;
  Object.assign(notes, cfg.notes || {});
  const known = new Set(examples.map((e) => e.name));
  const covered = new Set(groups.flatMap((g) => g.keys));
  const missing = examples.map((e) => e.name).filter((n) => !covered.has(n));
  const extra = [...covered].filter((n) => !known.has(n));
  if (missing.length) throw new Error('配置未覆盖这些示例: ' + missing.join(', '));
  if (extra.length) throw new Error('配置引用了不存在的示例: ' + extra.join(', '));
}

const byName = new Map(examples.map((e) => [e.name, e]));
const grouped = groups.map((g) => ({
  title: g.title,
  desc: g.desc || '',
  items: g.keys.map((k) => ({ ...byName.get(k), note: notes[k] || '' })),
}));

const now = new Date();
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const withOutput = examples.filter((e) => e.output);
const withoutOutput = examples.filter((e) => !e.output);
const anchorOf = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------- Markdown ----------
const md = [];
md.push(`# ${title}`);
md.push('');
md.push(`> 来源：[${sourceUrl.replace('https://', '')}](${sourceUrl})（上游真源 \`$(go env GOROOT)/src/${pkg}\`）`);
md.push(`> Go 版本：${goVersion}　·　示例数：**${examples.length}**　·　导出日期：${stamp}`);
md.push('');
md.push(`示例中的 \`// Output:\` 注释由 \`go test\` 自动比对，格式或内容对不上测试就会失败 —— 因此下方输出就是真机运行结果。本文档 ${examples.length} 个示例中 ${withOutput.length} 个带 Output 会被实际运行，${withoutOutput.length} 个不带（仅参与编译）。`);
md.push('');
md.push('## 目录');
md.push('');
for (const g of grouped) {
  md.push(`- **${g.title}**`);
  for (const it of g.items) md.push(`  - [\`${it.name}\`](#${anchorOf(it.name)})`);
}
md.push('');
md.push('---');
md.push('');
for (const g of grouped) {
  md.push(`## ${g.title}`);
  md.push('');
  md.push(`*${g.desc}　共 ${g.items.length} 例*`);
  md.push('');
  for (const it of g.items) {
    md.push(`### \`${it.name}\``);
    md.push('');
    if (it.note) { md.push(`**要点**：${it.note}`); md.push(''); }
    md.push('```go');
    md.push(...it.code);
    md.push('```');
    md.push('');
    if (it.output) {
      md.push('**输出**');
      md.push('');
      md.push('```text');
      md.push(...it.output);
      md.push('```');
      md.push('');
    } else {
      md.push('> 该示例没有 `// Output:` 注释（无确定性输出，或示例本身仅演示调用形式 / 含死循环）。');
      md.push('');
    }
  }
}
md.push('---');
md.push('');
md.push('## 附：统计');
md.push('');
md.push('| 分组 | 示例数 |');
md.push('| --- | --- |');
for (const g of grouped) md.push(`| ${g.title} | ${g.items.length} |`);
md.push(`| **合计** | **${examples.length}** |`);
md.push('');
md.push(`- 真源文件：${filesUsed.map((f) => `\`${f.file}\`(${f.count})`).join('、')}`);
md.push(`- 带 Output（会被 \`go test\` 执行）的示例 ${withOutput.length} 个；不带 ${withoutOutput.length} 个${withoutOutput.length ? '（' + withoutOutput.map((e) => `\`${e.name}\``).join(' / ') + '）' : ''}。`);
md.push('');
if (appendix) {
  md.push(`## 附：${appendix.title}`);
  md.push('');
  for (const it of appendix.items) md.push(`- ${it}`);
  md.push('');
}
fs.writeFileSync(path.join(outDir, `${outSlug}.md`), md.join('\n'), 'utf8');

// ---------- JSON ----------
fs.writeFileSync(path.join(outDir, `${outSlug}.json`), JSON.stringify({
  source: sourceUrl, pkg,
  sourceDir: `$(go env GOROOT)/src/${pkg}`,
  sourceFiles: filesUsed, goVersion, extractedAt: stamp,
  total: examples.length, withOutput: withOutput.length,
  groups: grouped.map((g) => ({ title: g.title, desc: g.desc, count: g.items.length })),
  examples: examples.map((e) => ({
    name: e.name, func: e.fn, file: e.file, note: notes[e.name] || '',
    code: e.code.join('\n'), output: e.output ? e.output.join('\n') : null,
  })),
}, null, 2), 'utf8');

// ---------- HTML ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const html = [];
html.push('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">');
html.push('<meta name="viewport" content="width=device-width,initial-scale=1">');
html.push(`<title>${esc(title)}</title><style>`);
html.push(`:root{--bg:#1b1d21;--panel:#232629;--panel2:#1f2225;--bd:#3a3f45;--fg:#e6e8ea;--dim:#9aa3ad;--acc:#7fd1b9;--code:#c8d3de}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.72 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:960px;margin:0 auto;padding:40px 28px 80px}
h1{font-size:26px;margin:0 0 10px;letter-spacing:.5px}
h2{font-size:19px;margin:44px 0 6px;padding-bottom:8px;border-bottom:1px solid var(--bd)}
h3{font-size:15px;margin:26px 0 8px;font-family:ui-monospace,Consolas,monospace;color:var(--acc)}
.meta{color:var(--dim);font-size:13px;line-height:1.9;border-left:3px solid var(--bd);padding-left:12px;margin:14px 0 6px;word-break:break-all}
.gdesc{color:var(--dim);font-size:13px;margin:0 0 4px}
.note{background:var(--panel);border-left:3px solid var(--acc);border-radius:0 4px 4px 0;padding:9px 13px;margin:10px 0;font-size:14px}
.note b{color:var(--acc);font-weight:600}
pre{background:var(--panel2);border:1px solid var(--bd);border-radius:6px;padding:13px 15px;overflow:auto;margin:8px 0}
code{font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:13px;line-height:1.62;color:var(--code)}
.lbl{font-size:12px;color:var(--dim);margin:14px 0 -2px;letter-spacing:1px;text-transform:uppercase}
.out{color:#b8e6c9}
.toc{background:var(--panel);border:1px solid var(--bd);border-radius:6px;padding:14px 18px;margin:20px 0;font-size:13.5px}
.toc a{color:var(--fg);text-decoration:none;border-bottom:1px dashed var(--bd)}
.toc a:hover{color:var(--acc);border-bottom-color:var(--acc)}
.toc ol{margin:6px 0 0;padding-left:22px}
.toc li{margin:3px 0}
.toc .g{color:var(--dim);margin-top:10px;font-weight:600}
a{color:var(--acc)}
.none{color:var(--dim);font-size:13.5px;font-style:italic}
table{border-collapse:collapse;margin:12px 0;font-size:14px}
th,td{border:1px solid var(--bd);padding:6px 14px;text-align:left}
th{background:var(--panel)}`);
html.push('</style></head><body><div class="wrap">');
html.push(`<h1>${esc(title)}</h1>`);
html.push(`<div class="meta">来源：<a href="${sourceUrl}">${esc(sourceUrl)}</a><br>上游真源：<code>$(go env GOROOT)/src/${esc(pkg)}</code>　·　${esc(filesUsed.map((f) => f.file + '(' + f.count + ')').join(' '))}<br>Go 版本：${esc(goVersion)}　·　示例数：<b>${examples.length}</b>　·　导出日期：${stamp}</div>`);
html.push(`<div class="note">示例里的 <code>// Output:</code> 注释由 <code>go test</code> 自动比对，对不上测试即失败 —— 所以下方输出就是真机运行结果。${examples.length} 个示例中 ${withOutput.length} 个带 Output 会被实际执行，${withoutOutput.length} 个不带（仅参与编译）。</div>`);
html.push('<div class="toc"><div class="g">目录</div>');
for (const g of grouped) {
  html.push(`<div class="g">${esc(g.title)}</div><ol>`);
  for (const it of g.items) html.push(`<li><a href="#${anchorOf(it.name)}">${esc(it.name)}</a></li>`);
  html.push('</ol>');
}
html.push('</div>');
for (const g of grouped) {
  html.push(`<h2>${esc(g.title)}</h2><p class="gdesc">${esc(g.desc)}　共 ${g.items.length} 例</p>`);
  for (const it of g.items) {
    html.push(`<h3 id="${anchorOf(it.name)}">${esc(it.name)}</h3>`);
    if (it.note) html.push(`<div class="note"><b>要点</b>：${esc(it.note)}</div>`);
    html.push(`<div class="lbl">源码</div><pre><code>${esc(it.code.join('\n'))}</code></pre>`);
    if (it.output) html.push(`<div class="lbl">输出</div><pre><code class="out">${esc(it.output.join('\n'))}</code></pre>`);
    else html.push('<p class="none">该示例没有 // Output: 注释（无确定性输出，或示例本身仅演示调用形式 / 含死循环）。</p>');
  }
}
html.push('<h2>附：统计</h2><table><tr><th>分组</th><th>示例数</th></tr>');
for (const g of grouped) html.push(`<tr><td>${esc(g.title)}</td><td>${g.items.length}</td></tr>`);
html.push(`<tr><td><b>合计</b></td><td><b>${examples.length}</b></td></tr></table>`);
if (appendix) {
  html.push(`<h2>附：${esc(appendix.title)}</h2><div class="note"><ul>`);
  for (const it of appendix.items) html.push(`<li>${esc(it)}</li>`);
  html.push('</ul></div>');
}
html.push('</div></body></html>');
fs.writeFileSync(path.join(outDir, `${outSlug}.html`), html.join('\n'), 'utf8');

console.log(`包 ${pkg}：示例 ${examples.length} 个（带 Output ${withOutput.length} / 不带 ${withoutOutput.length}）`);
console.log('源文件：' + filesUsed.map((f) => `${f.file}(${f.count})`).join(', '));
console.log('分组：' + grouped.map((g) => `${g.title}=${g.items.length}`).join(' | '));
console.log(`产出：${path.join(outDir, outSlug + '.md')} / .json / .html`);
