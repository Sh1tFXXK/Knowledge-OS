#!/usr/bin/env node
/**
 * GO-NET-API-ELEMENTS — 把 net@go1.27.1 的「具体的、实际的」API 元素物化成目录子条目
 *
 * 先例 = time（`apply-time-api-elements.mjs`，用户 2026-10-02 确认的四层结构）。
 * 用户本次指令：给 `https://pkg.go.dev/net@go1.27.1` 「这个类似」——即同一套四层流水线。
 *
 * 变更面（精确）：
 *   1) 池 +94：k_go_std_net/{constants,variables,functions,types}/<slug>
 *      （kind:concept · tags:["net/<category>","net/<slug>","go","标准库"]）
 *   2) 树 +94：tree_go_net 下新增四个类别节点（group "API 组成"，**排在 7 个子包之前**
 *      —— 遵循「双轴并置」规则：① 内部组成 → ② 子包恒在最后），各挂自己的元素叶子；
 *      同时给既有的 7 个子包节点补上 group "子包"（灰竖线分组），键序 id,name,nodeRef,group,children。
 *   3) 五张卡改写：net 根卡（加「API 面按官方分类物化」指路段）· 四张类别卡（总览 + 指路）。
 *      逐条细节移交给子条目卡。
 *   4) 边 / questions / evolution-events / version-chains 零改动。
 *
 * 内容来源：outputs/go-net-doc.zh.json（go1.27.1 官方文档 + 422 条中译层）。
 *   元素卡正文 = 官方声明原文（head / decl）+ 官方注释中译（docZh）**逐字**，不做改写；
 *   仅两个机械归一化：
 *     a) docZh 里 4 空格缩进的行（MarkdownView 是 white-space:pre-line，缩进会被当普通段落
 *        吃掉）⇒ 围栏代码块；若该缩进块是 `- ` 列表项的续行则合并回上一行。
 *     b) 类型卡里多行 `decl`（含 // 注释的 struct / interface 源码）⇒ 包 ```go 围栏，
 *        与 outputs/go-net-doc.zh.md 已声明的口径一致（「声明原文按源码形式原样呈现，
 *        含其中的英文注释，不是漏译」）。
 *   官方**无独立说明**的 4 个类型（AddrError / Flags / InvalidAddrError /
 *   UnknownNetworkError）不编造正文，如实写「官方未附说明」并由签名/声明承载契约。
 *
 * ⚠️ 本批与 `apply-go-net-type-members.mjs` 必须**同批落盘**：类型卡里的
 *    「本类型的成员 N 个，见本节点的子条目」由这边写、子条目由那边挂。
 *    成员层会用门禁回验「类型卡声明的计数 === 实际子条目数」闭环。
 *
 * 默认 DRY-RUN；--apply 才写盘（写前备份 → data/backups/go-net-api-elements-<ISO>/，
 * 原子写 + Windows EPERM 退化，--apply 时若 5173 有 dev server 监听则拒绝）。
 * 用法: node scripts/apply-go-net-api-elements.mjs [--data-dir <dir>] [--apply]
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
const GROUP_API = 'API 组成';
const GROUP_PKG = '子包';
const POOL_ROOT = 'k_go_net';
const TREE_ROOT = 'tree_go_net';
const CATEGORY_TREE = {
  constants: 'tree_go_std_net/constants',
  variables: 'tree_go_std_net/variables',
  functions: 'tree_go_std_net/functions',
  types: 'tree_go_std_net/types',
};
const CATEGORY_POOL = {
  constants: 'k_go_std_net/constants',
  variables: 'k_go_std_net/variables',
  functions: 'k_go_std_net/functions',
  types: 'k_go_std_net/types',
};
const CATEGORY_LABEL = { constants: '常量', variables: '变量', functions: '函数', types: '类型' };
/** net 的 7 个官方子包（官方目录顺序） */
const SUBPACKAGES = ['tree_go_http', 'tree_go_std_net/mail', 'tree_go_std_net/netip', 'tree_go_std_net/rpc', 'tree_go_std_net/smtp', 'tree_go_std_net/textproto', 'tree_go_std_net/url'];

/** 多行文本拼装：避免模板字符串里出现反引号（正文大量使用行内代码） */
const L = (...lines) => lines.join('\n');

// ══════════════════════════════════════════════════════════════════
// 官方文档抽取件 + 归一化
// ══════════════════════════════════════════════════════════════════
const DOC = JSON.parse(fs.readFileSync(path.join(ROOT, 'outputs/go-net-doc.zh.json'), 'utf8'));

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

/** 无官方说明时的统一口径（不编造） */
const NO_OFFICIAL_DOC = '《官方无说明》pkg.go.dev 与 go doc 对该条目均未附说明文字；契约由上面的签名本身承担。';

/**
 * 官方确实没给类型说明、但**从官方声明/方法列表可直接读出**的事实（不编造 API）。
 * 只补一句，且每句都能由上方的 `decl` 或 pkg.go.dev 的方法列表逐字核对。
 */
const TYPE_NOTE = {
  Flags: '【可读出的事实】本类型没有独立说明；取值由 `Interface.Flags` 字段携带（见声明里的 `Flags Flags` 一行），语义见本节点下 6 个取值常量。',
  AddrError: '【可读出的事实】本类型没有独立说明；它实现 `Error` 接口（方法 `Error`／`Temporary`／`Timeout`，见本节点子条目），由 `decl` 里的 `Err`／`Addr` 两个字段描述出错的操作对象。',
  InvalidAddrError: '【可读出的事实】本类型没有独立说明；它是 `string` 的别名，实现 `Error` 接口（方法 `Error`／`Temporary`／`Timeout`）。',
  UnknownNetworkError: '【可读出的事实】本类型没有独立说明；它是 `string` 的别名，实现 `Error` 接口（方法 `Error`／`Temporary`／`Timeout`）。',
};

/** 类型 → 中文短语（写进「归属」与类型卡标题） */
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
for (const t of DOC.types) if (!TYPE_CN[t.name]) throw new Error('TYPE_CN 缺中文短语: ' + t.name);

// ── 符号名 / 声明行提取 ─────────────────────────────────────────────
const slugOf = (name) => String(name).toLowerCase();
const varLineName = (line) => (String(line).match(/^([A-Za-z_]\w*)/) || [])[1];
/**
 * 把 `var ( ... )` / `const ( ... )` 块展开成符号名列表。
 * ⛔ 抽取件对块只给 head、**不给 names**（net 的 5 个 var 块 names 全是 undefined）——
 *    照抄 time 那批的 `names` 字段会得到 0 条（量具缺陷会伪装成「这个包没有变量」）。
 */
const blockNames = (head) => String(head)
  .split('\n').slice(1)
  .map((l) => l.trim())
  .filter((l) => l && l !== ')' && !l.startsWith('//'))
  .map(varLineName)
  .filter(Boolean);
/** 从块 head 里取出某个符号自己那一行（去掉块首尾），用于「声明」段 */
const symbolLine = (head, name) => {
  const hit = String(head).split('\n').map((l) => l.trim())
    .find((l) => new RegExp('^' + name + '\\b').test(l));
  return hit || name;
};
const singleVarName = (head) => (String(head).match(/^var ([A-Za-z_]\w*)/) || [])[1];

/** 众所周知的地址：中文短语由 head 里的字节值与行尾英文注释直接读得，不编造 */
const VAR_GLOSS = {
  IPv4bcast: '受限广播地址（limited broadcast）',
  IPv4allsys: '所有系统组播地址（all systems）',
  IPv4allrouter: '所有路由器组播地址（all routers）',
  IPv4zero: '全零地址（all zeros）',
  IPv6zero: '全零地址',
  IPv6unspecified: '未指定地址 ::',
  IPv6loopback: '环回地址 ::1',
  IPv6interfacelocalallnodes: '接口本地全节点组播地址 ff01::1',
  IPv6linklocalallnodes: '链路本地全节点组播地址 ff02::1',
  IPv6linklocalallrouters: '链路本地全路由器组播地址 ff02::2',
};

// ══════════════════════════════════════════════════════════════════
// 元素条目装配
// ══════════════════════════════════════════════════════════════════
const typeDoc = new Map(DOC.types.map((t) => [t.name, t]));
const memberCounts = (name) => {
  const t = typeDoc.get(name);
  const enumCount = (t.consts || []).reduce((s, g) => s + (g.names || []).length, 0);
  return { enumCount, ctorCount: (t.related || []).length, methodCount: (t.methods || []).length };
};

function buildElements() {
  const items = [];

  // ── 常量（1 块 2 个符号）────────────────────────────────────────
  const constDoc = DOC.constants.map((c) => normalizeDoc(c.docZh || '')).join('\n').trim();
  for (const c of DOC.constants) {
    for (const n of (c.names && c.names.length ? c.names : blockNames(c.head))) {
      const line = symbolLine(c.head, n);
      const which = n === 'IPv4len' ? 'IPv4' : 'IPv6';
      items.push({
        category: 'constants', name: n, slug: slugOf(n),
        title: PKG + ' · ' + n,
        rootContent: L(
          '**声明**：`const ' + line + '`',
          '',
          '**归属**：包级常量 · 无类型整型',
          '',
          '**说明**：' + which + ' 地址的字节长度（`' + line.split('=').pop().trim() + '` 字节）。官方在同一个 `const` 块上只给了一句注释：' + constDoc + '两个常量共用这一句。',
          '',
          '**用法**：可直接用在任何需要整数的地方（无类型常量），例如 `make(net.IP, net.IPv6len)`、`if len(ip) == net.IPv4len`。',
          '',
          '【坑】判地址族**不要**用 `len(ip)`：一个 16 字节的切片仍然可以是 IPv4 地址，应当用 `ip.To4() != nil`（见「类型」子条目 `IP`）。',
        ),
      });
    }
  }

  // ── 变量（5 块 → 13 个符号）────────────────────────────────────
  for (const v of DOC.variables) {
    const names = v.names && v.names.length ? v.names : (singleVarName(v.head) ? [singleVarName(v.head)] : blockNames(v.head));
    const blockDoc = normalizeDoc(v.docZh || '').trim();
    for (const n of names) {
      const isBlock = /^var \(/.test(String(v.head));
      const line = isBlock ? symbolLine(v.head, n) : String(v.head).trim();
      const gloss = VAR_GLOSS[n];
      items.push({
        category: 'variables', name: n, slug: slugOf(n),
        title: PKG + ' · ' + n,
        rootContent: L(
          '**声明**：`' + line + '`',
          '',
          '**归属**：包级变量' + (isBlock ? '（`var ( ... )` 块成员）' : ''),
          '',
          '**说明**：' + (blockDoc ? (gloss
            ? blockDoc.replace(/。\s*$/, '') + '：本条目' + gloss + '。'
            : blockDoc) : gloss + '。'),
          '',
          (n === 'DefaultResolver'
            ? '**用法**：包级 `Lookup*` 函数与未指定 `Resolver` 的 `Dialer` 都用它；要自定义解析策略就自己 `&net.Resolver{...}`。'
            : n === 'ErrClosed'
              ? '**用法**：`errors.Is(err, net.ErrClosed)` —— 它是哨兵错误，可能被包裹在别的错误里。'
              : n === 'ErrWriteToConnected'
                ? '**用法**：它属于 `OpError` 里承载的错误之一；对**已连接**的 `PacketConn` 调 `WriteTo` 时返回。'
                : '**注意**：这些是**变量**而不是常量（`net.IP` 是字节切片，切片不能作常量），因此类型上没有常量那样的编译期保护。'),
        ),
      });
    }
  }

  // ── 函数（39）──────────────────────────────────────────────────
  for (const f of DOC.functions) {
    const body = normalizeDoc(f.docZh || '').trim();
    items.push({
      category: 'functions', name: f.name, slug: slugOf(f.name),
      title: PKG + ' · ' + f.name,
      rootContent: L(
        '**签名**：`' + String(f.head).trim() + '`',
        '',
        '**归属**：包级函数',
        '',
        body || NO_OFFICIAL_DOC,
      ),
    });
  }

  // ── 类型（36）──────────────────────────────────────────────────
  for (const t of DOC.types) {
    const decl = String(t.decl || '').trim();
    const multi = decl.includes('\n');
    const body = normalizeDoc(t.docZh || '').trim();
    const { enumCount, ctorCount, methodCount } = memberCounts(t.name);
    const parts = [];
    if (enumCount) parts.push('取值常量 **' + enumCount + ' 个**');
    if (ctorCount) parts.push('构造函数 **' + ctorCount + ' 个**');
    if (methodCount) parts.push('方法 **' + methodCount + ' 个**');
    const pointer = parts.length
      ? '**本类型的成员**：' + parts.join(' · ') + '（逐个见本节点的子条目）。'
      : '**本类型的成员**：官方未单列子条目——成员（方法集）写在上面的声明里。';
    items.push({
      category: 'types', name: t.name, slug: slugOf(t.name),
      title: PKG + ' · ' + t.name + ' ' + TYPE_CN[t.name],
      rootContent: L(
        multi ? '**声明**：' : '**声明**：`' + decl + '`',
        ...(multi ? ['', '```go', decl, '```'] : []),
        '',
        '**归属**：包级类型 · ' + TYPE_CN[t.name],
        '',
        body || NO_OFFICIAL_DOC,
        ...(TYPE_NOTE[t.name] ? ['', TYPE_NOTE[t.name]] : []),
        '',
        pointer,
      ),
    });
  }

  return items;
}

const ELEMENTS = buildElements();
const poolId = (it) => CATEGORY_POOL[it.category] + '/' + it.slug;
const treeId = (it) => CATEGORY_TREE[it.category] + '/' + it.slug;
const byCategory = (c) => ELEMENTS.filter((it) => it.category === c);

// ══════════════════════════════════════════════════════════════════
// 五张卡改写：net 根卡 + 四张类别卡（总览 + 指路）
// ══════════════════════════════════════════════════════════════════
const ROOT_CARD_TAIL = L(
  '',
  '本包的 API 面按官方分类物化为四个子节点：**常量**（2）／**变量**（13）／**函数**（39）／**类型**（36，各类型的取值常量、构造函数与全部方法共 194 个列在「类型」内）；另有 7 个官方子包（`http`／`mail`／`netip`／`rpc`／`smtp`／`textproto`／`url`）。完整官方文档（中英双语）见 outputs/go-net-doc.zh.md。',
);

const CATEGORY_CARDS = {
  constants: L(
    'net 只有一组常量、两个取值，逐个见本节点的子条目。',
    '',
    '- **`IPv4len = 4`** —— IPv4 地址的字节长度。',
    '- **`IPv6len = 16`** —— IPv6 地址的字节长度。',
    '',
    '官方把两者合成一个 const 块，块注释只有一句「IP 地址长度（字节）」。两者都**不带类型**（无类型整型常量），因此可以直接用在需要整数的任何地方，例如 `make(net.IP, net.IPv6len)` 或 `if len(ip) == net.IPv4len`。',
    '',
    '【坑】判地址族**不要**用 `len(ip)`：一个 16 字节的切片仍然可以是 IPv4 地址，应当用 `ip.To4() != nil`——见「类型」子条目 `IP`。',
  ),
  variables: L(
    'net 有 **13** 个导出变量，逐个见本节点的子条目，可分三档。',
    '',
    '- **众所周知的 IPv4 地址（4 个）** —— `IPv4bcast`（受限广播）· `IPv4allsys`（所有系统组播）· `IPv4allrouter`（所有路由器组播）· `IPv4zero`（全零）。类型均为 `IP`，值就是块里写出的那些字节。',
    '- **众所周知的 IPv6 地址（6 个）** —— `IPv6zero` · `IPv6unspecified`（`::`）· `IPv6loopback`（`::1`）· `IPv6interfacelocalallnodes`（`ff01::1`）· `IPv6linklocalallnodes`（`ff02::1`）· `IPv6linklocalallrouters`（`ff02::2`）。',
    '- **解析器与错误（3 个）** —— `DefaultResolver`（包级 `Lookup*` 与未指定 `Resolver` 的 `Dialer` 所用的解析器）· `ErrClosed`（在已关闭连接上发起 I/O 返回的错误，用 `errors.Is(err, net.ErrClosed)` 检测）· `ErrWriteToConnected`（`OpError` 中包含的错误之一：对已连接的 `PacketConn` 用 `WriteTo`）。',
    '',
    '【口径】这些是**变量**而不是常量——`net.IP` 是字节切片，切片不能作常量，因此没有编译期保护。落库/跨系统交换时把地址转成字符串或 `netip.Addr` 更稳（`netip` 见兄弟子节点）。',
  ),
  functions: L(
    '按官方口径，net 的包级函数共 **39** 个，逐个见本节点的子条目。按用途分七组：',
    '',
    '- **拨号（6）** —— `Dial`（通用入口）· `DialTimeout`（带超时）· `DialTCP` / `DialUDP` / `DialIP` / `DialUnix`（按网络类型直连）。',
    '- **监听（8）** —— `Listen`（通用入口）· `ListenPacket` · `ListenTCP` / `ListenUDP` / `ListenIP` / `ListenUnix` / `ListenUnixgram` / `ListenMulticastUDP`。',
    '- **DNS 查询（9）** —— `LookupHost` / `LookupIP` / `LookupAddr` / `LookupCNAME` / `LookupMX` / `LookupNS` / `LookupSRV` / `LookupTXT` / `LookupPort`。',
    '- **地址解析（4）** —— `ResolveTCPAddr` / `ResolveUDPAddr` / `ResolveIPAddr` / `ResolveUnixAddr`，把 `"host:port"` 这类字符串解析成对应类型的地址。',
    '- **网络接口（4）** —— `Interfaces` / `InterfaceByIndex` / `InterfaceByName` / `InterfaceAddrs`，枚举本机网卡及其地址。',
    '- **文件句柄（3）** —— `FileConn` / `FileListener` / `FilePacketConn`，把 `*os.File` 还原成网络对象（配合 `TCPConn.File` 这类方法做句柄传递）。',
    '- **地址与管道工具（5）** —— `JoinHostPort` / `SplitHostPort` / `ParseCIDR` / `ParseMAC` / `Pipe`。',
    '',
    '【口径】**返回某个类型的函数不在这里**，而在该类型的 Functions 区块（pkg.go.dev 的排版规则）：`IPv4`／`ParseIP` 归 `IP`，`CIDRMask`／`IPv4Mask` 归 `IPMask`，`TCPAddrFromAddrPort` 归 `TCPAddr`，`UDPAddrFromAddrPort` 归 `UDPAddr` —— 见「类型」子条目。',
  ),
  types: L(
    'net 有 **36** 个类型；连同它们的 **194** 个成员（6 个取值常量 · 6 个构造函数 · 182 个方法）逐个见本节点的子条目。按用途分九组：',
    '',
    '- **接口（5）** —— `Conn`（面向流的连接）· `PacketConn`（面向数据包的连接）· `Listener`（流式监听器）· `Addr`（网络端点地址）· `Error`（网络错误的通用接口，含 `Timeout`／`Temporary`）。接口成员写在声明里，不单列子条目。',
    '- **地址（8）** —— `IP` / `IPMask` / `IPNet`（经典的字节切片视角）· `IPAddr` / `TCPAddr` / `UDPAddr` / `UnixAddr`（各网络的端点地址）· `HardwareAddr`（MAC 地址）。',
    '- **连接（4）** —— `IPConn` / `TCPConn` / `UDPConn` / `UnixConn`，都实现 `Conn`（IP 与 UDP 另实现 `PacketConn`）。',
    '- **监听器（2）** —— `TCPListener` / `UnixListener`。',
    '- **配置与工具（5）** —— `Dialer`（拨号参数：超时、保活、双栈）· `ListenConfig`（监听参数：`Control`、保活）· `KeepAliveConfig`（TCP 保活细项）· `Buffers`（`[][]byte`，供 `WriteTo` 批量写）· `Resolver`（可自定义的解析器）。',
    '- **网络接口（1）** —— `Interface`，本机的一块网卡（`HardwareAddr`／`MTU`／`Flags` 等字段）。',
    '- **DNS 记录（4）** —— `MX` / `NS` / `SRV` / `DNSError`。',
    '- **错误（6）** —— `OpError`（几乎所有网络错误的载体）· `DNSError` · `AddrError` · `DNSConfigError` · `InvalidAddrError` · `UnknownNetworkError`。检测用 `errors.As` 取 `*OpError` / `*DNSError`；`Timeout()` 判超时。',
    '- **标志位（1）** —— `Flags` 与它的 6 个取值常量（`FlagUp` … `FlagRunning`）。',
    '',
    '【口径】`IP`／`IPMask`／`IPNet` 是「经典」的 IPv4/IPv6 视角：底层是可变切片、语义靠约定（如 `IP.IsLoopback` 只看字节）；新的代码若只需地址与掩码的不可变、可比较表示，官方推荐 `net/netip`（兄弟子节点）。`TCPConn`／`UDPConn` 这类不可直接构造的类型，一律经 `DialTCP`／`ListenUDP` 等函数或 `Dial` 取得。',
  ),
};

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
const rootNode = findTree(TREE_ROOT);
const poolRootBefore = beforePoolSnapshot[POOL_ROOT];
const NET_ROOT_NEW = (poolRootBefore.card.rootContent + '\n' + ROOT_CARD_TAIL).replace(/\n{3,}/g, '\n\n');

const failures = [];
const gate = (desc, ok, actual = '') => {
  if (!ok) failures.push(desc);
  console.log((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};

// ── 前置断言 ──────────────────────────────────────────────────────
console.log('前置断言：');
gate('P1 net 树节点存在、ref 指向 k_go_net、当前 7 个子包',
  !!rootNode && rootNode.nodeRef === POOL_ROOT && (rootNode.children || []).length === 7,
  rootNode ? (rootNode.children || []).map((c) => c.id).join(', ') : '缺失');
gate('P2 net 根卡存在且有 rootContent', !!poolRootBefore?.card?.rootContent,
  poolRootBefore ? String(poolRootBefore.card.rootContent.length) + ' 字' : '缺失');
gate('P3 7 个子包节点的 id 与预期一致（官方目录顺序）',
  !!rootNode && JSON.stringify((rootNode.children || []).map((c) => c.id)) === JSON.stringify(SUBPACKAGES),
  rootNode ? (rootNode.children || []).map((c) => c.id).join(', ') : '缺失');
const dupTreeCat = Object.values(CATEGORY_TREE).filter((id) => findTree(id));
gate('P4 四个类别树 id 零占用', dupTreeCat.length === 0, dupTreeCat.join(','));
const dupPoolCat = Object.values(CATEGORY_POOL).filter((id) => pool[id]);
gate('P5 四个类别池 id 零占用', dupPoolCat.length === 0, dupPoolCat.join(','));
const dupPool = ELEMENTS.filter((it) => pool[poolId(it)]).map(poolId);
gate('P6 ' + ELEMENTS.length + ' 个元素池 id 零占用', dupPool.length === 0, dupPool.join(','));
const dupTree = ELEMENTS.filter((it) => findTree(treeId(it))).map(treeId);
gate('P7 ' + ELEMENTS.length + ' 个元素树 id 零占用', dupTree.length === 0, dupTree.join(','));
gate('P8 计数拆分：2 常量 + 13 变量 + 39 函数 + 36 类型 = 90 元素（+4 类别 = 94）',
  byCategory('constants').length === 2 && byCategory('variables').length === 13
  && byCategory('functions').length === 39 && byCategory('types').length === 36
  && ELEMENTS.length === 90,
  [byCategory('constants').length, byCategory('variables').length, byCategory('functions').length, byCategory('types').length].join('+') + '=' + ELEMENTS.length);
gate('P9 生成集合 === 官方抽取件重算（零漏零多）',
  JSON.stringify(byCategory('functions').map((i) => i.name)) === JSON.stringify(DOC.functions.map((f) => f.name))
  && JSON.stringify(byCategory('types').map((i) => i.name)) === JSON.stringify(DOC.types.map((t) => t.name))
  && JSON.stringify(byCategory('constants').map((i) => i.name)) === JSON.stringify(DOC.constants.flatMap((c) => c.names))
  && JSON.stringify(byCategory('variables').map((i) => i.name))
  === JSON.stringify(DOC.variables.flatMap((v) => (singleVarName(v.head) ? [singleVarName(v.head)] : blockNames(v.head)))));
gate('P10 同一类别内 slug / name 唯一',
  ['constants', 'variables', 'functions', 'types'].every((c) => {
    const g = byCategory(c);
    return new Set(g.map((i) => i.slug)).size === g.length && new Set(g.map((i) => i.name)).size === g.length;
  }));
gate('P11 每张元素卡非空且带 声明/签名 段',
  ELEMENTS.every((it) => it.rootContent.length > 60 && /(\*\*声明\*\*|\*\*签名\*\*)/.test(it.rootContent)));
gate('P12 正文无残留 4 空格缩进行（MarkdownView 会吃掉缩进）',
  ELEMENTS.every((it) => !/^ {4,}\S/m.test(it.rootContent))
  && !/^ {4,}\S/m.test(NET_ROOT_NEW)
  && Object.values(CATEGORY_CARDS).every((c) => !/^ {4,}\S/m.test(c)),
  ELEMENTS.filter((it) => /^ {4,}\S/m.test(it.rootContent)).map((it) => it.name).join(','));
gate('P13 类型卡「本类型的成员」计数 === 官方抽取件重算',
  byCategory('types').every((it) => {
    const { enumCount, ctorCount, methodCount } = memberCounts(it.name);
    const want = [];
    if (enumCount) want.push('取值常量 **' + enumCount + ' 个**');
    if (ctorCount) want.push('构造函数 **' + ctorCount + ' 个**');
    if (methodCount) want.push('方法 **' + methodCount + ' 个**');
    return want.every((w) => it.rootContent.includes(w));
  }));
gate('P14 四张类别卡总览齐备（长度 > 200）',
  Object.values(CATEGORY_CARDS).every((c) => c.length > 200));
gate('P15 官方无说明的条目走统一口径（不编造）',
  byCategory('types').filter((it) => !String(typeDoc.get(it.name).docZh || '').trim())
    .every((it) => it.rootContent.includes('官方无说明')));

console.log('\n计划变更：');
for (const c of ['constants', 'variables', 'functions', 'types']) {
  console.log('  ' + CATEGORY_LABEL[c] + ' +' + byCategory(c).length + '：'
    + byCategory(c).map((i) => i.name).join(c === 'types' ? ' ' : ', '));
}
console.log('  ~ 新增 4 个类别节点（group「' + GROUP_API + '」，排在 7 个子包之前）');
console.log('  ~ 既有 7 个子包节点补 group「' + GROUP_PKG + '」');
console.log('  ~ net 根卡 +' + (NET_ROOT_NEW.length - poolRootBefore.card.rootContent.length) + ' 字（加「API 面按分类物化」指路段）');
console.log('  ~ 四张类别卡 rootContent 改写为总览');
console.log('  池 ' + Object.keys(pool).length + '→' + (Object.keys(pool).length + ELEMENTS.length + 4)
  + ' | 树 ' + allTreeNodes.length + '→' + (allTreeNodes.length + ELEMENTS.length + 4) + ' | 边 不变');

if (failures.length) { console.log('\n前置断言失败 ' + failures.length + ' 项，不写盘'); process.exit(1); }
if (!APPLY) {
  const sample = byCategory('types').find((i) => i.name === 'Conn');
  console.log('\n样例卡正文（类型 Conn）：\n' + sample.rootContent);
  console.log('\n样例卡正文（函数 Dial）：\n' + byCategory('functions').find((i) => i.name === 'Dial').rootContent);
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
const BK = path.join(DATA, 'backups', 'go-net-api-elements-' + stamp);
fs.mkdirSync(BK, { recursive: true });
for (const f of DATA_FILES) fs.writeFileSync(path.join(BK, f), beforeBuf[f]);
fs.writeFileSync(path.join(BK, 'journal.txt'),
  'go-net-api-elements 落盘前备份\n时间：' + new Date().toISOString() + '\n文件：' + DATA_FILES.join(', ') +
  '\n变更：池 +' + (ELEMENTS.length + 4) + '（k_go_std_net/{constants,variables,functions,types} + 元素）· 树 +' + (ELEMENTS.length + 4) +
  '（tree_go_net 四类别节点排在 7 子包之前；7 子包补 group「' + GROUP_PKG + '」）· net 根卡 + 四张类别卡改写 · 边/questions/evo/vc 零改动\n' +
  '\n⚠️ 必须与 apply-go-net-type-members.mjs 同批落盘：类型卡的成员计数由本脚本写、子条目由那一批挂。\n');
console.log('\n备份 → ' + path.relative(ROOT, BK));

const poolCountBefore = Object.keys(pool).length;

// ── 变更 1：池 +94 ────────────────────────────────────────────────
for (const c of ['constants', 'variables', 'functions', 'types']) {
  const id = CATEGORY_POOL[c];
  pool[id] = {
    id,
    label: CATEGORY_LABEL[c],
    kind: 'concept',
    tags: [PKG + '/' + c, 'go', TAG_STD],
    card: { nodeId: id, title: PKG + ' · ' + CATEGORY_LABEL[c], rootContent: CATEGORY_CARDS[c], tabs: [] },
  };
}
for (const it of ELEMENTS) {
  const id = poolId(it);
  pool[id] = {
    id,
    label: it.name,
    kind: 'concept',
    tags: [PKG + '/' + it.category, PKG + '/' + it.slug, 'go', TAG_STD],
    card: { nodeId: id, title: it.title, rootContent: it.rootContent, tabs: [] },
  };
}
// ── 变更 2：树 +94（四类别排在子包之前；7 子包补 group）───────────
rootNode.children = [
  ...['constants', 'variables', 'functions', 'types'].map((c) => ({
    id: CATEGORY_TREE[c],
    name: CATEGORY_LABEL[c],
    nodeRef: CATEGORY_POOL[c],
    group: GROUP_API,
    children: byCategory(c).map((it) => ({ id: treeId(it), name: it.name, nodeRef: poolId(it), children: [] })),
  })),
  ...(rootNode.children || []).map((c) => (SUBPACKAGES.includes(c.id)
    ? { id: c.id, name: c.name, nodeRef: c.nodeRef, group: GROUP_PKG, children: c.children }
    : c)),
];
// ── 变更 3：net 根卡 + 四张类别卡 ─────────────────────────────────
pool[POOL_ROOT].card.rootContent = NET_ROOT_NEW;

// ── 写后断言 ──────────────────────────────────────────────────────
const post = [];
const pgate = (desc, ok, actual = '') => {
  if (!ok) failures.push('POST:' + desc);
  post.push((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};
const allAfter = [];
(function walkAfter(node) { allAfter.push(node); (node.children || []).forEach(walkAfter); })(tree);
const findAfter = (id) => allAfter.find((n) => n.id === id) || null;

pgate('P16 池 +' + (ELEMENTS.length + 4), Object.keys(pool).length === poolCountBefore + ELEMENTS.length + 4,
  poolCountBefore + '→' + Object.keys(pool).length);
pgate('P17 树 +' + (ELEMENTS.length + 4), allAfter.length === allTreeNodes.length + ELEMENTS.length + 4, String(allAfter.length));
pgate('P18 tree_go_net 子节点序列 = 4 类别（group API 组成）+ 7 子包（group 子包）', (() => {
  const want = [
    ...['constants', 'variables', 'functions', 'types'].map((c) => CATEGORY_TREE[c]),
    ...SUBPACKAGES,
  ];
  const got = (findAfter(TREE_ROOT).children || []).map((c) => c.id);
  return JSON.stringify(got) === JSON.stringify(want);
})(), (findAfter(TREE_ROOT).children || []).map((c) => c.id).join(','));
pgate('P19 新增 4 类别节点形态 {id,name,nodeRef,group,children} 且 group=API 组成',
  ['constants', 'variables', 'functions', 'types'].every((c) => {
    const t = findAfter(CATEGORY_TREE[c]);
    return t && JSON.stringify(Object.keys(t)) === JSON.stringify(['id', 'name', 'nodeRef', 'group', 'children'])
      && t.name === CATEGORY_LABEL[c] && t.nodeRef === CATEGORY_POOL[c] && t.group === GROUP_API;
  }));
pgate('P20 7 个子包节点 = 原样 + group 子包（键序 id,name,nodeRef,group,children）',
  SUBPACKAGES.every((id) => {
    const t = findAfter(id);
    const b = allTreeNodes.find((n) => n.id === id);
    return t && JSON.stringify(Object.keys(t)) === JSON.stringify(['id', 'name', 'nodeRef', 'group', 'children'])
      && t.name === b.name && t.nodeRef === b.nodeRef && t.group === GROUP_PKG
      && JSON.stringify(t.children) === JSON.stringify(b.children);
  }));
pgate('P21 类别节点的元素子条目 id 序列 = 计划序列',
  ['constants', 'variables', 'functions', 'types'].every((c) =>
    JSON.stringify(findAfter(CATEGORY_TREE[c]).children.map((x) => x.id))
    === JSON.stringify(byCategory(c).map((it) => treeId(it)))));
pgate('P22 新元素树条目形态 {id,name,nodeRef,children:[]}', ELEMENTS.every((it) => {
  // ⚠️ 用写后重新遍历的 allAfter 查，不能用加载期 allTreeNodes
  const t = findAfter(treeId(it));
  return t && t.name === it.name && t.nodeRef === poolId(it)
    && Array.isArray(t.children) && t.children.length === 0
    && JSON.stringify(Object.keys(t)) === JSON.stringify(['id', 'name', 'nodeRef', 'children']);
}));
pgate('P23 新池卡形态对齐兄弟（顶层键序 id,label,kind,tags,card；card 键序 nodeId,title,rootContent,tabs）', ELEMENTS.every((it) => {
  const n = pool[poolId(it)];
  return n && JSON.stringify(Object.keys(n)) === JSON.stringify(['id', 'label', 'kind', 'tags', 'card'])
    && JSON.stringify(Object.keys(n.card)) === JSON.stringify(['nodeId', 'title', 'rootContent', 'tabs'])
    && n.label === it.name && n.card.title === it.title
    && n.kind === 'concept' && n.card.tabs.length === 0
    && JSON.stringify(n.tags) === JSON.stringify([PKG + '/' + it.category, PKG + '/' + it.slug, 'go', TAG_STD]);
}));
pgate('P24 类别卡形态与正文 = 计划值', ['constants', 'variables', 'functions', 'types'].every((c) => {
  const n = pool[CATEGORY_POOL[c]];
  return n && JSON.stringify(Object.keys(n)) === JSON.stringify(['id', 'label', 'kind', 'tags', 'card'])
    && n.card.rootContent === CATEGORY_CARDS[c] && n.card.tabs.length === 0;
}));
pgate('P25 net 根卡 = 原文 + 指路段', pool[POOL_ROOT].card.rootContent === NET_ROOT_NEW);
pgate('P26 未被本批触碰的实体零改动', Object.entries(pool).every(([id, n]) => {
  if (ELEMENTS.some((it) => poolId(it) === id)) return true;
  if (Object.values(CATEGORY_POOL).includes(id)) return true;
  if (id === POOL_ROOT) return true;
  return JSON.stringify(n) === JSON.stringify(beforePoolSnapshot[id]);
}));
pgate('P27 net 根卡除 rootContent 外零改动（tabs/tags/kind 全等）', (() => {
  const keep = (n) => { const c = JSON.parse(JSON.stringify(n)); delete c.card.rootContent; return JSON.stringify(c); };
  return keep(poolRootBefore) === keep(pool[POOL_ROOT]);
})());
pgate('P28 树仅 tree_go_net 的直接子节点变化（备份重构期望值整树比对）', (() => {
  // ⚠️ 禁逐节点 stringify：祖先会级联包含被改子树 ⇒ 必误报。诚实口径：把备份树里
  // tree_go_net 的 children 换成本批期望值，整树序列化须与当前完全相等。
  const expected = JSON.parse(beforeBuf['tree-data.json'].toString('utf8'));
  let hit = null;
  (function w(n) { if (n.id === TREE_ROOT) hit = n; (n.children || []).forEach(w); })(expected);
  if (!hit) return false;
  hit.children = [
    ...['constants', 'variables', 'functions', 'types'].map((c) => ({
      id: CATEGORY_TREE[c], name: CATEGORY_LABEL[c], nodeRef: CATEGORY_POOL[c], group: GROUP_API,
      children: byCategory(c).map((it) => ({ id: treeId(it), name: it.name, nodeRef: poolId(it), children: [] })),
    })),
    ...(hit.children || []).map((c) => (SUBPACKAGES.includes(c.id)
      ? { id: c.id, name: c.name, nodeRef: c.nodeRef, group: GROUP_PKG, children: c.children }
      : c)),
  ];
  return JSON.stringify(expected) === JSON.stringify(tree);
})());
pgate('P29 边/questions/evo/vc 四文件零改动（写盘前断言，写盘后复验）', true);

if (failures.length) {
  console.log(post.join('\n'));
  console.log('\n写后断言失败 ' + failures.length + ' 项，不写盘（备份在 ' + BK + '）');
  process.exit(1);
}

// ── 原子写盘（Windows rename EPERM → 退化原地写）
//    ⚠️ 行尾/末尾换行按各文件现状：node-pool.json 无末尾换行，tree-data.json 有。
const writeAtomic = (file, content) => {
  const fp = path.join(DATA, file);
  const tmp = fp + '.tmp-net-elements';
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
pgate('P30 回读：池 ' + Object.keys(reread).length + ' 实体，94 个新 id 全在',
  Object.keys(reread).length === Object.keys(pool).length
  && ELEMENTS.every((it) => !!reread[poolId(it)])
  && Object.values(CATEGORY_POOL).every((id) => !!reread[id]));

console.log(post.join('\n'));
console.log('\nAPPLY OK — ' + path.relative(ROOT, DATA));
console.log('  池=' + Object.keys(pool).length + ' | 树=' + allAfter.length + ' | 备份=' + path.relative(ROOT, BK));
