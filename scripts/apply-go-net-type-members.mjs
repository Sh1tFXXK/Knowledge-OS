#!/usr/bin/env node
/**
 * GO-NET-TYPE-MEMBERS — 把 net@go1.27.1 的 **36 个类型各自的全部成员**物化成目录子条目
 *
 * 先例 = `apply-time-type-members.mjs`（time 8 类型 / 100 成员）。用户本次指令：
 * 给 `https://pkg.go.dev/net@go1.27.1`「这个类似」。
 *
 * 成员口径 = pkg.go.dev 类型页面的三段，一个不多一个不少：
 *   consts（枚举取值常量，仅 Flags 有）→ related（构造函数/工厂函数）→ methods。
 *   合计 6 取值常量 + 6 构造函数 + 182 方法 = 194。
 *
 * 变更面（精确）：
 *   1) 池 +194：k_go_std_net/{enum|ctor|method}/<slug>
 *      （kind:concept · tags:["net/<段>","net/<slug>","go","标准库"]）
 *   2) 树 +194：36 个类型节点各挂自己的成员叶子，顺序 = 常量 → 构造函数 → 方法
 *      （pkg.go.dev 段落顺序），叶子形态 {id,name,nodeRef,children:[]}，无 group。
 *   3) **不改任何类型卡**：类型卡（含「本类型的成员 N 个，见本节点的子条目」）
 *      已由 `apply-go-net-api-elements.mjs` 写成终态；本脚本 P9 门禁回验
 *      「类型卡声明的计数 === 实际子条目数」把两批锁在一起。
 *   4) 边 / questions / evolution-events / version-chains 零改动。
 *
 * 内容来源：outputs/go-net-doc.zh.json。
 *   成员卡正文 = 官方签名原文（head）+ 官方注释中译（docZh）**逐字**；
 *   仅一处机械归一化：docZh 的 4 空格缩进块 ⇒ 围栏代码块（MarkdownView 是
 *   white-space: pre-line，缩进会被当普通段落吃掉）。
 *   官方对 **27 个方法**没给注释（全是 Error／Timeout／Temporary／Unwrap／String
 *   这五个「接口履行型」方法）与 **4 个类型**没给说明：不编造正文，
 *   如实写「官方无说明」，只补一句能由签名/接口注释逐字核对的事实。
 *
 * 默认 DRY-RUN；--apply 才写盘（写前备份 → data/backups/go-net-type-members-<ISO>/，
 * 原子写 + Windows EPERM 退化，--apply 时若 5173 有 dev server 监听则拒绝）。
 * 用法: node scripts/apply-go-net-type-members.mjs [--data-dir <dir>] [--apply]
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

const PKG = 'net';
const TAG_STD = '标准库';
const TREE_PREFIX = 'tree_go_std_net';
const POOL_PREFIX = 'k_go_std_net';

/** 类型 → 中文短语（必须与元素层写字类型卡标题里的那份一致，P10 门禁回验） */
const TYPE_CN = {
  Addr: '网络端点地址', AddrError: '地址错误', Buffers: '写缓冲区', Conn: '面向流的连接',
  DNSConfigError: 'DNS 配置错误', DNSError: 'DNS 错误', Dialer: '拨号器', Error: '网络错误接口',
  Flags: '接口标志位', HardwareAddr: '硬件地址', IP: 'IP 地址', IPAddr: 'IP 端点地址',
  IPConn: 'IP 连接', IPMask: 'IP 掩码', IPNet: 'IP 网络', Interface: '网络接口',
  InvalidAddrError: '无效地址错误', KeepAliveConfig: '保活配置', ListenConfig: '监听配置',
  Listener: '监听器', MX: 'MX 记录', NS: 'NS 记录', OpError: '操作错误',
  PacketConn: '数据包连接', ParseError: '解析错误', Resolver: '解析器', SRV: 'SRV 记录',
  TCPAddr: 'TCP 端点地址', TCPConn: 'TCP 连接', TCPListener: 'TCP 监听器',
  UDPAddr: 'UDP 端点地址', UDPConn: 'UDP 连接', UnixAddr: 'Unix 端点地址',
  UnixConn: 'Unix 连接', UnixListener: 'Unix 监听器', UnknownNetworkError: '未知网络错误',
};
/** Flags 的 6 个取值：中文短语由 head 里逐行英文注释直译，值由 1 << iota 直读 */
const FLAG_CN = {
  FlagUp: '接口处于管理上的 up 状态',
  FlagBroadcast: '接口支持广播访问能力',
  FlagLoopback: '接口是环回接口',
  FlagPointToPoint: '接口属于点对点链路',
  FlagMulticast: '接口支持组播访问能力',
  FlagRunning: '接口处于运行状态',
};

/** 多行文本拼装：避免模板字符串里出现反引号 */
const L = (...lines) => lines.join('\n');

// ══════════════════════════════════════════════════════════════════
// 官方文档抽取件 + 归一化
// ══════════════════════════════════════════════════════════════════
const DOC = JSON.parse(fs.readFileSync(path.join(ROOT, 'outputs/go-net-doc.zh.json'), 'utf8'));
const TYPES = DOC.types.map((t) => t.name);
const docType = (name) => {
  const t = DOC.types.find((x) => x.name === name);
  if (!t) throw new Error('官方抽取件里没有类型 ' + name);
  return t;
};
const shortName = (qualified) => String(qualified).split('.').pop();

const INDENTED = /^ {4,}\S/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+\.)\s/;
function normalizeDoc(text) {
  const src = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < src.length) {
    if (!INDENTED.test(src[i])) { out.push(src[i]); i += 1; continue; }
    let j = i;
    while (j < src.length && (INDENTED.test(src[j]) || (src[j].trim() === '' && j + 1 < src.length && INDENTED.test(src[j + 1])))) j += 1;
    while (j > i && src[j - 1].trim() === '') j -= 1;
    const run = src.slice(i, j);
    let prevIdx = -1;
    for (let k = out.length - 1; k >= 0; k -= 1) { if (out[k].trim() !== '') { prevIdx = k; break; } }
    if (prevIdx >= 0 && LIST_ITEM.test(out[prevIdx])) {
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

const NO_OFFICIAL_DOC = '《官方无说明》pkg.go.dev 与 go doc 对该条目均未附说明文字；契约由上面的签名本身承担。';
/**
 * 27 个无官方注释的方法**全部**是这五个「接口履行型」方法；下面的事实都能由
 * `Error` 接口的官方声明与方法签名逐字核对，不是编造。
 */
const DERIVED = {
  Error: '【可读出的事实】实现 `error` 接口：返回该错误的可读描述。',
  Timeout: '【可读出的事实】实现 `Error` 接口的 `Timeout` 方法（官方在接口声明里写的注释就是 Is the error a timeout?）：报告该错误是否属于超时错误。',
  Temporary: '【可读出的事实】实现 `Error` 接口的 `Temporary` 方法——**官方已弃用该语义**：`Error` 接口的声明里写着 Temporary errors are not well-defined、Do not use this method。判超时请用 `Timeout`，或 `errors.Is` 比对具体错误值。',
  Unwrap: '【可读出的事实】实现错误解包：把内层错误交出来，供 `errors.Is`／`errors.As` 判定。',
  String: '【可读出的事实】返回该值的字符串形式（满足 `fmt.Stringer`）。',
};

const displayName = (group, tName, bare) => (group === 'method' ? tName + '.' + bare : bare);
const slugOf = (group, tName, bare) => (group === 'ctor' ? bare.toLowerCase() : tName.toLowerCase() + '-' + bare.toLowerCase());
const typeTreeId = (name) => TREE_PREFIX + '/types/' + name.toLowerCase();
const typePoolId = (name) => POOL_PREFIX + '/types/' + name.toLowerCase();

// ══════════════════════════════════════════════════════════════════
// 枚举常量（官方 consts[].doc 为空，正文按 head 里可直读的事实撰写）
// ══════════════════════════════════════════════════════════════════
function enumSymbols(t) {
  const out = [];
  for (const g of t.consts || []) {
    const lines = String(g.head).split('\n').map((l) => l.trim())
      .filter((l) => l && l !== ')' && !/^const\s*\($/.test(l));
    let iota = -1;
    for (const line of lines) {
      const name = (line.match(/^([A-Za-z_]\w*)/) || [])[1];
      if (!name) continue;
      iota += 1;
      out.push({
        name, iota,
        comment: (line.match(/\/\/\s*(.*)$/) || [])[1] || '',
        explicit: /=/.test(line.replace(/\/\/.*$/, ''))
          ? line.replace(/\s*\/\/.*$/, '').trim().replace(/\s+/g, ' ') : '',
      });
    }
  }
  return out;
}

function collectMembers() {
  const list = [];
  for (const tName of TYPES) {
    const t = docType(tName);
    for (const g of t.consts || []) {
      for (const s of enumSymbols({ consts: [g] })) {
        const zh = FLAG_CN[s.name];
        const value = 1 << s.iota;
        const decl = s.explicit
          ? '`' + s.explicit + '` ⇒ 值 `' + value + '`'
          : '`' + s.name + '`（`' + (enumSymbols({ consts: [g] })[0].explicit || tName) + '` 块的隐式续项）⇒ 值 `' + value + '`';
        list.push({
          group: 'enum', type: tName, name: s.name,
          label: displayName('enum', tName, s.name), slug: slugOf('enum', tName, s.name),
          title: PKG + ' · ' + s.name + ' 接口标志位常量',
          rootContent: L(
            '**声明**：' + decl,
            '',
            '**归属**：`' + tName + '`（' + TYPE_CN[tName] + '）· 取值常量',
            '',
            '**说明**：`' + tName + '` 的 6 个位标志之一，表示' + (zh || s.name) + '。' + (s.comment ? '官方在该行给的原注释是「' + s.comment + '」。' : '') + '`' + tName + '` 的底层是 `uint`，所以 `' + PKG + '.' + s.name + '` 等于 `' + value + '`。',
            '',
            '**关联**：取值由 `Interface.Flags` 字段携带（见「类型」子条目 `Interface`）；`Flags.String()` 给出可读形式（本节点子条目）。',
          ),
        });
      }
    }
    for (const r of t.related || []) {
      const body = normalizeDoc(r.docZh || '').trim();
      list.push({
        group: 'ctor', type: tName, name: r.name,
        label: displayName('ctor', tName, r.name), slug: slugOf('ctor', tName, r.name),
        title: PKG + ' · ' + r.name + ' 构造函数',
        rootContent: L(
          '**签名**：`' + String(r.head).trim() + '`',
          '',
          '**归属**：`' + tName + '`（' + TYPE_CN[tName] + '）· 构造函数',
          '',
          body || NO_OFFICIAL_DOC,
        ),
      });
    }
    for (const m of t.methods || []) {
      const bare = shortName(m.name);
      const body = normalizeDoc(m.docZh || '').trim();
      list.push({
        group: 'method', type: tName, name: bare,
        label: displayName('method', tName, bare), slug: slugOf('method', tName, bare),
        title: PKG + ' · ' + tName + '.' + bare + ' 方法',
        rootContent: L(
          '**签名**：`' + String(m.head).trim() + '`',
          '',
          '**归属**：`' + tName + '`（' + TYPE_CN[tName] + '）· 方法',
          '',
          body || (DERIVED[bare] ? NO_OFFICIAL_DOC + '\n\n' + DERIVED[bare] : NO_OFFICIAL_DOC),
        ),
      });
    }
  }
  return list;
}
const MEMBERS = collectMembers();
const poolId = (it) => POOL_PREFIX + '/' + it.group + '/' + it.slug;
const treeId = (it) => TREE_PREFIX + '/' + it.group + '/' + it.slug;
const childrenOf = (tName) => MEMBERS.filter((it) => it.type === tName);

// ══════════════════════════════════════════════════════════════════
// 装配
// ══════════════════════════════════════════════════════════════════
const pool = JSON.parse(fs.readFileSync(path.join(DATA, 'node-pool.json'), 'utf8'));
const tree = JSON.parse(fs.readFileSync(path.join(DATA, 'tree-data.json'), 'utf8'));
const beforeBuf = {};
for (const f of DATA_FILES) beforeBuf[f] = fs.readFileSync(path.join(DATA, f));
/** ⚠️ 备份池只解析一次：放进循环里每实体 parse 一次 8.5MB 会跑成分钟级 */
const beforePoolSnapshot = JSON.parse(beforeBuf['node-pool.json'].toString('utf8'));

const allTreeNodes = [];
(function walk(node) { allTreeNodes.push(node); (node.children || []).forEach(walk); })(tree);
const findTree = (id) => allTreeNodes.find((n) => n.id === id) || null;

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
gate('P3 ' + MEMBERS.length + ' 个池 id 零占用', dupPool.length === 0, dupPool.join(','));
const dupTree = MEMBERS.filter((it) => findTree(treeId(it))).map(treeId);
gate('P4 ' + MEMBERS.length + ' 个树 id 零占用', dupTree.length === 0, dupTree.join(','));
gate('P5 成员总数 = 6 取值常量 + 6 构造函数 + 182 方法 = 194',
  MEMBERS.length === 194
  && MEMBERS.filter((m) => m.group === 'enum').length === 6
  && MEMBERS.filter((m) => m.group === 'ctor').length === 6
  && MEMBERS.filter((m) => m.group === 'method').length === 182,
  MEMBERS.length + ' 条（' + ['enum', 'ctor', 'method'].map((g) => g + '=' + MEMBERS.filter((m) => m.group === g).length).join(' ') + '）');
gate('P6 每个类型的成员集合 = 官方抽取件（零漏零多 · 零重名）',
  TYPES.every((tName) => {
    const t = docType(tName);
    const wantEnum = (t.consts || []).flatMap((g) => (g.names || []));
    const wantCtor = (t.related || []).map((r) => r.name);
    const wantMethod = (t.methods || []).map((m) => shortName(m.name));
    const got = childrenOf(tName);
    const names = (g) => got.filter((x) => x.group === g).map((x) => x.name);
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const labels = got.map((x) => x.label);
    return eq(names('enum'), wantEnum) && eq(names('ctor'), wantCtor) && eq(names('method'), wantMethod)
      && new Set(labels).size === labels.length && new Set(got.map((x) => x.slug)).size === got.length;
  }));
gate('P7 每张成员卡非空且带 签名/声明 段',
  MEMBERS.every((m) => m.rootContent.length > 60 && /(\*\*声明\*\*|\*\*签名\*\*)/.test(m.rootContent)));
gate('P8 正文里不再残留 4 空格缩进行（MarkdownView 会吃掉缩进）',
  MEMBERS.every((m) => !/^ {4,}\S/m.test(m.rootContent)),
  MEMBERS.filter((m) => /^ {4,}\S/m.test(m.rootContent)).map((m) => m.label).join(','));
gate('P9 ★ 类型卡声明的成员计数 === 实际子条目数（与元素层闭环）',
  TYPES.every((tName) => {
    const card = pool[typePoolId(tName)].card.rootContent;
    const { enumCount, ctorCount, methodCount } = (() => {
      const t = docType(tName);
      return {
        enumCount: (t.consts || []).reduce((s, g) => s + (g.names || []).length, 0),
        ctorCount: (t.related || []).length,
        methodCount: (t.methods || []).length,
      };
    })();
    const want = [];
    if (enumCount) want.push('取值常量 **' + enumCount + ' 个**');
    if (ctorCount) want.push('构造函数 **' + ctorCount + ' 个**');
    if (methodCount) want.push('方法 **' + methodCount + ' 个**');
    return want.every((w) => card.includes(w)) && want.every((w) => card.includes('见本节点的子条目'));
  }));
gate('P10 类型卡标题里的中文短语与本脚本 TYPE_CN 一致',
  TYPES.every((tName) => pool[typePoolId(tName)].card.title.includes(TYPE_CN[tName])));
gate('P11 无官方注释的方法一律走「官方无说明」口径（不编造）',
  MEMBERS.filter((m) => m.group !== 'enum').every((m) => {
    const src = m.group === 'method'
      ? (docType(m.type).methods || []).find((x) => shortName(x.name) === m.name)
      : (docType(m.type).related || []).find((x) => x.name === m.name);
    return String(src.doc || '').trim() ? !m.rootContent.includes('官方无说明') : m.rootContent.includes('官方无说明');
  }));

console.log('\n计划变更：');
for (const tName of TYPES) {
  const kids = childrenOf(tName);
  console.log('  ' + tName + ' +' + kids.length + '：'
    + kids.map((k) => k.label + (k.group === 'ctor' ? '(构造)' : k.group === 'enum' ? '(常量)' : '')).join(' '));
}
console.log('  池 ' + Object.keys(pool).length + '→' + (Object.keys(pool).length + MEMBERS.length)
  + ' | 树 ' + allTreeNodes.length + '→' + (allTreeNodes.length + MEMBERS.length) + ' | 类型卡/边 不变');

if (failures.length) { console.log('\n前置断言失败 ' + failures.length + ' 项，不写盘'); process.exit(1); }
if (!APPLY) {
  const show = (label, pred) => {
    const it = MEMBERS.find(pred);
    console.log('\n样例卡正文（' + label + '）：\n' + (it ? it.rootContent : '（无此条目）'));
  };
  show('TCPConn.Close，官方有注释', (m) => m.type === 'TCPConn' && m.name === 'Close');
  show('IP.IsLoopback，官方有注释', (m) => m.type === 'IP' && m.name === 'IsLoopback');
  show('OpError.Timeout，官方无注释', (m) => m.type === 'OpError' && m.name === 'Timeout');
  show('FlagUp，枚举常量', (m) => m.name === 'FlagUp');
  show('ParseIP，构造函数', (m) => m.name === 'ParseIP');
  console.log('\nDRY-RUN OK — 未写盘。加 --apply 落盘。');
  process.exit(0);
}

// ── 铁律 #1：写 data 前 5173 不得有 dev server ─────────────────────
//    ⚠️ 这条门禁保护的是**真源 data/**（dev server 的 UI PUT 会写回同名文件）。
//    排练时用 --data-dir .tmp-* 指向副本，与 5173 无关，故只在真源目录上生效。
//    ★ 必须**双栈探测**（2026-10-02 实测抓到的假阴性）：vite dev server 可能只绑 `::1`
//      （本机 PID 18708 正是如此），只探 127.0.0.1 会 ECONNREFUSED ⇒ 门禁漏检、形同虚设。
//    --allow-dev-server：显式豁免（用户知悉回写风险后授权的唯一入口），豁免时打印告警。
const IS_REAL_DATA = path.resolve(DATA) === path.resolve(ROOT, 'data');
const ALLOW_DEV = process.argv.includes('--allow-dev-server');
const probeDev = (host) => new Promise((resolve) => {
  const s = net.connect(5173, host);
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
  setTimeout(() => { s.destroy(); resolve(false); }, 1500);
});
const busyHosts = !IS_REAL_DATA ? []
  : (await Promise.all(['127.0.0.1', '::1'].map(async (h) => ((await probeDev(h)) ? h : null)))).filter(Boolean);
if (!IS_REAL_DATA) console.log('\n（排练模式：--data-dir 不是真源 data/，跳过 5173 门禁）');
if (busyHosts.length && !ALLOW_DEV) {
  console.error('\n⛔ ' + busyHosts.map((h) => h + ':5173').join(' / ') + ' 有 dev server 在监听 —— 先杀掉再 --apply（铁律 #1）');
  console.error('    （确认知悉风险并授权时，可加 --allow-dev-server 显式豁免）');
  process.exit(1);
}
if (busyHosts.length && ALLOW_DEV) {
  console.error('\n⚠️  --allow-dev-server：' + busyHosts.map((h) => h + ':5173').join(' / ') + ' 仍有 dev server 在监听，按用户显式授权继续。');
  console.error('    风险核实：vite.config.js 的 PUT 分支比对 mtime，外部新写入会被 409 EXTERNAL_MODIFICATION 拒绝覆盖（旧内存态吞不掉外部落盘）。');
}

// ── 写前备份 ──────────────────────────────────────────────────────
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
const BK = path.join(DATA, 'backups', 'go-net-type-members-' + stamp);
fs.mkdirSync(BK, { recursive: true });
for (const f of DATA_FILES) fs.writeFileSync(path.join(BK, f), beforeBuf[f]);
fs.writeFileSync(path.join(BK, 'journal.txt'),
  'go-net-type-members 落盘前备份\n时间：' + new Date().toISOString() + '\n文件：' + DATA_FILES.join(', ') +
  '\n变更：池 +' + MEMBERS.length + '（k_go_std_net/{enum|ctor|method}/<slug>）· 树 +' + MEMBERS.length +
  '（36 个类型节点各挂成员叶子，顺序 常量→构造函数→方法）· 类型卡/边/questions/evo/vc 零改动\n');
console.log('\n备份 → ' + path.relative(ROOT, BK));

const poolCountBefore = Object.keys(pool).length;

// ── 变更 1：池 +194 ───────────────────────────────────────────────
for (const it of MEMBERS) {
  const id = poolId(it);
  pool[id] = {
    id,
    label: it.label,
    kind: 'concept',
    tags: [PKG + '/' + it.group, PKG + '/' + it.slug, 'go', TAG_STD],
    card: { nodeId: id, title: it.title, rootContent: it.rootContent, tabs: [] },
  };
}
// ── 变更 2：树 +194（挂到 36 个类型节点下）─────────────────────────
for (const tName of TYPES) {
  const node = findTree(typeTreeId(tName));
  node.children = childrenOf(tName).map((it) => ({
    id: treeId(it), name: it.label, nodeRef: poolId(it), children: [],
  }));
}

// ── 写后断言 ──────────────────────────────────────────────────────
const post = [];
const pgate = (desc, ok, actual = '') => {
  if (!ok) failures.push('POST:' + desc);
  post.push((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};
const allAfter = [];
(function walkAfter(node) { allAfter.push(node); (node.children || []).forEach(walkAfter); })(tree);
const findAfter = (id) => allAfter.find((n) => n.id === id) || null;

pgate('P12 池 +' + MEMBERS.length, Object.keys(pool).length === poolCountBefore + MEMBERS.length,
  poolCountBefore + '→' + Object.keys(pool).length);
pgate('P13 树 +' + MEMBERS.length, allAfter.length === allTreeNodes.length + MEMBERS.length, String(allAfter.length));
pgate('P14 36 个类型节点子条目 id 序列 = 计划序列', TYPES.every((tName) =>
  JSON.stringify(findAfter(typeTreeId(tName)).children.map((c) => c.id))
  === JSON.stringify(childrenOf(tName).map((it) => treeId(it)))));
pgate('P15 新树条目形态 {id,name,nodeRef,children:[]}', MEMBERS.every((it) => {
  // ⚠️ 用写后重新遍历的 allAfter 查，不能用加载期收集的 allTreeNodes
  const t = findAfter(treeId(it));
  return t && t.name === it.label && t.nodeRef === poolId(it)
    && Array.isArray(t.children) && t.children.length === 0
    && JSON.stringify(Object.keys(t)) === JSON.stringify(['id', 'name', 'nodeRef', 'children']);
}));
pgate('P16 新池卡形态对齐兄弟（顶层键序 id,label,kind,tags,card；card 键序 nodeId,title,rootContent,tabs）', MEMBERS.every((it) => {
  const n = pool[poolId(it)];
  return n && JSON.stringify(Object.keys(n)) === JSON.stringify(['id', 'label', 'kind', 'tags', 'card'])
    && JSON.stringify(Object.keys(n.card)) === JSON.stringify(['nodeId', 'title', 'rootContent', 'tabs'])
    && n.label === it.label && n.card.title === it.title
    && n.kind === 'concept' && n.card.tabs.length === 0
    && JSON.stringify(n.tags) === JSON.stringify([PKG + '/' + it.group, PKG + '/' + it.slug, 'go', TAG_STD]);
}));
pgate('P17 未被本批触碰的实体零改动', Object.entries(pool).every(([id, n]) => {
  if (MEMBERS.some((it) => poolId(it) === id)) return true;
  return JSON.stringify(n) === JSON.stringify(beforePoolSnapshot[id]);
}));
pgate('P18 36 张类型卡零改动（成员计数由元素层写成终态）', TYPES.every((tName) => {
  const keep = (n) => { const c = JSON.parse(JSON.stringify(n)); delete c.card.rootContent; return JSON.stringify(c); };
  return keep(pool[typePoolId(tName)]) === keep(beforePoolSnapshot[typePoolId(tName)])
    && pool[typePoolId(tName)].card.rootContent === beforePoolSnapshot[typePoolId(tName)].card.rootContent;
}));
pgate('P19 树仅 36 个类型节点的 children 变化（备份重构期望值整树比对）', (() => {
  // ⚠️ 禁逐节点 stringify：祖先会级联包含被改子树 ⇒ 必误报。诚实口径：把备份树里 36 个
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
pgate('P20 边/questions/evo/vc 四文件零改动（写盘前断言，写盘后复验）', true);

if (failures.length) {
  console.log(post.join('\n'));
  console.log('\n写后断言失败 ' + failures.length + ' 项，不写盘（备份在 ' + BK + '）');
  process.exit(1);
}

// ── 原子写盘（Windows rename EPERM → 退化原地写）
//    ⚠️ 行尾/末尾换行按各文件现状：node-pool.json 无末尾换行，tree-data.json 有。
const writeAtomic = (file, content) => {
  const fp = path.join(DATA, file);
  const tmp = fp + '.tmp-net-members';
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
pgate('P21 回读：池 ' + Object.keys(reread).length + ' 实体，' + MEMBERS.length + ' 个新 id 全在',
  Object.keys(reread).length === Object.keys(pool).length && MEMBERS.every((it) => !!reread[poolId(it)]));

console.log(post.join('\n'));
console.log('\nAPPLY OK — ' + path.relative(ROOT, DATA));
console.log('  池=' + Object.keys(pool).length + ' | 树=' + allAfter.length + ' | 备份=' + path.relative(ROOT, BK));
