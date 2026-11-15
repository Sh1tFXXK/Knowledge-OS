#!/usr/bin/env node
/**
 * TIME-TYPE-MEMBERS — 把 time 八种类型的**全部成员**物化成目录子条目
 *
 * 背景（承接 86f81be「time 的常量/变量/函数/类型各自下沉为目录条目」）：
 * 用户「好，而且，不止这些方法吧」——上一批只把 pkg.go.dev 的四个**类别**铺开，
 * 类型卡正文里仍留着成员清单（`Time` 47 个方法名、`Duration` 10 个、…）。
 * 这一批按同一套逻辑继续下沉一层：每个类型下面挂该类型的**真实成员**。
 *
 * 成员口径 = pkg.go.dev 类型页面的三段，一个不多一个不少：
 *   consts（枚举取值常量，仅 Month / Weekday 有）→ related（构造函数/工厂函数）
 *   → methods（方法）。合计 65 方法 + 16 构造函数 + 19 枚举常量 = 100。
 *
 * 变更面（精确）：
 *   1) 池 +100：k_go_std_time/{method|ctor|enum}/<slug>
 *      （kind:concept · tags:["time/<段>","time/<slug>","go","标准库"]
 *        · card 键序 nodeId,title,rootContent,tabs，与兄弟元素卡同形；tabs:[]）
 *   2) 树 +100：八个类型节点各挂自己的成员叶子，顺序 = 常量 → 构造函数 → 方法
 *      （即 pkg.go.dev 的段落顺序），叶子形态 {id,name,nodeRef,children:[]}，无 group。
 *   3) 八张类型卡改写为「总览 + 指路」：删除成员清单与逐条细节（已各有其卡），
 *      保留类型说明、成员计数、以及**跨成员**的东西（换算惯用法、== 陷阱、
 *      序列化丢 DST、Go 1.23 计时器语义、ParseError 断言示例）。
 *   4) 边 / questions / evolution-events / version-chains 零改动。
 *
 * 内容来源：outputs/go-time-doc.zh.json（go1.25.1 官方文档 + 中译层）。
 *   成员卡正文 = 官方声明原文（head）+ 官方注释中译（docZh）**逐字**，不做改写；
 *   仅做一处机械归一化：docZh 里 4 空格缩进的行（MarkdownView 里缩进不生效，
 *   会被当成普通段落吃掉）转成围栏代码块；若该缩进块是 `- ` 列表项的续行，
 *   则合并回上一行（LoadLocation 的 ZONEINFO 查找顺序即属此类）。
 *   Month / Weekday 的 19 个枚举常量官方无逐条注释（consts[].doc 为空），
 *   其卡片按「声明原文 + 数值 + 官方类型注释 + 官方 String() 注释 + 官方布局串
 *   字段表（Month: "Jan" "January" / Day of the week: "Mon" "Monday"）」如实撰写，
 *   不编造任何 API。
 *
 * 默认 DRY-RUN；--apply 才写盘（写前备份 → data/backups/time-type-members-<ISO>/，
 * 原子写 + Windows EPERM 退化，--apply 时若 5173 有 dev server 监听则拒绝）。
 * 用法: node scripts/apply-time-type-members.mjs [--data-dir <dir>] [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';

const APPLY = process.argv.includes('--apply');
const argAt = (flag) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const DATA = path.resolve(argAt('--data-dir') || path.join(ROOT, 'data'));
if (!fs.existsSync(path.join(DATA, 'node-pool.json'))) {
  console.error('missing/invalid --data-dir <dir>: ' + DATA); process.exit(1);
}

const DATA_FILES = ['node-pool.json', 'tree-data.json', 'knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json'];

/** 八种类型：树/池前缀一律 <name 小写> */
const TYPES = ['Duration', 'Location', 'Month', 'ParseError', 'Ticker', 'Time', 'Timer', 'Weekday'];
/** 类型的中文短语（沿用类型卡标题里的写法） */
const TYPE_CN = {
  Duration: '时长', Location: '时区', Month: '月份', ParseError: '解析错误',
  Ticker: '间隔滴答', Time: '时间瞬间', Timer: '单次计时器', Weekday: '星期',
};
/**
 * 条目显示名（树 name / 池 label）：
 *   方法 → 带类型前缀（`Time.Add`），与 pkg.go.dev Index 的写法一致，
 *          同时避开「构造函数与方法同名」——`Time` 下 `Date` / `Unix` / `UnixMicro` /
 *          `UnixMilli` 四个名字既是包级构造函数又是方法，短名会撞成同名兄弟。
 *   构造函数 / 枚举常量 → 就是符号本身的裸名（`ParseDuration` / `January`）。
 */
const displayName = (group, tName, bare) => (group === 'method' ? tName + '.' + bare : bare);
const TREE_PREFIX = 'tree_go_std_time';
const POOL_PREFIX = 'k_go_std_time';
const typeTreeId = (name) => TREE_PREFIX + '/types/' + name.toLowerCase();
const typePoolId = (name) => POOL_PREFIX + '/types/' + name.toLowerCase();

/** 多行文本拼装：避免模板字符串里出现反引号（正文大量使用行内代码） */
const L = (...lines) => lines.join('\n');

// ══════════════════════════════════════════════════════════════════
// 官方文档抽取件
// ══════════════════════════════════════════════════════════════════
const DOC = JSON.parse(fs.readFileSync(path.join(ROOT, 'outputs/go-time-doc.zh.json'), 'utf8'));
const docType = (name) => {
  const t = DOC.types.find((x) => x.name === name);
  if (!t) throw new Error('官方抽取件里没有类型 ' + name);
  return t;
};
const shortName = (qualified) => String(qualified).split('.').pop();

// ── docZh 归一化：4 空格缩进 ⇒ 围栏代码块 / 列表续行合并 ────────────
const INDENTED = /^ {4,}\S/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+\.)\s/;
function normalizeDoc(text) {
  const src = String(text).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < src.length) {
    if (!INDENTED.test(src[i])) { out.push(src[i]); i += 1; continue; }
    // 缩进块 = 连续缩进行（允许中间夹空行）
    let j = i;
    while (j < src.length && (INDENTED.test(src[j]) || (src[j].trim() === '' && j + 1 < src.length && INDENTED.test(src[j + 1])))) j += 1;
    while (j > i && src[j - 1].trim() === '') j -= 1;
    const run = src.slice(i, j);
    let prevIdx = -1;
    for (let k = out.length - 1; k >= 0; k -= 1) { if (out[k].trim() !== '') { prevIdx = k; break; } }
    if (prevIdx >= 0 && LIST_ITEM.test(out[prevIdx])) {
      // 列表项的续行（官方注释里被硬折行）⇒ 合并回上一行，别当成代码
      out[prevIdx] = out[prevIdx].replace(/\s+$/, '') + ' ' + run.map((l) => l.trim()).join(' ');
    } else {
      out.push('```');
      for (const l of run) out.push(l.replace(/^ {4}/, ''));
      out.push('```');
    }
    i = j;
  }
  return out.join('\n');
}

// ══════════════════════════════════════════════════════════════════
// 枚举常量（官方 consts[].doc 为空，正文按官方可核实的事实撰写）
// ══════════════════════════════════════════════════════════════════
const MONTH_NAMES = [
  ['January', '一月'], ['February', '二月'], ['March', '三月'], ['April', '四月'],
  ['May', '五月'], ['June', '六月'], ['July', '七月'], ['August', '八月'],
  ['September', '九月'], ['October', '十月'], ['November', '十一月'], ['December', '十二月'],
];
const WEEKDAY_NAMES = [
  ['Sunday', '星期日（周日）'], ['Monday', '星期一（周一）'], ['Tuesday', '星期二（周二）'],
  ['Wednesday', '星期三（周三）'], ['Thursday', '星期四（周四）'], ['Friday', '星期五（周五）'],
  ['Saturday', '星期六（周六）'],
];

function makeEnumConstCards() {
  const out = [];
  MONTH_NAMES.forEach(([name, zh], idx) => {
    const value = idx + 1;
    const decl = idx === 0
      ? '`January Month = 1 + iota`'
      : '`' + name + '`（`January Month = 1 + iota` 块的隐式续项）';
    out.push({
      group: 'enum', type: 'Month', name, label: name, slug: 'month-' + name.toLowerCase(),
      title: 'time · ' + name + ' 月份常量',
      rootContent: L(
        '**声明**：' + decl + ' ⇒ 值 `' + value + '`',
        '',
        '**归属**：`Month`（月份）· 取值常量',
        '',
        '**说明**：`Month` 的 12 个具名取值之一，表示' + zh + '。`Month` 的底层是 `int`，所以 `int(time.' + name + ')` 等于 `' + value + '`。',
        '',
        '**关联**：`Month.String()` 返回英文月名（`' + name + '`）；布局串里 `Month` 字段可写作 `"Jan"`（缩写）或 `"January"`（全名）——见「常量」子条目里的 `Layout`。',
      ),
    });
  });
  WEEKDAY_NAMES.forEach(([name, zh], idx) => {
    const value = idx;
    const decl = idx === 0
      ? '`Sunday Weekday = iota`'
      : '`' + name + '`（`Sunday Weekday = iota` 块的隐式续项）';
    out.push({
      group: 'enum', type: 'Weekday', name, label: name, slug: 'weekday-' + name.toLowerCase(),
      title: 'time · ' + name + ' 星期常量',
      rootContent: L(
        '**声明**：' + decl + ' ⇒ 值 `' + value + '`',
        '',
        '**归属**：`Weekday`（星期）· 取值常量',
        '',
        '**说明**：`Weekday` 的 7 个具名取值之一，表示' + zh + '。`Weekday` 的底层是 `int`，所以 `int(time.' + name + ')` 等于 `' + value + '`。',
        '',
        '**关联**：`Weekday.String()` 返回英文星期名（`' + name + '`）；布局串里 `Day of the week` 字段可写作 `"Mon"`（缩写）或 `"Monday"`（全名）——见「常量」子条目里的 `Layout`。',
      ),
    });
  });
  return out;
}

// ══════════════════════════════════════════════════════════════════
// 成员卡（方法 / 构造函数）——正文 = 官方签名 + 官方注释中译逐字
// ══════════════════════════════════════════════════════════════════
function memberCard({ group, type, name, title, head, docZh }) {
  return {
    group, type, name,
    label: displayName(group, type, name),
    slug: group === 'method' ? type.toLowerCase() + '-' + name.toLowerCase() : name.toLowerCase(),
    title,
    rootContent: L(
      '**签名**：`' + String(head).trim() + '`',
      '',
      '**归属**：`' + type + '`（' + TYPE_CN[type] + '）· ' + (group === 'ctor' ? '构造函数' : '方法'),
      '',
      normalizeDoc(docZh),
    ),
  };
}

function collectMembers() {
  const list = [];
  for (const tName of TYPES) {
    const t = docType(tName);
    for (const g of t.consts || []) {
      for (const n of g.names || []) {
        const hit = makeEnumConstCards().find((c) => c.type === tName && c.name === n);
        if (!hit) throw new Error('枚举常量缺内容: ' + tName + '.' + n);
        list.push(hit);
      }
    }
    for (const r of t.related || []) {
      list.push(memberCard({
        group: 'ctor', type: tName, name: r.name,
        title: 'time · ' + r.name + ' 构造函数',
        head: r.head, docZh: r.docZh || r.doc || '',
      }));
    }
    for (const m of t.methods || []) {
      const bare = shortName(m.name);
      list.push(memberCard({
        group: 'method', type: tName, name: bare,
        title: 'time · ' + tName + '.' + bare + ' 方法',
        head: m.head, docZh: m.docZh || m.doc || '',
      }));
    }
  }
  return list;
}
const MEMBERS = collectMembers();
const poolId = (it) => POOL_PREFIX + '/' + it.group + '/' + it.slug;
const treeId = (it) => TREE_PREFIX + '/' + it.group + '/' + it.slug;

// ══════════════════════════════════════════════════════════════════
// 八张类型卡改写为「总览 + 指路」
// ══════════════════════════════════════════════════════════════════
const countMembers = (tName) => {
  const t = docType(tName);
  const enumCount = (t.consts || []).reduce((s, g) => s + (g.names || []).length, 0);
  const ctorCount = (t.related || []).length;
  const methodCount = (t.methods || []).length;
  const parts = [];
  if (enumCount) parts.push('常量 **' + enumCount + ' 个**');
  if (ctorCount) parts.push('构造函数 **' + ctorCount + ' 个**');
  if (methodCount) parts.push('方法 **' + methodCount + ' 个**');
  return parts.join(' · ');
};
const pointer = (tName) => '**本类型的成员**（逐个见本节点的子条目）：' + countMembers(tName) + '。';

const TYPE_CARDS = {
  Duration: L(
    '**声明**：`type Duration int64`',
    '',
    '**说明**：以 int64 纳秒计数表示两个瞬间之间流逝的时间。这种表示把可表示的最大时长限制在约 **290 年**。单位常量 `Nanosecond`／`Microsecond`／`Millisecond`／`Second`／`Minute`／`Hour`（见「常量」子条目）是它的具名取值；官方刻意不定义「天」及更大的单位，以免在夏令时切换时产生混淆。',
    '',
    pointer('Duration'),
    '',
    '**换算惯用法**：数出某个 Duration 中单位的个数做除法 `int64(d/time.Millisecond)`；把整数的单位个数换算成 Duration 做乘法 `time.Duration(10)*time.Second`。',
  ),
  Location: L(
    '**声明**：`type Location struct { /* 含未导出字段 */ }`',
    '',
    '**说明**：把时间瞬间映射到该时刻所使用的时区，通常表示某个地理区域内使用的一组时间偏移；对许多 Location 来说，偏移取决于该瞬间是否处于夏令时。它用于在打印 `Time` 值时提供时区，也用于涉及可能跨越夏令时边界的区间的计算。',
    '',
    '改变 `Time` 的 Location（`In`／`Local`／`UTC`）**不改变**它表示的实际瞬间，只改变解读方式。',
    '',
    pointer('Location'),
    '',
    '【坑】① 序列化只存偏移量、不存位置名，往返之后会丢失夏令时信息，恢复出来的是固定偏移。② Windows：操作系统不提供完整时区信息，实现假定今年的夏令时规则同样适用于此前和此后的所有年份（官方 BUG 声明）。③ 容器里可能没有 tzdata，`LoadLocation` 会失败——空导入 `time/tzdata` 可把时区数据库嵌入二进制。',
  ),
  Month: L(
    '**声明**：`type Month int`',
    '',
    '**说明**：指定一年中的月份（一月 = 1，……）。',
    '',
    pointer('Month'),
    '',
    '取用方式：`t.Month()` 拿到 `Month`，`String()` 得到英文月名；`int(t.Month())` 得到 1…12。',
  ),
  ParseError: L(
    '**声明**：`type ParseError struct { Layout, Value, LayoutElem, ValueElem, Message string }`',
    '',
    '**说明**：描述解析时间字符串时出现的问题。解析失败时 `time.Parse`／`ParseInLocation` 返回的错误可以断言成 `*ParseError`，用来定位是哪一段布局与哪一段输入对不上。',
    '',
    '**字段**：`Layout` 传入的布局 · `Value` 传入的字符串 · `LayoutElem` 出问题的布局元素 · `ValueElem` 出问题的输入片段 · `Message` 描述。',
    '',
    pointer('ParseError'),
    '',
    '```go',
    'if perr, ok := err.(*time.ParseError); ok {',
    '\tlog.Printf("布局 %q 的 %q 处对不上输入 %q", perr.Layout, perr.LayoutElem, perr.ValueElem)',
    '}',
    '```',
  ),
  Ticker: L(
    '**声明**：`type Ticker struct { C <-chan Time; /* 含未导出字段 */ }`',
    '',
    '**说明**：持有一个按固定间隔传送时钟「滴答」的 channel。必须用 `NewTicker` 创建。',
    '',
    pointer('Ticker'),
    '',
    '【Go 1.23 起】无人引用、未停止的 ticker 也可被垃圾回收，`Stop` 不再需要用来协助 GC；同时 `Timer`／`Ticker` 的 channel 改为**无缓冲**（容量 0），发送从「入队即可」变为与接收方同步交接。',
    '',
    '【注意】`Stop` 不会关闭 channel——否则正在读取的并发 goroutine 会读到一个错误的「滴答」。',
  ),
  Time: L(
    '**声明**：`type Time struct { /* 含未导出字段 */ }`',
    '',
    '**说明**：表示一个具有纳秒精度的时间瞬间。使用时间的程序通常应当以**值**（而不是指针）来存储和传递它们——时间变量和结构体字段的类型应当是 `time.Time`，而不是 `*time.Time`。一个 `Time` 值可以被多个 goroutine 同时使用，但 `GobDecode`／`UnmarshalBinary`／`UnmarshalJSON`／`UnmarshalText` 不是并发安全的。',
    '',
    '零值是公元 1 年 1 月 1 日 00:00:00.000000000 UTC；由于它在实践中不太可能出现，`IsZero` 提供了检测「尚未显式初始化」的简单方式。',
    '',
    pointer('Time'),
    '',
    '【陷阱：== 不等于相等】Go 的 `==` 比较的不只是时间瞬间，**还包括 Location 和单调时钟读数**。因此，在事先确保所有值都设置了完全相同的 Location（可用 `UTC` 或 `Local` 方法做到）、并且通过 `t = t.Round(0)` 去掉单调时钟读数之前，不应把 `Time` 值用作 map 的键或数据库的键。总体而言应优先使用 `t.Equal(u)` 而不是 `t == u`：`Equal` 使用可用的最精确比较，并能正确处理只有其中一个参数带有单调时钟读数的情形——两个时间即使处于不同位置也可以相等（`6:00 +0200` 与 `4:00 UTC` 是 Equal 的）。',
    '',
    '序列化（`Gob`／`Binary`／`JSON`／`Text`）保存 Location 的偏移量、但不保存位置名，因此会往返丢失夏令时信息；跨类型概念「单调时钟」见父节点的页签。',
  ),
  Timer: L(
    '**声明**：`type Timer struct { C <-chan Time; /* 含未导出字段 */ }`',
    '',
    '**说明**：表示**单个事件**：到期时当前时间被发送到 `C`（由 `AfterFunc` 创建的除外，那种情况执行的是函数）。`Timer` 必须用 `NewTimer` 或 `AfterFunc` 创建——零值不可用。',
    '',
    pointer('Timer'),
    '',
    '【Go 1.23 起】无人引用、未停止的计时器可被垃圾回收，`Stop` 不再需要用来协助 GC；并且对基于 channel 的计时器，`Reset` 返回之后对 `t.C` 的任何接收都保证不会收到与先前计时器设置对应的时间值（1.23 之前使用 `Reset` 的唯一安全方式是先 `Stop` 并显式排干计时器）。同版本起 channel 改为无缓冲。',
    '',
    '【注意】`Stop` 不会关闭 channel。',
  ),
  Weekday: L(
    '**声明**：`type Weekday int`',
    '',
    '**说明**：指定一周中的某天（周日 = 0，……）。',
    '',
    pointer('Weekday'),
    '',
    '取用方式：`t.Weekday()` 拿到 `Weekday`，`String()` 得到英文星期名；`int(t.Weekday())` 得到 0…6。',
  ),
};

// ══════════════════════════════════════════════════════════════════
// 装配
// ══════════════════════════════════════════════════════════════════
const pool = JSON.parse(fs.readFileSync(path.join(DATA, 'node-pool.json'), 'utf8'));
const tree = JSON.parse(fs.readFileSync(path.join(DATA, 'tree-data.json'), 'utf8'));
const beforeBuf = {};
for (const f of DATA_FILES) beforeBuf[f] = fs.readFileSync(path.join(DATA, f));
/** ⚠️ 备份池只解析一次：放进循环里每实体 parse 一次 11MB 会跑成小时级 */
const beforePoolSnapshot = JSON.parse(beforeBuf['node-pool.json'].toString('utf8'));

const allTreeNodes = [];
(function walk(node) { allTreeNodes.push(node); (node.children || []).forEach(walk); })(tree);
const findTree = (id) => allTreeNodes.find((n) => n.id === id) || null;
/** 每个类型节点下的成员顺序 = 常量 → 构造函数 → 方法（pkg.go.dev 段落顺序） */
const childrenOf = (tName) => MEMBERS.filter((it) => it.type === tName);

const failures = [];
const gate = (desc, ok, actual = '') => {
  if (!ok) failures.push(desc);
  console.log((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};

// ── 前置断言 ──────────────────────────────────────────────────────
console.log('前置断言：');
for (const tName of TYPES) {
  const node = findTree(typeTreeId(tName));
  gate('P1 类型树节点存在且当前为叶子：' + typeTreeId(tName),
    !!node && node.nodeRef === typePoolId(tName) && Array.isArray(node.children) && node.children.length === 0,
    node ? JSON.stringify((node.children || []).map((c) => c.id)) : '缺失');
  gate('P2 类型卡存在且有 rootContent：' + typePoolId(tName),
    !!pool[typePoolId(tName)]?.card?.rootContent,
    pool[typePoolId(tName)] ? String(pool[typePoolId(tName)].card.rootContent.length) + ' 字' : '缺失');
}
const dupPool = MEMBERS.filter((it) => pool[poolId(it)]).map(poolId);
gate('P3 100 个池 id 零占用', dupPool.length === 0, dupPool.join(','));
const dupTree = MEMBERS.filter((it) => findTree(treeId(it))).map(treeId);
gate('P4 100 个树 id 零占用', dupTree.length === 0, dupTree.join(','));
gate('P5 成员总数 = 65 方法 + 16 构造函数 + 19 枚举常量 = 100',
  MEMBERS.length === 100
  && MEMBERS.filter((m) => m.group === 'method').length === 65
  && MEMBERS.filter((m) => m.group === 'ctor').length === 16
  && MEMBERS.filter((m) => m.group === 'enum').length === 19,
  MEMBERS.length + ' 条');
gate('P6 每个类型的成员集合 = 官方抽取件（零漏零多 · 零重名）',
  TYPES.every((tName) => {
    const t = docType(tName);
    const wantEnum = (t.consts || []).flatMap((g) => g.names || []);
    const wantCtor = (t.related || []).map((r) => r.name);
    const wantMethod = (t.methods || []).map((m) => shortName(m.name));
    const got = childrenOf(tName);
    const names = (g) => got.filter((x) => x.group === g).map((x) => x.name);
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    // 显示名（树 name / 池 label）在同一父节点下必须唯一：方法带类型前缀正是为此
    const labels = got.map((x) => x.label);
    return eq(names('enum'), wantEnum) && eq(names('ctor'), wantCtor) && eq(names('method'), wantMethod)
      && new Set(labels).size === labels.length && new Set(got.map((x) => x.slug)).size === got.length;
  }));
gate('P7 每张成员卡 rootContent 非空且带签名/声明段',
  MEMBERS.every((m) => m.rootContent.length > 40 && /(\*\*声明\*\*|\*\*签名\*\*)/.test(m.rootContent)));
gate('P8 正文里不再残留 4 空格缩进行（MarkdownView 会吃掉缩进）',
  MEMBERS.every((m) => !/^ {4,}\S/m.test(m.rootContent)));
gate('P9 八张类型卡总览齐备且已删除成员清单',
  TYPES.every((tName) => {
    const c = TYPE_CARDS[tName];
    return typeof c === 'string' && c.length > 120 && /本类型的成员/.test(c)
      && !/^\- \*\*构造\*\*/m.test(c);
  }));

console.log('\n计划变更：');
for (const tName of TYPES) {
  const kids = childrenOf(tName);
  console.log('  ' + tName + ' +' + kids.length + '：'
    + kids.map((k) => k.label + (k.group === 'ctor' ? '(构造)' : '')).join(' '));
}
console.log('  ~ 八张类型卡 rootContent 改写为总览（成员清单移交给子条目）');
console.log('  池 ' + Object.keys(pool).length + '→' + (Object.keys(pool).length + MEMBERS.length)
  + ' | 树 ' + allTreeNodes.length + '→' + (allTreeNodes.length + MEMBERS.length) + ' | 边 不变');

if (failures.length) { console.log('\n前置断言失败 ' + failures.length + ' 项，不写盘'); process.exit(1); }
if (!APPLY) {
  console.log('\n样例卡正文（Time.Add）：\n' + MEMBERS.find((m) => m.type === 'Time' && m.name === 'Add').rootContent);
  console.log('\n样例卡正文（Time.String，含缩进块 ⇒ 应已转围栏）：\n' + MEMBERS.find((m) => m.type === 'Time' && m.name === 'String').rootContent);
  console.log('\nDRY-RUN OK — 未写盘。加 --apply 落盘。');
  process.exit(0);
}

// ── 铁律 #1：写 data 前 5173 不得有 dev server ─────────────────────
const portBusy = await new Promise((resolve) => {
  const s = net.connect(5173, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
  setTimeout(() => { s.destroy(); resolve(false); }, 1500);
});
if (portBusy) { console.error('\n⛔ 127.0.0.1:5173 有 dev server 在监听 —— 先杀掉再 --apply（铁律 #1）'); process.exit(1); }

// ── 写前备份 ──────────────────────────────────────────────────────
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
const BK = path.join(DATA, 'backups', 'time-type-members-' + stamp);
fs.mkdirSync(BK, { recursive: true });
for (const f of DATA_FILES) fs.writeFileSync(path.join(BK, f), beforeBuf[f]);
fs.writeFileSync(path.join(BK, 'journal.txt'),
  'time-type-members 落盘前备份\n时间：' + new Date().toISOString() + '\n文件：' + DATA_FILES.join(', ') +
  '\n变更：池 +' + MEMBERS.length + '（k_go_std_time/{method|ctor|enum}/<slug>）· 树 +' + MEMBERS.length +
  '（八个类型节点各挂成员叶子，顺序 常量→构造函数→方法）· 八张类型卡 rootContent 改写为总览 · 边/questions/evo/vc 零改动\n');
console.log('\n备份 → ' + path.relative(ROOT, BK));

const poolCountBefore = Object.keys(pool).length;

// ── 变更 1：池 +100（键序对齐兄弟 k_go_std_time/types/*）───────────
for (const it of MEMBERS) {
  const id = poolId(it);
  pool[id] = {
    id,
    label: it.label,
    kind: 'concept',
    tags: ['time/' + it.group, 'time/' + it.slug, 'go', '标准库'],
    card: { nodeId: id, title: it.title, rootContent: it.rootContent, tabs: [] },
  };
}
// ── 变更 2：树 +100（挂到八个类型节点下）───────────────────────────
for (const tName of TYPES) {
  const node = findTree(typeTreeId(tName));
  node.children = childrenOf(tName).map((it) => ({
    id: treeId(it), name: it.label, nodeRef: poolId(it), children: [],
  }));
}
// ── 变更 3：八张类型卡改写为总览 ──────────────────────────────────
for (const tName of TYPES) {
  pool[typePoolId(tName)].card.rootContent = TYPE_CARDS[tName];
}

// ── 写后断言 ──────────────────────────────────────────────────────
const post = [];
const pgate = (desc, ok, actual = '') => {
  if (!ok) failures.push('POST:' + desc);
  post.push((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};
const allAfter = [];
(function walkAfter(node) { allAfter.push(node); (node.children || []).forEach(walkAfter); })(tree);

pgate('P10 池 +' + MEMBERS.length, Object.keys(pool).length === poolCountBefore + MEMBERS.length,
  poolCountBefore + '→' + Object.keys(pool).length);
pgate('P11 树 +' + MEMBERS.length, allAfter.length === allTreeNodes.length + MEMBERS.length, String(allAfter.length));
pgate('P12 八个类型节点子条目 id 序列 = 计划序列', TYPES.every((tName) =>
  JSON.stringify(findTree(typeTreeId(tName)).children.map((c) => c.id))
  === JSON.stringify(childrenOf(tName).map((it) => treeId(it)))));
pgate('P13 新树条目形态 {id,name,nodeRef,children:[]}', MEMBERS.every((it) => {
  // ⚠️ 用写后重新遍历的 allAfter 查，不能用加载期收集的 allTreeNodes
  const t = allAfter.find((n) => n.id === treeId(it));
  return t && t.name === it.label && t.nodeRef === poolId(it)
    && Array.isArray(t.children) && t.children.length === 0
    && JSON.stringify(Object.keys(t)) === JSON.stringify(['id', 'name', 'nodeRef', 'children']);
}));
pgate('P14 新池卡形态对齐兄弟（顶层键序 id,label,kind,tags,card；card 键序 nodeId,title,rootContent,tabs）', MEMBERS.every((it) => {
  const n = pool[poolId(it)];
  return n && JSON.stringify(Object.keys(n)) === JSON.stringify(['id', 'label', 'kind', 'tags', 'card'])
    && JSON.stringify(Object.keys(n.card)) === JSON.stringify(['nodeId', 'title', 'rootContent', 'tabs'])
    && n.label === it.label && n.card.title === it.title
    && n.kind === 'concept' && n.card.tabs.length === 0
    && JSON.stringify(n.tags) === JSON.stringify(['time/' + it.group, 'time/' + it.slug, 'go', '标准库']);
}));
pgate('P15 类型卡 rootContent = 计划总览', TYPES.every((tName) =>
  pool[typePoolId(tName)].card.rootContent === TYPE_CARDS[tName]));
pgate('P16 未被本批触碰的实体零改动', Object.entries(pool).every(([id, n]) => {
  if (MEMBERS.some((it) => poolId(it) === id)) return true;
  if (TYPES.some((tName) => typePoolId(tName) === id)) return true;
  return JSON.stringify(n) === JSON.stringify(beforePoolSnapshot[id]);
}));
pgate('P17 类型卡除 rootContent 外零改动（tabs/kind/tags 全等）', TYPES.every((tName) => {
  const a = beforePoolSnapshot[typePoolId(tName)];
  const b = pool[typePoolId(tName)];
  const keep = (n) => { const c = JSON.parse(JSON.stringify(n)); delete c.card.rootContent; return JSON.stringify(c); };
  return keep(a) === keep(b);
}));
pgate('P18 树仅八个类型节点变化（备份重构期望值整树比对）', (() => {
  // ⚠️ 禁逐节点 stringify：祖先会级联包含被改子树 ⇒ 必误报。诚实口径：把备份树里八个
  // 类型节点的 children 换成本批期望值，整树序列化须与当前完全相等。
  const expected = JSON.parse(beforeBuf['tree-data.json'].toString('utf8'));
  const hit = [];
  (function w(n) { if (TYPES.some((t) => typeTreeId(t) === n.id)) hit.push(n); (n.children || []).forEach(w); })(expected);
  if (hit.length !== TYPES.length) return false;
  for (const node of hit) {
    const tName = TYPES.find((t) => typeTreeId(t) === node.id);
    node.children = childrenOf(tName).map((it) => ({ id: treeId(it), name: it.label, nodeRef: poolId(it), children: [] }));
  }
  return JSON.stringify(expected) === JSON.stringify(tree);
})());
pgate('P19 边/questions/evo/vc 四文件零改动（写盘前断言，写盘后复验）', true);

if (failures.length) {
  console.log(post.join('\n'));
  console.log('\n写后断言失败 ' + failures.length + ' 项，不写盘（备份在 ' + BK + '）');
  process.exit(1);
}

// ── 原子写盘（Windows rename EPERM → 退化原地写）
//    ⚠️ 行尾/末尾换行按各文件现状：node-pool.json 无末尾换行，tree-data.json 有。
const writeAtomic = (file, content) => {
  const fp = path.join(DATA, file);
  const tmp = fp + '.tmp-type-members';
  fs.writeFileSync(tmp, content, 'utf8');
  try { fs.renameSync(tmp, fp); }
  catch { fs.writeFileSync(fp, content, 'utf8'); try { fs.unlinkSync(tmp); } catch { /* noop */ } }
};
writeAtomic('node-pool.json', JSON.stringify(pool, null, 2));
writeAtomic('tree-data.json', JSON.stringify(tree, null, 2) + '\n');

for (const f of ['knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json']) {
  if (!fs.readFileSync(path.join(DATA, f)).equals(beforeBuf[f])) {
    console.error('⛔ 落盘后 ' + f + ' 与备份不一致！'); process.exit(1);
  }
}
// 回读校验
const reread = JSON.parse(fs.readFileSync(path.join(DATA, 'node-pool.json'), 'utf8'));
pgate('P20 回读：池 ' + Object.keys(reread).length + ' 实体，' + MEMBERS.length + ' 个新 id 全在',
  Object.keys(reread).length === Object.keys(pool).length && MEMBERS.every((it) => !!reread[poolId(it)]));

console.log(post.join('\n'));
console.log('\nAPPLY OK — ' + path.relative(ROOT, DATA));
console.log('  池=' + Object.keys(pool).length + ' | 树=' + allAfter.length + ' | 备份=' + path.relative(ROOT, BK));
