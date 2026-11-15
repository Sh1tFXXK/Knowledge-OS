#!/usr/bin/env node
/**
 * 译文层的骨架生成 / 覆盖率校验。
 *
 * 设计要点（为什么不是「把英文当 key」的字典）：
 *  - 以**指针**为 key（`overview[3]` / `types.Time.methods.Round[1]`…），避免手抄 171 行英文时
 *    出现肉眼无法察觉的差异，从而把「抄错了」伪装成「这段没译」。
 *  - 每项带 `en` 前缀守卫：应用译文时若原文已变，`en` 对不上 → 硬报错，防止语义漂移后译文张冠李戴。
 *
 * 用法：
 *   node scripts/go-doc-zh.mjs skeleton <doc.json> <zh.json>   生成/补全骨架（保留已有译文）
 *   node scripts/go-doc-zh.mjs fill     <doc.json> <zh.json> <map.json> [...]   按 {指针:译文} 批量补译（追加式）
 *   node scripts/go-doc-zh.mjs verify   <doc.json> <zh.json>   校验覆盖率与守卫
 *   node scripts/go-doc-zh.mjs check-render <out.md>           校验渲染产物（英文正文是否清零）
 *
 * check-render 与 verify 是两层不同的检查，都要跑：
 *   verify       —— 译文层自身：指针是否对得上、有没有空译（不碰产物）
 *   check-render —— 渲染产物：英文正文段落是否真的不再出现、译文是否都在（不碰译文层）
 * 只跑一层会漏：译文层全绿但渲染分支没接上（例如某个 doc 用了另一个渲染函数）时，
 * 产物里就会静默残留英文。
 */
import fs from 'node:fs';
import { walkDoc } from './go-doc-body.mjs';

const [cmd, docPath, zhPath] = process.argv.slice(2);
if (!cmd || !docPath) {
  console.error('用法: node scripts/go-doc-zh.mjs <skeleton|verify|check-render> <doc.json|out.md> [zh.json]');
  process.exit(1);
}
if ((cmd === 'skeleton' || cmd === 'verify') && !zhPath) {
  console.error(`${cmd} 需要 <doc.json> 与 <zh.json> 两个参数`);
  process.exit(1);
}

// ---------- check-render：校验渲染产物 ----------
if (cmd === 'check-render') {
  const mdPath = docPath;
  const jsonPath = mdPath.replace(/\.md$/, '.json');
  const htmlPath = mdPath.replace(/\.md$/, '.html');
  const docJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const src = (docJson.translation || {}).source;
  if (!src) {
    console.error(`❌ ${jsonPath} 里没有 translation.source —— 该产物不是译文版`);
    process.exit(1);
  }
  const tr = JSON.parse(fs.readFileSync(src, 'utf8')).translations || {};
  /** 译文层条目的值可能是字符串，也可能是 { en, zh } 对象 */
  const zhOf = (ptr) => {
    const v = tr[ptr];
    const z = typeof v === 'string' ? v : v && v.zh;
    return z || '\u0000'; // 缺译文时用不会出现的字符，保证比对必然失败
  };

  // md：去掉代码围栏内容后剩下的「说明文字」
  let fence = false;
  const prose = [];
  for (const l of fs.readFileSync(mdPath, 'utf8').split('\n')) {
    if (/^\s*```/.test(l)) { fence = !fence; continue; }
    if (!fence) prose.push(l);
  }
  const proseText = prose.join('\n');
  // html：去掉 <pre> / <details>；把实体还原成原字符（否则 < > & 会被误判为缺失）
  const htmlProse = fs
    .readFileSync(htmlPath, 'utf8')
    .replace(/<pre>[\s\S]*?<\/pre>/g, '')
    .replace(/<details[\s\S]*?<\/details>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

  const items = walkDoc(docJson);
  const strayMd = items.filter((it) => proseText.includes(it.en));
  const strayHtml = items.filter((it) => htmlProse.includes(it.en));
  // html 侧 `# 子标题` 渲染成真标题（`# ` 标记不出现），比对时归一化前缀
  const missMd = items.filter((it) => !proseText.includes(zhOf(it.ptr)));
  const missHtml = items.filter((it) => !htmlProse.includes(zhOf(it.ptr).replace(/^#\s+/, '')));

  const say = (label, arr, expect) => {
    const ok = arr.length === expect;
    console.log(`${ok ? '✅' : '❌'} ${label}：${arr.length}${arr.length ? ' → ' + arr.slice(0, 6).map((x) => x.ptr).join(', ') : ''}`);
    return ok;
  };
  console.log(`正文段总数：${items.length}`);
  const r = [
    say('md  残留英文正文', strayMd, 0),
    say('html 残留英文正文', strayHtml, 0),
    say('md  缺中文正文', missMd, 0),
    say('html 缺中文正文', missHtml, 0),
  ];
  if (r.every(Boolean)) console.log('\n✅ 渲染产物校验通过：英文正文已清零，中文全部到位');
  else { console.error('\n❌ 渲染产物校验未通过（上面标 ❌ 的项）'); process.exit(1); }
  process.exit(0);
}

const j = JSON.parse(fs.readFileSync(docPath, 'utf8'));
const items = walkDoc(j);
const GUARD = 60;

if (cmd === 'skeleton') {
  const prev = fs.existsSync(zhPath) ? JSON.parse(fs.readFileSync(zhPath, 'utf8')) : null;
  const prevT = (prev && prev.translations) || {};
  const translations = {};
  let kept = 0;
  for (const it of items) {
    const old = prevT[it.ptr];
    if (old && old.en === it.en.slice(0, GUARD) && old.zh) {
      translations[it.ptr] = old;
      kept++;
    } else {
      translations[it.ptr] = { en: it.en.slice(0, GUARD), zh: '' };
    }
  }
  const out = {
    _meta: {
      forPkg: j.pkg,
      forGoVersion: j.goVersion,
      generatedFrom: docPath.replace(/\\/g, '/'),
      note:
        '正文中译层。key 是指针（指向 outputs/*.json 中的位置），en 是英文原文前缀守卫，' +
        'zh 是译文。缩进行（源码声明 / banner / 表格）不在本表内——它们原样保留，不翻译。' +
        '校验：node scripts/go-doc-zh.mjs verify <doc.json> <本文件>',
      total: items.length,
    },
    translations,
  };
  fs.writeFileSync(zhPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(`骨架写出：${zhPath}`);
  console.log(`  条目 ${items.length} 条（保留已有译文 ${kept} 条，待译 ${items.length - kept} 条）`);
  process.exit(0);
}

if (cmd === 'verify') {
  const zh = JSON.parse(fs.readFileSync(zhPath, 'utf8'));
  const tr = zh.translations || {};
  const problems = [];
  const seen = new Set();
  let empty = 0;
  for (const it of items) {
    seen.add(it.ptr);
    const e = tr[it.ptr];
    if (!e) { problems.push(`缺条目 ${it.ptr}`); continue; }
    if (e.en !== it.en.slice(0, GUARD)) problems.push(`守卫不符 ${it.ptr}\n    表: ${e.en}\n    实: ${it.en.slice(0, GUARD)}`);
    if (!e.zh || !e.zh.trim()) { empty++; problems.push(`译文为空 ${it.ptr}`); }
  }
  const extra = Object.keys(tr).filter((k) => !seen.has(k));

  // 结构性检查：`#` 子标题必须仍以 `#` 开头；不误译代码行
  const shape = [];
  for (const it of items) {
    const z = (tr[it.ptr] || {}).zh || '';
    if (it.en.startsWith('#') && !z.startsWith('#')) shape.push(`${it.ptr} 原文是 # 子标题，译文未保留 #`);
    if (/^[A-Za-z0-9_"'`(),.*\[\]{}<>+=\/\\-]+$/.test(it.en) && it.en.length <= 40 && /[A-Za-z]{3,}/.test(it.en)) {
      shape.push(`${it.ptr} 原文疑似纯代码/标识符，请确认是否该译：${it.en}`);
    }
  }

  console.log(`覆盖率：${items.length - empty}/${items.length} 条有译文`);
  console.log(`多余条目：${extra.length}${extra.length ? ' → ' + extra.slice(0, 5).join(', ') : ''}`);
  console.log(`疑似代码行需人工确认：${shape.length}`);
  for (const s of shape) console.log('  ' + s);
  if (problems.length) {
    console.error(`\n❌ 校验未通过（${problems.length} 处）：`);
    for (const p of problems.slice(0, 40)) console.error('  ' + p);
    if (problems.length > 40) console.error(`  …另有 ${problems.length - 40} 处`);
    process.exit(1);
  }
  if (extra.length) {
    console.error('\n❌ 存在指向不存在位置的条目（原文可能已变）');
    process.exit(1);
  }
  console.log('\n✅ 译文层校验通过：无空译、无错位、无多余条目');
  process.exit(0);
}

if (cmd === 'fill') {
  // 用法：node scripts/go-doc-zh.mjs fill <doc.json> <zh.json> <map.json> [map2.json ...]
  // map 形如 { "<指针>": "<译文>", ... }（或 { ptr: { zh } }）——**只给译文**，
  // `en` 守卫从现有骨架里取，不必把英文原文再手抄一遍（抄错会把「抄错了」伪装成「没译」）。
  // 追加式：多个 map 依次合并，可分批翻译、逐批落盘，中断了也不丢已完成的批次。
  const mapPaths = process.argv.slice(5);
  if (!mapPaths.length) {
    console.error('fill 需要至少一个 <map.json>：node scripts/go-doc-zh.mjs fill <doc.json> <zh.json> <map.json> [...]');
    process.exit(1);
  }
  const zh = JSON.parse(fs.readFileSync(zhPath, 'utf8'));
  const tr = zh.translations || (zh.translations = {});
  let filled = 0;
  let overwritten = 0;
  const unknown = [];
  for (const mp of mapPaths) {
    const map = JSON.parse(fs.readFileSync(mp, 'utf8'));
    for (const [ptr, val] of Object.entries(map)) {
      const row = tr[ptr];
      if (!row) { unknown.push(ptr); continue; }
      const z = typeof val === 'string' ? val : val && val.zh;
      if (!z || !z.trim()) continue;
      if (row.zh && row.zh !== z) overwritten++;
      row.zh = z;
      filled++;
    }
  }
  fs.writeFileSync(zhPath, JSON.stringify(zh, null, 2) + '\n', 'utf8');
  console.log(`fill 完成：写入 ${filled} 条 → ${zhPath}`);
  if (overwritten) console.log(`  ⚠️ 覆盖已有译文 ${overwritten} 条`);
  const still = items.filter((it) => {
    const e = tr[it.ptr];
    return !e || !e.zh || !e.zh.trim();
  }).length;
  console.log(`  剩余待译 ${still} / ${items.length}`);
  if (unknown.length) {
    console.error(`\n❌ 映射里有 ${unknown.length} 个指针在本包译文中找不到（拼错指针会让译文静默丢失）：`);
    for (const u of unknown.slice(0, 20)) console.error('   ' + u);
    process.exit(1);
  }
  process.exit(0);
}

console.error('未知子命令：' + cmd);
process.exit(1);
