import fs from 'node:fs';

/**
 * 把 cpuprofile 的 self-time 节点回溯成**带调用栈**的火焰视角。
 * 单看 self time 只能拿到 minified 名（`on` / 匿名），必须靠 parentId 链
 * 一路上溯才能落到 src 源码的函数名上 —— 这才是能直接改的读数。
 */
const file = process.argv[2] || 'outputs/perf/cpuprofile-demo_cs.cpuprofile';
const TOP = Number(process.argv[3] || 6);
const p = JSON.parse(fs.readFileSync(file, 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const parentOf = new Map();
for (const n of p.nodes) for (const c of n.children || []) parentOf.set(c, n.id);

const selfById = new Map();
for (let i = 0; i < p.samples.length; i++) {
  const id = p.samples[i];
  const dt = p.timeDeltas[i] || 0;
  selfById.set(id, (selfById.get(id) || 0) + dt);
}
const total = [...selfById.values()].reduce((a, b) => a + b, 0);

const label = (n) => {
  const f = n.callFrame;
  const url = (f.url || '').replace(/^https?:\/\/[^/]+/, '') || '(native)';
  return (f.functionName || '(匿名)') + ' @' + url + ':' + (f.lineNumber + 1) + ':' + (f.columnNumber);
};
const pct = (v) => (total ? ((v / total) * 100).toFixed(1) : '0') + '%';
const fmt = (v) => (v >= 1000 ? (v / 1000).toFixed(2) + 's' : Math.round(v) + 'ms');

console.log('总 self time：' + fmt(total) + '（' + p.samples.length + ' 个采样）\n');
console.log('═══ Top ' + TOP + ' 热点的完整上溯调用栈 ═══\n');

const top = [...selfById.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP);
for (const [id, v] of top) {
  console.log('● ' + fmt(v) + '  ' + pct(v) + '  ' + label(byId.get(id)));
  // 上溯 14 层，标出项目代码行
  let cur = id, depth = 0, chain = [];
  while (cur != null && depth < 14) {
    const n = byId.get(cur);
    if (!n) break;
    const f = n.callFrame;
    const url = (f.url || '').replace(/^https?:\/\/[^/]+/, '');
    const isOwn = url.includes('/assets/index-') || url.includes('/assets/chunk-');
    const isVendor = url.includes('vendor-react');
    const mark = isOwn ? '  ← 项目' : isVendor ? '  (react)' : '';
    chain.push('     ' + '  '.repeat(Math.min(depth, 8)) + (f.functionName || '(匿名)') + ' :' + (f.lineNumber + 1) + mark);
    cur = parentOf.get(cur);
    depth++;
  }
  chain.forEach((c) => console.log(c));
  console.log('');
}

// 聚合：按「调用栈里出现的第一个项目源码文件+行」粗归因
console.log('═══ 按 URL 归因（self time）═══');
const byUrl = new Map();
for (const [id, v] of selfById) {
  const n = byId.get(id);
  const url = ((n?.callFrame?.url) || '(native)').replace(/^https?:\/\/[^/]+/, '');
  byUrl.set(url, (byUrl.get(url) || 0) + v);
}
[...byUrl.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
  .forEach(([u, v]) => console.log('  ' + fmt(v).padStart(9) + '  ' + pct(v).padStart(6) + '  ' + u));
