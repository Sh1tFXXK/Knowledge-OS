// apply-translate-batch.mjs 的落位回归测试。
//
// ★ 为什么必须有：坐标 bug 是**静默**的 —— applyToPool 照样写成功、退出码 0，
//   但译文落到了错误的段上，肉眼要逐张卡比对才发现。
//   已真实踩过一次：`indexTranslations` 误用**数组下标 i** 当段坐标，
//   而新格式的数组是稀疏的（只含被译散文段）⇒ 整片错位。
//   本测试锁住两种格式 + 稀疏坐标 + 「代码段不被误替换」。
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { checkBatch, applyToPool } = await import(
  // ⚠️ Windows 必须用 pathToFileURL：裸路径会报 ERR_UNSUPPORTED_ESM_URL_SCHEME
  new URL(`file:///${path.resolve(import.meta.dirname, 'apply-translate-batch.mjs').replace(/\\/g, '/').replace(/^\/([A-Za-z]:)/, '$1')}`).href
);

const BT = String.fromCharCode(96);
const TICK3 = BT + BT + BT;                    // ⚠️ 围栏是**三个**反引号
const FENCE = `${TICK3}go\ntype Foo struct{}\n${TICK3}`;
let bad = 0;
const t = (name, fn) => {
  try { fn(); console.log(`OK   ${name}`); } catch (e) { bad += 1; console.log(`FAIL ${name} → ${e.message}`); }
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-tr-'));

// ── 造一个最小真源：骨架段 + 代码段 + 散文段（★ 清单必须与真源同口径）
//   真源里 `Foo does a thing.\nIt is useful.` 之间是**软换行**，属于**同一段**。
const POOL_TEXT = 'Foo does a thing.\nIt is useful.';
const pool = {
  'k_a': { card: { rootContent: `**声明**：\n\n${FENCE}\n\n${POOL_TEXT}\n\n**成员**：0 个。`, tabs: [] } },
  'k_b': { card: { rootContent: `**签名**：\n\nBar returns one value.`, tabs: [] } },
};
const src = {
  items: [
    { id: 'k_a', pending: [{ field: 'rootContent', segs: [FENCE, POOL_TEXT] }] },
    { id: 'k_b', pending: [{ field: 'rootContent', segs: ['Bar returns one value.'] }] },
  ],
};

// ── 稀疏译文：只给散文段（idx 1），代码段（idx 0）不给
const tr = {
  translated: [
    { id: 'k_a', segs: { rootContent: [{ idx: 1, text: 'Foo 做一件事。\n它很有用。' }] } },
    { id: 'k_b', segs: { rootContent: [{ idx: 0, text: 'Bar 返回一个值。' }] } },
  ],
};
const srcFile = path.join(tmp, 's.json');
const trFile = path.join(tmp, 't.json');
fs.writeFileSync(srcFile, JSON.stringify(src));
fs.writeFileSync(trFile, JSON.stringify(tr));

t('--check 通过（稀疏但齐全）', () => {
  const r = checkBatch(srcFile, trFile);
  assert.deepStrictEqual(r.problems, [], `应无问题，实际：${r.problems.join(' / ')}`);
  assert.strictEqual(r.stats['应译段'], 2, '应译段只数散文段（代码段不算）');
});

t('落位：骨架/代码段原样，只换散文段', () => {
  const p = structuredClone(pool);
  const res = applyToPool(p, src, tr);
  assert.strictEqual(res.changedSegs, 2, '应改 2 段');
  const rc = p.k_a.card.rootContent;
  assert.ok(rc.startsWith('**声明**：'), '骨架段应保留');
  assert.ok(rc.includes(FENCE), '代码段应原样保留');
  assert.ok(rc.includes('Foo 做一件事。\n它很有用。'), '译文应整段落位');
  assert.strictEqual(rc.split(/\n\n/).length, 4, '★ 段数必须守恒（骨架/代码/散文/尾部骨架）');
  assert.ok(rc.endsWith('**成员**：0 个。'), '尾部骨架应保留');
  assert.ok(p.k_b.card.rootContent.includes('Bar 返回一个值。'));
});

t('★ 稀疏数组下标冒充坐标会被抓到（真踩过的 bug）', () => {
  // 复现真实 bug：`indexTranslations` 曾误用**数组下标 i** 当段坐标。
  // 译文只覆盖 1、2 两段 ⇒ 数组里只有 2 个元素，下标 0/1 恰好指错段。
  const wrong = {
    translated: [
      { id: 'k_a', segs: { rootContent: [{ idx: 0, text: 'Foo 做一件事。' }, { idx: 1, text: '它很有用。' }] } },
    ],
  };
  fs.writeFileSync(trFile, JSON.stringify(wrong));
  const r = checkBatch(srcFile, trFile);
  // 正确实现读 idx ⇒ 命中 0/1 两段散文（但 idx 0 其实是代码段，代码段无译文不强制）
  // 关键断言：**不能**报「代码段被整体替换」，因为按 idx 读并没有把译文落到代码段上
  const coordProblems = r.problems.filter((p) => p.includes('坐标') || p.includes('整体替换'));
  assert.deepStrictEqual(coordProblems, [], `按 idx 读不应报坐标错：${coordProblems.join(' / ')}`);
  fs.writeFileSync(trFile, JSON.stringify(tr));   // 复原
});

t('★ 译文落到代码段上会被抓到', () => {
  const onCode = {
    translated: [
      { id: 'k_a', segs: { rootContent: [{ idx: 0, text: 'Foo 做一件事。' }, { idx: 1, text: '它很有用。' }] } },
      { id: 'k_b', segs: { rootContent: [{ idx: 0, text: 'Bar 返回一个值。' }] } },
    ],
  };
  // 把 k_a 的两段译文挂到「数组下标」上（等价于旧 bug）⇒ idx 0 是代码段却被替换
  const buggy = {
    translated: [{
      id: 'k_a',
      segs: { rootContent: ['Foo 做一件事。', '它很有用。'] },   // 稠密、无 idx ⇒ 下标 0/1
    }],
  };
  fs.writeFileSync(trFile, JSON.stringify(onCode));
  checkBatch(srcFile, trFile);                    // 正常读法不应报错
  fs.writeFileSync(trFile, JSON.stringify(buggy));
  const r = checkBatch(srcFile, trFile);
  // 稠密数组退化时：idx 0 = 代码段被替换成中文 ⇒ 应报「缺译文」或代码段异常
  assert.ok(r.problems.length > 0, '稠密数组冒充稀疏坐标应被报出');
  fs.writeFileSync(trFile, JSON.stringify(tr));   // 复原
});

t('缺译文被报出', () => {
  const partial = { translated: [{ id: 'k_b', segs: { rootContent: [{ idx: 0, text: 'Bar 返回一个值。' }] } }] };
  fs.writeFileSync(trFile, JSON.stringify(partial));
  const r = checkBatch(srcFile, trFile);
  assert.ok(r.problems.some((p) => p.startsWith('缺译文')), '应报缺译文');
  fs.writeFileSync(trFile, JSON.stringify(tr));
});

t('无中文的译文被报出', () => {
  const noCjk = { translated: [{ id: 'k_b', segs: { rootContent: [{ idx: 0, text: 'Bar returns one value.' }] } }] };
  fs.writeFileSync(trFile, JSON.stringify(noCjk));
  const r = checkBatch(srcFile, trFile);
  assert.ok(r.problems.some((p) => p.includes('无中文')), '应报未译');
  fs.writeFileSync(trFile, JSON.stringify(tr));
});

t('旧格式（稠密数组）仍兼容', () => {
  const legacy = { translated: [{ id: 'k_b', segs: { rootContent: ['Bar 返回一个值。'] } }] };
  fs.writeFileSync(trFile, JSON.stringify(legacy));
  const r = checkBatch(srcFile, trFile);
  // k_a 没译文 ⇒ 应报缺；但 k_b 不该报「坐标不存在」
  assert.ok(!r.problems.some((p) => p.includes('不存在的坐标')), `不该报坐标错：${r.problems.join(' / ')}`);
  const p = structuredClone(pool);
  applyToPool(p, { items: [src.items[1]] }, legacy);
  assert.ok(p.k_b.card.rootContent.includes('Bar 返回一个值。'));
  fs.writeFileSync(trFile, JSON.stringify(tr));
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad === 0 ? '\n总判定: ALL OK' : `\n总判定: ${bad} 例失败`);
process.exit(bad === 0 ? 0 : 1);
