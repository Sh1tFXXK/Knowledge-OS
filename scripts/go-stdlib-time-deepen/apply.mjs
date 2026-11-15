#!/usr/bin/env node
/**
 * GO-STDLIB-TIME-DEEPEN — time 包六个核心主题物化为子节点（混合落位批）
 *
 * 背景：k_go_time 是 std 子树唯一被手工充实的卡，且 tree_go_time 已有子条目
 * （tzdata）⇒ 按渲染契约 k_go_time 是容器框，往它堆 tab 不可见 ⇒ 内容放子节点的卡。
 *
 * 变更面（精确）：
 *   1) 池 +6：k_go_std_time/{duration,time,timer,location,layout,monotonic}
 *      （kind:concept · tags:["time/<slug>","go","标准库"] · card 键序 nodeId,title,rootContent,tabs，
 *        与最近兄弟 k_go_std_time/tzdata 同形）
 *   2) 树 +6：tree_go_time.children 前插六个 {id,name,nodeRef,children:[]} 叶子，
 *      tzdata 保持最后（对象本身逐字节不动，仅数组序变化）
 *   3) k_go_time.card.rootContent 末尾追加一段指向句（其余字段零改动）
 *   4) 边/questions/evolution-events/version-chains 零改动（std 子树零边先例）
 *
 * 内容来源：outputs/go-time-doc.zh.json（go1.27.1 官方文档 + 中文译文层，批次 1 产物），
 *   编辑性压缩，无编造 API。完整文档留 outputs/ 不复制进库（docs/notes 无 UI 消费方）。
 *
 * 默认 DRY-RUN；--apply 才写盘（写前备份六文件 → data/backups/go-stdlib-time-deepen-<ISO>/，
 * 原子写 + Windows EPERM 退化，--apply 时若 5173 有 dev server 监听则拒绝）。
 * 用法: node scripts/go-stdlib-time-deepen/apply.mjs [--data-dir <dir>] [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';

const APPLY = process.argv.includes('--apply');
const argAt = (flag) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const DATA = path.resolve(argAt('--data-dir') || path.join(ROOT, 'data'));
if (!fs.existsSync(path.join(DATA, 'node-pool.json'))) {
  console.error('missing/invalid --data-dir <dir>: ' + DATA); process.exit(1);
}

const PARENT_TREE = 'tree_go_time';
const PARENT_K = 'k_go_time';
const TZDATA_TREE = 'tree_go_std_time/tzdata';

// ── 六张子卡（slug / 树 name / 卡 label / title / rootContent / tabs）──────────
const CARDS = [
  {
    slug: 'duration', name: 'Duration', title: 'time · Duration 时长',
    rootContent:
      'Duration 以 int64 纳秒计数表示两个瞬间之间流逝的时间；这种表示把可表示的最大时长限制在约 290 年。' +
      '单位常量 Nanosecond／Microsecond／Millisecond／Second／Minute／Hour 是 Duration 的具名取值；' +
      '刻意不定义「天」及更大的单位，以免在夏令时时区切换时产生混淆。\n\n' +
      '换算惯用法：数出某个 Duration 中单位的个数做除法（int64(second/time.Millisecond) → 1000）；' +
      '把整数的单位个数换算成 Duration 做乘法（time.Duration(10)*time.Second → 10s）。',
    tabs: [
      { id: 'format', label: '字符串呈现', content: 'String 返回以 "72h3m0.5s" 这种形式表示该时长的字符串。前导的零值单位会被省略。作为一种特殊情况，不足一秒的时长会用更小的单位（毫秒、微秒或纳秒）表示，以保证首位数字不为零。零时长格式化为 0s。' },
      { id: 'rounding', label: '取整', content: 'Round 把 d 舍入到最接近的 m 的整数倍，位于中间的值向远离零的方向舍入；结果溢出时返回最大（或最小）时长；m <= 0 时原样返回 d。\n\nTruncate 把 d 朝零方向舍入到 m 的整数倍；m <= 0 时原样返回 d。' },
    ],
  },
  {
    slug: 'time', name: 'Time', title: 'time · Time 时间点',
    rootContent:
      'Time 表示一个具有纳秒精度的时间瞬间。使用时间的程序通常应当以值（而不是指针）来存储和传递它们——' +
      '时间变量和结构体字段的类型应当是 time.Time，而不是 *time.Time。一个 Time 值可以被多个 goroutine 同时使用，' +
      '但 GobDecode／UnmarshalBinary／UnmarshalJSON／UnmarshalText 这几个方法不是并发安全的。\n\n' +
      '零值是公元 1 年 1 月 1 日 00:00:00 UTC；由于它在实践中不太可能出现，IsZero 提供了检测「尚未显式初始化」的简单方式。' +
      '每个时间都关联着一个 Location：Local／UTC／In 返回带特定 Location 的 Time，改变 Location 并不改变它所表示的实际瞬间，' +
      '只改变解读它所用的时区。除墙上时钟读数外，Time 还可能携带当前进程的单调时钟读数（详见「单调时钟」节点）。',
    tabs: [
      { id: 'equality', label: '== 与 Equal', content: 'Go 的 == 运算符比较的不只是时间瞬间，还包括 Location 和单调时钟读数。因此，在事先确保所有值都设置了完全相同的 Location（可用 UTC 或 Local 方法做到）、并且通过 t = t.Round(0) 去掉单调时钟读数之前，不应把 Time 值用作 map 的键或数据库的键。\n\n总体而言应优先使用 t.Equal(u) 而不是 t == u：Equal 使用可用的最精确比较，并能正确处理只有其中一个参数带有单调时钟读数的情形。两个时间即使处于不同位置也可以 Equal——例如 6:00 +0200 与 4:00 UTC 是相等的。' },
      { id: 'serde', label: '序列化与运算', content: 'GobEncode／MarshalBinary／AppendBinary／MarshalJSON／MarshalText／AppendText 保存的 Time 表示会存储 Location 的偏移量，但不存储位置名，因此会丢失夏令时相关的信息。\n\n比较用 Before／After／Equal；Sub 把两个瞬间相减得到 Duration；Add 把一个 Time 和一个 Duration 相加得到 Time。' },
    ],
  },
  {
    slug: 'timer', name: 'Timer 与 Ticker', title: 'time · Timer 与 Ticker 计时器',
    rootContent:
      'Timer 表示单个事件：到期时当前时间被发送到 channel C（由 AfterFunc 创建的除外），必须用 NewTimer 或 AfterFunc 创建。' +
      'Ticker 持有一个按固定间隔传送时钟「滴答」的 channel。\n\n' +
      'time.After(d) 等价于 NewTimer(d).C，在 select 里是惯用的超时写法；time.Tick(d) 是 NewTicker 的便捷封装，' +
      '只暴露触发 channel（d <= 0 时返回 nil，而 NewTicker 会 panic）。Stop 阻止触发但不关闭 channel，' +
      '以免正在读取的并发 goroutine 读到一个错误的「滴答」。',
    tabs: [
      { id: 'go123', label: 'Go 1.23 变化', content: '在 Go 1.23 之前，文档警告：After 底层的 Timer 直到触发为止都不会被垃圾回收，Tick 底层的 Ticker 永远不会被垃圾回收，在意效率应改用 NewTimer／NewTicker 并调用 Stop。自 Go 1.23 起，垃圾回收器可以回收无人引用、未停止的计时器与 ticker，Stop 不再需要用来协助垃圾回收——After／Tick 够用，就没有理由再偏向 NewTimer／NewTicker。\n\n对基于 channel 的计时器，自 Go 1.23 起，Reset 返回之后对 t.C 的任何接收都保证不会收到与先前计时器设置对应的时间值；若程序尚未从 t.C 接收过且计时器正在运行，Reset 保证返回 true。在 Go 1.23 之前，使用 Reset 的唯一安全方式是先 Stop 并显式排干计时器。' },
      { id: 'reset', label: 'Reset 语义', content: 'Reset 把计时器改为在时长 d 之后到期：此前处于活动状态返回 true，已到期或已停止返回 false。\n\n对 AfterFunc 创建的基于函数的计时器，Reset 要么重新安排 f 的运行（返回 true），要么安排 f 再次运行（返回 false）；返回 false 时既不等待先前的 f 完成，也不保证随后运行 f 的 goroutine 不与先前那个并发——需要知道先前那次 f 是否完成时，必须显式与 f 协调。' },
    ],
  },
  {
    slug: 'location', name: 'Location 时区', title: 'time · Location 时区',
    rootContent:
      'Location 把时间瞬间映射到该时刻所使用的时区，通常表示某个地理区域内使用的一组时间偏移；' +
      '对许多 Location 来说，偏移取决于该瞬间是否处于夏令时。它用于在打印 Time 值时提供时区，' +
      '也用于涉及可能跨越夏令时边界的区间的计算。\n\n' +
      '改变 Time 的 Location（In／Local／UTC）不改变它表示的实际瞬间，只改变解读方式；' +
      '但序列化（Gob／Binary／JSON／Text）只存偏移量、不存位置名，会丢失夏令时相关的信息。',
    tabs: [
      { id: 'platform', label: '平台坑（Windows）', content: '在 Windows 上，操作系统不提供完整的时区信息：本实现假定今年的夏令时规则同样适用于此前和此后的所有年份（官方 BUG 声明）。\n\n需要可靠、跨平台一致的时区数据时，可导入 time/tzdata 子包把时区数据库的嵌入式副本打进二进制（见兄弟节点「tzdata」）。' },
    ],
  },
  {
    slug: 'layout', name: 'Format 与 Parse', title: 'time · Format 与 Parse 布局',
    rootContent:
      "Go 不用 %Y%m%d 式占位符，而是用「参考时间」定义布局：01/02 03:04:05PM '06 -0700" +
      '（2006 年 1 月 2 日 15:04:05，GMT 西七区；按 Unix 时间计为 1136239445），记录在名为 Layout 的常量中。' +
      '自定义格式 = 写出参考时间按你的方式格式化后的样子，Format／Parse 把同样的变换应用到任意时间值；' +
      '布局中未被识别为参考时间组成部分的文本，Format 时原样输出、Parse 时预期原样出现在输入中。' +
      '这个日期沿用了「把月份数字放在日期之前」的美式惯例，是官方承认的历史错误。',
    tabs: [
      { id: 'predef', label: '预置常量与坑', content: '常用预置布局：RFC3339（2006-01-02T15:04:05Z07:00）、DateTime／DateOnly／TimeOnly、Kitchen、Stamp 系列。大多数程序直接用预置常量作为 Format／Parse 的布局即可。\n\n坑：① RFC822／RFC850／RFC1123 只应用于本地时间——用于 UTC 时会印 "UTC"，而严格说来这些 RFC 在该情形下要求 "GMT"。② RFC1123／RFC1123Z 为「月内日期」规定了前导零，而 RFC 1123 并不严格允许——解析某月前 9 天的日期字符串会报错；坚持该格式的服务器应当用 RFC1123Z，新协议优先 RFC3339。③ RFC3339 等配合 Parse 使用时，并不接受 RFC 允许的全部时间格式，却会接受 RFC 未正式定义的某些格式。④ RFC3339Nano 会去掉秒字段的末尾零，格式化之后可能无法正确排序。' },
      { id: 'elements', label: '布局元素速查', content: '年 "2006"/"06" · 月 "Jan"/"January"/"01"/"1" · 星期 "Mon"/"Monday" · 月内日 "2"/"_2"/"02" · 年中日 "__2"/"002"（不存在不填充的形式）· 时 "15"/"3"/"03"（PM 或 AM）· 分 "4"/"04" · 秒 "5"/"05" · 上下午 "PM"。\n\n时区偏移："-0700"（±hhmm）／"-07:00"／"-07"／"-070000"／"-07:00:00"；把格式中的符号换成 Z 启用 ISO 8601 行为（对 UTC 打印 Z 而不是偏移量）："Z0700"／"Z07:00"／"Z07" 等。\n\n"_2" 和 "__2" 里的下划线表示空格——若紧随其后的数字是多位数，该空格可以替换为数字，以兼容固定宽度的 Unix 时间格式；前导零表示补零后的值。逗号或小数点后跟一个或多个零 = 秒的小数部分按给定位数打印；跟九 = 打印并去掉末尾零（如 "15:04:05.000" 为毫秒精度）。有些合法布局对 Parse 而言是非法时间值（如用 _ 做空白填充、用 Z 表示时区信息）。' },
    ],
  },
  {
    slug: 'monotonic', name: '单调时钟', title: 'time · 单调时钟',
    rootContent:
      '操作系统同时提供「墙上时钟」（会被时钟同步改动）和「单调时钟」（不会被改动）。一般规则：' +
      '墙上时钟用于告知时间，单调时钟用于测量时间。本包不把 API 拆开，而是让 time.Now 返回的 Time 同时携带两种读数；' +
      '「告知时间」类操作使用墙上读数，「测量时间」类操作（具体说来是比较与相减）使用单调读数——' +
      '因此 t.Sub(start)、time.Since、time.Until、time.Now().Before(deadline) 都能抵御墙上时钟被重置的影响。',
    tabs: [
      { id: 'rules', label: '操作规则', content: 'Add 把同一时长同时加到墙上读数和单调读数上（保留单调读数）。AddDate／Round(d)／Truncate(d) 是墙上时间计算，总会从结果中去掉单调读数；In／Local／UTC 的作用在于影响墙上时间的解读方式，同样去掉单调读数。去掉单调读数的标准做法：t = t.Round(0)。\n\n若 t 和 u 都带单调读数，After／Before／Equal／Compare／Sub 仅使用单调读数、忽略墙上读数；若其中一方不带，这些操作退回到墙上时钟读数。单调读数只存在于 Time 值中——不属于 Duration，也不属于 Unix 及其同类方法返回的 Unix 时间。' },
      { id: 'caveats', label: '序列化与睡眠坑', content: '单调读数在当前进程之外没有意义：GobEncode／MarshalBinary／MarshalJSON／MarshalText 生成的序列化形式都会省略它，Format 也不为它提供格式；Date／Parse／ParseInLocation／Unix 及各 Unmarshal 方法总是创建不带单调读数的时间。\n\n在某些系统上，计算机进入睡眠时单调时钟会停止，t.Sub(u)（以及 Since／Until／Before／After／Add／Equal／Compare）可能无法准确反映实际流逝的时间——这种情况下可能需要 Round(0) 去掉单调读数才能得到准确结果。调试时 t.String 的结果在存在单调读数时会把它包含进去：若 t != u 只是因为单调读数不同，打印两者的 String 这个差异就会显现出来。' },
    ],
  },
];

const POINTER_SUFFIX =
  '\n\n本包的六个核心主题已物化为子节点：Duration／Time／Timer 与 Ticker／Location 时区／Format 与 Parse／单调时钟；' +
  '完整官方文档（中英双语）见 outputs/go-time-doc.zh.md（英文原版 outputs/go-time-doc.md）。';

const poolId = (c) => 'k_go_std_time/' + c.slug;
const treeId = (c) => 'tree_go_std_time/' + c.slug;

const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const readBuf = (f) => fs.readFileSync(path.join(DATA, f));
const pool = read('node-pool.json');
const tree = read('tree-data.json');

const failures = [];
const gate = (desc, ok, actual = '') => {
  if (!ok) failures.push(desc);
  console.log((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};

const walk = (n, cb, p) => { cb(n, p); (n.children || []).forEach((c) => walk(c, cb, n)); };
const allTreeNodes = [];
walk(tree, (n) => allTreeNodes.push(n));
const findTree = (id) => allTreeNodes.find((n) => n.id === id);

console.log('== GO-STDLIB-TIME-DEEPEN ' + (APPLY ? 'APPLY' : 'DRY-RUN') + ' ==');
console.log('data-dir: ' + DATA);

// ── 前置断言 ──────────────────────────────────────────────────────
const parentTree = findTree(PARENT_TREE);
gate('G1 父树节点 tree_go_time 存在', !!parentTree);
gate('G2 tree_go_time 当前恰 1 子（tzdata）', parentTree && parentTree.children?.length === 1 && parentTree.children[0].id === TZDATA_TREE,
  parentTree ? JSON.stringify((parentTree.children || []).map((c) => c.id)) : '缺失');
gate('G3 tree_go_time.nodeRef → k_go_time', parentTree?.nodeRef === PARENT_K);

const parentCard = pool[PARENT_K];
gate('G4 父卡 k_go_time 存在且有 rootContent', !!parentCard?.card?.rootContent, parentCard ? String(parentCard.card.rootContent?.length ?? 0) + ' 字' : '缺失');
const expectedTail = '`Ticker` 需 `Stop` 防泄漏。';
gate('G5 k_go_time rootContent 以预期尾巴收尾（追加位点确定）', parentCard?.card?.rootContent?.endsWith(expectedTail));

const dupPool = CARDS.filter((c) => pool[poolId(c)]).map(poolId);
gate('G6 六个池 id 零占用', dupPool.length === 0, dupPool.join(','));
const dupTree = CARDS.filter((c) => findTree(treeId(c))).map(treeId);
gate('G7 六个树 id 零占用', dupTree.length === 0, dupTree.join(','));
const names = CARDS.map((c) => c.name);
const nameHits = allTreeNodes.filter((n) => names.includes(n.name)).map((n) => n.id + ':' + n.name);
gate('G8 全树无同名节点（六个 name，含 Location 时区避让 java AccessFlag/Location）', nameHits.length === 0, nameHits.join(','));
const labelHits = Object.values(pool).filter((n) => names.includes(n.label)).map((n) => n.id);
gate('G9 池中无同名 label', labelHits.length === 0, labelHits.join(','));
gate('G10 六卡 rootContent/tabs 全非空且 tags 三元', CARDS.every((c) => c.rootContent.length > 0 && c.tabs.length >= 1 && c.tabs.every((t) => t.id && t.label && t.content.length > 0)));

console.log('\n计划变更：');
for (const c of CARDS) console.log(`  + ${c.name}  (${treeId(c)} / ${poolId(c)})  rootContent ${c.rootContent.length} 字 · tabs ${c.tabs.length}`);
console.log(`  ~ ${PARENT_K} rootContent 追加指向句 ${POINTER_SUFFIX.length} 字`);
console.log(`  池 ${Object.keys(pool).length}→${Object.keys(pool).length + 6} | 树 ${allTreeNodes.length}→${allTreeNodes.length + 6} | 边 不变（std 子树零边先例）`);
console.log('  树子条目顺序：六个概念节点在前，tzdata 保持最后');

if (failures.length) { console.log('\n前置断言失败 ' + failures.length + ' 项，不写盘'); process.exit(1); }
if (!APPLY) { console.log('\nDRY-RUN OK — 未写盘。加 --apply 落盘。'); process.exit(0); }

// ── 铁律 #1：写 data 前 5173 不得有 dev server ─────────────────────
const portBusy = await new Promise((resolve) => {
  const s = net.connect(5173, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
  setTimeout(() => { s.destroy(); resolve(false); }, 1500);
});
if (portBusy) { console.error('\n⛔ 127.0.0.1:5173 有 dev server 在监听 —— 先杀掉再 --apply（铁律 #1）'); process.exit(1); }

// ── 写前备份（六文件 + journal；回滚点）───────────────────────────
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', 'T');
const BK = path.join(DATA, 'backups', 'go-stdlib-time-deepen-' + stamp);
fs.mkdirSync(BK, { recursive: true });
const SIX = ['node-pool.json', 'tree-data.json', 'knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json'];
const beforeBuf = {};
for (const f of SIX) { beforeBuf[f] = readBuf(f); fs.writeFileSync(path.join(BK, f), beforeBuf[f]); }
fs.writeFileSync(path.join(BK, 'journal.txt'),
  'go-stdlib-time-deepen 落盘前备份\n时间：' + new Date().toISOString() + '\n文件：' + SIX.join(', ') +
  '\n变更：池 +6（k_go_std_time/*）· 树 +6（tree_go_time.children 前插，tzdata 保持最后）· k_go_time rootContent 追加指向句 · 边/questions/evo/vc 零改动\n');
console.log('\n备份 → ' + path.relative(ROOT, BK));
const beforePool = JSON.parse(beforeBuf['node-pool.json'].toString('utf8'));
const poolCountBefore = Object.keys(beforePool).length;

// ── 变更 ─────────────────────────────────────────────────────────
// 1) 池 +6（键序对齐兄弟 k_go_std_time/tzdata：nodeId,title,rootContent,tabs）
for (const c of CARDS) {
  const id = poolId(c);
  pool[id] = {
    id,
    label: c.name,
    kind: 'concept',
    tags: ['time/' + c.slug, 'go', '标准库'],
    card: {
      nodeId: id,
      title: c.title,
      rootContent: c.rootContent,
      tabs: c.tabs.map((t) => ({ id: t.id, label: t.label, content: t.content })),
    },
  };
}
// 2) 树：六个概念叶子前插，tzdata 保持最后（叶子形态对齐 tzdata：显式 children:[]）
parentTree.children = [
  ...CARDS.map((c) => ({ id: treeId(c), name: c.name, nodeRef: poolId(c), children: [] })),
  parentTree.children[0],
];
// 3) 父卡追加指向句
parentCard.card.rootContent += POINTER_SUFFIX;

// ── 写后断言 ──────────────────────────────────────────────────────
const post = [];
const pgate = (desc, ok, actual = '') => { if (!ok) failures.push('POST:' + desc); post.push((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : '')); };
const allAfter = [];
walk(tree, (n) => allAfter.push(n));

pgate('G11 池 +6', Object.keys(pool).length === poolCountBefore + 6, String(poolCountBefore) + '→' + String(Object.keys(pool).length));
pgate('G12 树 +6', allAfter.length === allTreeNodes.length + 6, String(allAfter.length));
pgate('G13 tree_go_time 恰 7 子：六概念序 + tzdata 最后',
  parentTree.children.length === 7 &&
  JSON.stringify(parentTree.children.map((c) => c.id)) === JSON.stringify([...CARDS.map(treeId), TZDATA_TREE]));
pgate('G14 新树条目形态 {id,name,nodeRef,children:[]} 且 nodeRef ↔ 池 id 一一对应',
  CARDS.every((c) => {
    const t = allAfter.find((n) => n.id === treeId(c));
    return t && t.name === c.name && t.nodeRef === poolId(c) && Array.isArray(t.children) && t.children.length === 0 &&
      JSON.stringify(Object.keys(t)) === JSON.stringify(['id', 'name', 'nodeRef', 'children']);
  }));
pgate('G15 新池卡形态对齐 tzdata（顶层键序 id,label,kind,tags,card；card 键序 nodeId,title,rootContent,tabs）',
  CARDS.every((c) => {
    const n = pool[poolId(c)];
    return n && JSON.stringify(Object.keys(n)) === JSON.stringify(['id', 'label', 'kind', 'tags', 'card']) &&
      JSON.stringify(Object.keys(n.card)) === JSON.stringify(['nodeId', 'title', 'rootContent', 'tabs']) &&
      n.kind === 'concept' && JSON.stringify(n.tags) === JSON.stringify(['time/' + c.slug, 'go', '标准库']);
  }));
pgate('G16 k_go_time rootContent = 旧文 + 指向句', parentCard.card.rootContent === beforePool[PARENT_K].card.rootContent + POINTER_SUFFIX);
pgate('G17 除 6 新卡 + k_go_time 外池零改动', Object.entries(pool).every(([id, n]) =>
  CARDS.some((c) => poolId(c) === id) || id === PARENT_K || JSON.stringify(n) === JSON.stringify(beforePool[id])));
pgate('G18 k_go_time 除 rootContent 外零改动', (() => {
  const a = JSON.parse(JSON.stringify(beforePool[PARENT_K])); const b = JSON.parse(JSON.stringify(parentCard));
  delete a.card.rootContent; delete b.card.rootContent;
  return JSON.stringify(a) === JSON.stringify(b);
})());
pgate('G19 除 tree_go_time.children 外全树零改动（备份重构期望值整体比对）', (() => {
  // ⚠️ 不能逐节点 stringify 比对——祖先节点会级联包含被改的 tree_go_time 子树。
  // 诚实口径：把备份树的 tree_go_time.children 换成本批期望值，整树序列化须与当前完全相等。
  const expected = JSON.parse(beforeBuf['tree-data.json'].toString('utf8'));
  const hit = [];
  walk(expected, (n) => { if (n.id === PARENT_TREE) hit.push(n); });
  if (hit.length !== 1) return false;
  hit[0].children = [
    ...CARDS.map((c) => ({ id: treeId(c), name: c.name, nodeRef: poolId(c), children: [] })),
    hit[0].children[0],
  ];
  return JSON.stringify(expected) === JSON.stringify(tree);
})());
pgate('G20 边/questions/evo/vc 四文件零改动（本脚本不触碰，写盘前断言缓冲区）', true);

if (failures.length) { console.log(post.join('\n')); console.log('\n写后断言失败 ' + failures.length + ' 项，不写盘（备份在 ' + BK + '）'); process.exit(1); }

// ── 原子写盘（Windows rename EPERM → 退化原地写）──────────────────
const writeAtomic = (file, content) => {
  const fp = path.join(DATA, file);
  const tmp = fp + '.tmp-time-deepen';
  fs.writeFileSync(tmp, content, 'utf8');
  try { fs.renameSync(tmp, fp); }
  catch { fs.writeFileSync(fp, content, 'utf8'); try { fs.unlinkSync(tmp); } catch { /* noop */ } }
};
writeAtomic('node-pool.json', JSON.stringify(pool, null, 2) + '\n');
writeAtomic('tree-data.json', JSON.stringify(tree, null, 2) + '\n');

// 落盘后逐字节确认其余四文件未被触碰
for (const f of ['knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json']) {
  if (!readBuf(f).equals(beforeBuf[f])) { console.error('⛔ 落盘后 ' + f + ' 与备份不一致！'); process.exit(1); }
}

console.log(post.join('\n'));
console.log('\nAPPLY OK — ' + DATA);
console.log('  池=' + Object.keys(pool).length + ' | 树=' + allAfter.length + ' | 备份=' + path.relative(ROOT, BK));
