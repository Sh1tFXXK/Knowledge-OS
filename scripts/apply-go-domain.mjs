/**
 * Go 域按「最终节点清单」重建（139 节点 = 树上 114 + 卸树空壳关键字 25）。
 *
 * 与上一版 apply-go-content-merge.mjs 的关系：**以本脚本为准**，那份是过渡稿。
 * 差异点（都按最终清单纠正）：
 *   1. 树结构整体替换为清单的 声明/类型/表达式/语句/函数/内建/错误/包/标准库/工具链，
 *      上一版自造的 基础语法/面向对象/错误处理/运行时/进阶/工程化 等分支作废。
 *   2. 25 个关键字**不挂树、rootContent 留空**，只作为搜索入口，靠 related 边指向概念节点。
 *      （上一版把它们填了内容并挂在 关键字 分支下，与清单冲突。）
 *   3. 机制节点用**真实的 mechanismSpec**（引用配套 trigger/participant/state/outcome 节点
 *      + transition/constraint 边），不是 Markdown 表格，也不是只有 viewDimensions。
 *      配套节点按 CONSTITUTION §2.5「卸树留池」：进池、不进树。
 *   4. 补齐清单列出的关系边。
 *
 * 校验口径：写盘前跑 validateMechanismSpec 同一套规则（trigger/participant/state/outcome
 * 非空、state ≥ 2、transition 边非空、引用节点必须存在），不通过就拒绝写盘。
 *
 * 用法：node scripts/apply-go-domain.mjs [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.KNOWLEDGE_OS_DATA_DIR
  ? path.resolve(process.env.KNOWLEDGE_OS_DATA_DIR)
  : path.join(root, 'data');
const dryRun = process.argv.includes('--dry-run');

const POOL = path.join(dataDir, 'node-pool.json');
const TREE = path.join(dataDir, 'tree-data.json');
const EDGES = path.join(dataDir, 'knowledge-edges.json');

const pool = JSON.parse(fs.readFileSync(POOL, 'utf8'));
const tree = JSON.parse(fs.readFileSync(TREE, 'utf8'));
const edges = JSON.parse(fs.readFileSync(EDGES, 'utf8'));

const write = (file, value) => {
  if (dryRun) return;
  const text = JSON.stringify(value, null, 2);
  // Windows 上 11 MB 的真源可能被 dev server 的 fs.watch / 防病毒短暂占住，
  // 一次写不进去不代表失败，重试即可（每次写整文件，不会留半截状态）。
  let lastErr;
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    try {
      fs.writeFileSync(file, text, 'utf8');
      return;
    } catch (err) {
      lastErr = err;
      const until = Date.now() + 400;   // 同步退避
      while (Date.now() < until) { /* spin */ }
    }
  }
  throw new Error(`写入 ${file} 失败（已重试 8 次）：${lastErr?.message ?? lastErr}`);
};

const findNode = (node, name) => {
  if (node.name === name) return node;
  for (const c of node.children ?? []) {
    const hit = findNode(c, name);
    if (hit) return hit;
  }
  return null;
};

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '_').replace(/^_+|_+$/g, '');

// ── 节点 id 规则：树节点 tree_go_<slug>；池节点 k_go_<slug>；机制内部 k_go_<mech>_<slug> ──
const treeIdOf = (name) => `tree_go_${slug(name)}`;

/**
 * 既有节点 id 别名。泛型 / 版本策略 是本批之前就在池里的节点（id 为 k_go_generic /
 * k_go_versioning），本批把它们挂回树上。若让 poolIdOf 按名字重新生成，会得到
 * k_go_泛型 / k_go_版本策略 —— 于是**同一份内容出现两个节点**，且原节点变成孤儿。
 * 所以凡是"既有节点回归树"的条目都必须在这里显式绑定回原 id。
 */
const ID_ALIAS = { 泛型: 'k_go_generic', 版本策略: 'k_go_versioning' };

const poolIdOf = (name) => ID_ALIAS[name] ?? `k_go_${slug(name)}`;

/** 标签键序固定 id,label,content（data-hygiene-check 会核） */
const tab = (id, label, content, tags = ['go']) => ({ id, label, content, tags });

const createdNodes = [];
const createdEdges = [];

/** 建/取池节点。已有则只补内容，不覆盖已有正文（沿用上一版的融合语义）。 */
const upsert = (id, label, { kind = 'concept', role, root, tabs = [], extra = {} } = {}) => {
  const hit = pool[id];
  if (hit) {
    const card = hit.card ?? (hit.card = { nodeId: id, title: label, tabs: [] });
    if (root && !card.rootContent) card.rootContent = root;
    card.tabs ??= [];
    for (const t of tabs) {
      const dup = card.tabs.find((x) => x.id === t.id);
      if (dup) dup.content = [dup.content, t.content].filter(Boolean).join('\n\n');
      else card.tabs.push(t);
    }
    if (kind) hit.kind = kind;
    if (role) hit.role = role;
    Object.assign(hit, extra);
    return hit;
  }
  pool[id] = {
    id,
    label,
    kind,
    ...(role ? { role } : {}),
    tags: extra.tags ?? ['go', label],
    ...extra,
    card: { nodeId: id, title: label, rootContent: root ?? '', tabs },
  };
  createdNodes.push(id);
  return pool[id];
};

const addEdge = (id, source, target, type, label, relationKind) => {
  if (!pool[source] || !pool[target]) {
    problems.push(`边 ${id} 悬空：${source} → ${target}`);
    return null;
  }
  const hit = edges.find((e) => e.id === id);
  const payload = { id, source, target, type, label, dimensions: ['go'], relationKind };
  if (hit) { Object.assign(hit, payload); return hit; }
  edges.push(payload);
  createdEdges.push(id);
  return payload;
};

const problems = [];
const notes = [];

// ══ 1. 目录树（清单原文，⟐ = 机制节点）══
// kind: 'm' = 机制根；null = 普通分支（分支本身也是节点，与既有结构一致）
const TREE_SPEC = {
  声明: {
    变量: null, 常量: null, 零值: null, 空白标识符: null, 作用域: null, 块: null,
  },
  类型: {
    布尔: null, 整型: null, 浮点型: null, 复数: null, 字符串: null, 数组: null,
    切片: { 切片扩容: 'm' },
    Map: null,
    channel: { 'channel 收发': 'm' },
    结构体: null, 指针: null, 函数类型: null, 接口: null,
    类型定义: null, 类型别名: null,
    类型转换: null,
    类型参数: { 泛型: null },
  },
  表达式: {
    操作数: null, 复合字面量: null, 选择子: null, 索引: null, 切片表达式: null,
    类型断言: null, 函数调用: null, 运算符: null, 优先级: null,
  },
  语句: {
    赋值: null, 发送语句: null, 自增自减: null, if: null, for: null, range: null,
    switch: null, select: null, goto: null, 标签: null, break: null, continue: null,
    fallthrough: null, return: null,
    defer: { 'defer 执行': 'm' },
    go: { 'GMP 调度': 'm' },
  },
  函数: {
    函数声明: null, 可变参数: null, 闭包: null, 方法: null, 方法集: null, init: null, main: null,
  },
  内建: { 内建函数: null, 内建类型: null, 内建常量: null },
  错误: { error: null, 错误包装: null, 哨兵错误: null, panic: null, recover: null },
  包: { 包声明: null, 导入: null, 可见性: null, 初始化顺序: null, 模块: { 版本策略: null } },
  垃圾回收: 'm',
  逃逸分析: 'm',
  内存模型: 'm',
  标准库: {
    fmt: null, strings: null, strconv: null, bytes: null, unicode: null, io: null,
    bufio: null, os: null, path: null, filepath: null, time: null, sort: null,
    math: null, regexp: null, log: null, net: null, http: null, encoding: null,
    json: null, xml: null,
    sync: { 'Mutex 加锁': 'm' },
    atomic: null, context: null, errors: null, reflect: null, unsafe: null, testing: null,
  },
  工具链: {
    'go build': null, 'go run': null, 'go test': null, 'go vet': null, 'go fmt': null,
    'go mod': null, 构建标签: null, 交叉编译: null, cgo: null,
  },
};

/** 正文来源：优先搬运既有节点（保住上一版解释与《Go 语言规范》原文），其余新写 */
const CARRY = {
  变量: 'k_go_basic_variable', 常量: 'k_go_basic_const', 零值: 'k_go_basic_zero_value',
  作用域: 'k_go_basic_scope', 字符串: 'k_go_basic_string', 闭包: 'k_go_basic_closure',
  defer: 'k_go_keyword_defer', 方法: 'k_go_method', 方法集: 'k_go_method_set',
  类型断言: 'k_go_type_assertion', error: 'k_go_error', panic: 'k_go_panic', recover: 'k_go_recover',
  channel: 'k_go_channel', sync: 'k_go_sync', 'Mutex 加锁': 'k_go_sync_mutex', atomic: 'k_go_sync_map',
  'GMP 调度': 'k_go_gmp', 垃圾回收: 'k_go_gc', 逃逸分析: 'k_go_escape_analysis',
  类型参数: 'k_go_generic', reflect: 'k_go_reflect', unsafe: 'k_go_unsafe',
  包声明: 'k_go_package_concept', 导入: 'k_go_keyword_import', 模块: 'k_go_module',
  泛型: 'k_go_generic', 版本策略: 'k_go_versioning',
  testing: 'k_go_test_concept', 可变参数: 'k_go_keyword_func', 函数类型: 'k_go_keyword_func',
  切片: 'k_1787766807759_ukiucr', 数组: 'k_1787766796342_u5bioh', Map: 'k_1787766817113_4tn276',
  接口: 'k_1787724045886_9ac7md', 指针: 'k_1787766833800_7n22lh', context: 'k_1790530991151_dymbkb',
  'go build': 'k_1790312788464_2hm2tn', 'go test': 'k_1790312788464_dn2e88',
  'go fmt': 'k_1790312788464_vncpx3', 'go vet': 'k_1790312788464_d7615k',
  'go mod': 'k_1790312788464_7sm93s', 'go run': 'k_1790312788464_ddsn6c',
};

/** 新写正文（清单新增、此前无内容的节点） */
const AUTHORED = {
  空白标识符: '`_` 是匿名变量：声明但不使用，值被丢弃且不分配存储。常用于忽略返回值或 for range 中不需要的 key。',
  块: '花括号 `{ }` 界定的代码块。if/for/switch 的花括号是隐式块；变量作用域限于所在块，块结束即失效。',
  布尔: '`bool` 类型，取值为 `true` / `false`，零值为 `false`。不接受其他类型隐式转换。',
  整型: '无符号 uint8/16/32/64 与有符号 int8/16/32/64/rune，另有 `int`（平台字长）与 `uint`/`uintptr`。`rune` 是 int32 的别名，表示 Unicode 码点。',
  浮点型: '`float32` / `float64`，零值 0。字面量默认推导为 float64。除法 `/` 对整数是整除，对浮点是真除。',
  复数: '`complex64` / `complex128`，实部虚部各占一半。字面量写作 `3 + 4i`，需用 `real()` / `imag()` 取分量。',
  数组: '长度是类型的一部分（`[3]int` 与 `[4]int` 是不同类型），赋值拷贝全部元素，是值类型。作为函数参数会拷贝整个数组，除非传切片。',
  类型定义: '`type A B` 定义一个**新类型**，拥有独立方法集与底层类型。与 B 之间需显式转换。新类型是给基本类型加方法的唯一途径。',
  类型别名: '`type A = B`（带 `=`）是别名，A 与 B 完全等同，可互相赋值、方法集相同。用于渐进式重构：先加别名，再迁移调用方，最后删除旧名。',
  类型转换: '显式转换写作 `T(v)`。数值类型间可互转（可能截断）；字符串与 `[]byte`/`[]rune` 互转；接口与具体类型之间用类型断言而非转换。',
  操作数: '表达式求值的基本单元：标识符、字面量、函数调用、括号表达式、复合字面量、下标/切片/选择子等。',
  复合字面量: '用 `Type{field: value}` 一次构造复合类型。结构体可省略类型名（`{...}`），数组/切片/Map 的元素需按顺序或键给出。`&T{...}` 构造并取地址。',
  选择子: '`x.f` 读字段。指针会自动解引用（`p.f` ≡ `(*p).f`）。嵌入字段的选择子可逐层省略（`x.f` 实际是 `x.emb.f`）。',
  索引: '`a[i]` 对数组/切片取第 i 个元素、对 map 取键值、对字符串取第 i 个**字节**。map 索引不存在时返回零值，用 `v, ok := m[k]` 判存在。',
  切片表达式: '`a[low:high]` 与三索引 `a[low:high:max]`。切片是引用视图，共享底层数组；三索引形式限制 cap，避免 append 意外写穿到别人的数据。',
  函数调用: '`f(args)`。Go 的函数调用是语句（丢弃返回值合法）。多返回值可作为多参数函数的实参直接展开；部分接收需用 `_` 占位。',
  运算符: '算术 + - * / %、比较 == != < <= > >=、逻辑 && || !（短路）、位运算 & | ^ << >> &^、赋值类 = += -= *= /= %= &= |= ^= <<= >>=。',
  优先级: '5 级：* / % << >> & &^；+ - | ^；== != < <= > >=；&&；||。同级二元运算左结合，`<<` 优先级高于 `&`。',
  赋值: '`=` 是赋值不是相等。多变量赋值 `a, b = b, a` 可交换；`x := 1` 是短声明（仅函数内、至少一个新变量）。先求值右值再赋给左值。',
  发送语句: '`ch <- v` 把值发送到 channel。无缓冲 channel 阻塞到有接收者、有缓冲阻塞到有空位。向已关闭 channel 发送 panic；向 nil channel 发送永久阻塞。',
  自增自减: '`++` / `--` 是**语句**不是表达式：不能用在返回值、函数参数或数组下标里。这是 Go 与 C 的关键差异。',
  if: '`if [init;] cond { } else if { } else { }`，可带初始化语句。条件必须是布尔值（无「非零为真」）。`else` 前的 `}` 必须同行。',
  for: '三种形式：`for cond { }`（相当于 while）、`for init; cond; post { }`、`for range x { }`。`for { }` 是死循环，靠 break/return 退出。',
  range: '`for k, v := range x`。数组/切片得索引与值，map 只得 key（顺序随机），字符串得字节索引与 rune，channel 得值直到关闭。只接收一个值时忽略另一个。',
  switch: '`switch [init;] [tag] { case a, b: ... default: ... }`。Go 的 switch 默认不贯穿（不需 break），`fallthrough` 显式贯穿到下一个 case 主体。',
  select: '在多个 channel 通信操作上等待，选一个已就绪的 case 执行；全未就绪则阻塞。有 `default` 时非阻塞。涉及 nil channel 的 case 永久不就绪。',
  goto: '无条件跳转到**同一函数内**的标签。不能跳进块、不能跳过变量声明、不能跳进其他函数。合法用途主要是提前跳出深层嵌套。',
  标签: '`label:` 为 goto 与 break/continue 提供跳转目标。`break label` / `continue label` 可跳出或继续多层循环。',
  break: '跳出当前最内层的 for/switch/select；带标签时可跳出指定层。break 之后不执行，但 defer 仍会执行。',
  continue: '开始下一次循环迭代，跳过本次剩余语句（defer 仍执行）。带标签时可跳到外层循环的下一轮。',
  fallthrough: '在 switch 的 case 中显式贯穿到**下一个 case 的主体**（不判断条件）。每个 case 只能写一次，且必须是最后一个非空语句。',
  return: '返回函数。有具名返回值时可在 defer 中修改返回值——这是 defer 唯一能改变函数结果的用法。裸 return 只在有具名返回值时合法。',
  go: '`go f()` 启动新 goroutine 并**立即返回**，不等待 f 执行。f 的参数在启动时求值并拷贝，因此不能用它改原变量。',
  函数声明: '`func f(a, b int) (int, error) { }`。函数是一等值（可赋值、传参、返回）。多返回值可展开为实参。函数不能重载，也没有默认参数。',
  init: '`func init()` 特殊函数：包级变量初始化完成后自动调用，同包内按文件名顺序执行，可声明多次。用于校验与预热，签名固定无参无返回。',
  main: '`package main` 的入口 `func main()`。程序从 main 开始；main 返回则整个程序结束，**不会等待其他 goroutine**。',
  内建函数: '`len/cap/append/copy/delete/make/new/panic/recover/print/println/complex/real/imag/close/min/max/clear`。语言内建，不属于任何包，不能被覆盖。',
  内建类型: '`bool/byte/complex64/complex128/error/float32/float64/int/int8…/rune/string/uint…/uintptr/any/comparable` 及其别名。',
  内建常量: '`true` / `false` / `iota`。`iota` 是常量块内的行计数器，从 0 开始并继承上一行表达式。',
  错误包装: '`fmt.Errorf("...: %w", err)` 建立 Unwrap 链，调用方用 `errors.Is` / `errors.As` 沿链查找。用 `%v` 只格式化不留链。',
  哨兵错误: '预导出的包级错误值（如 `io.EOF`），用 `errors.Is(err, io.EOF)` 判定。包装过的错误也能命中（errors.Is 沿 Unwrap 链比对）。',
  内存模型: '规定 goroutine 内的操作按程序顺序发生；跨 goroutine 的同步靠 happens-before 关系建立（channel 收发、sync 包操作、原子操作）。没有同步就没有顺序保证，即数据竞争。',
  fmt: '格式化 I/O。`fmt.Printf` 写 stdout，`Fprintf` 写 writer，`Sprintf` 返回字符串。`%v/%+v/%#v`、`%T`、`%q` 最常用。',
  strings: '`Contains/HasPrefix/Split/Join/Replace/TrimSpace/Builder/Reader/Count`。大量拼接用 `strings.Builder` 避免 O(n²)。',
  strconv: '`Atoi/ParseInt/ParseFloat` 与 `Itoa/FormatInt`。`ParseXxx` 语法解析返回 error，`Itoa/FormatXxx` 是格式化。',
  bytes: '与 strings 同构但操作 `[]byte`：`Buffer`（可写缓冲，高效拼接与读取）、`Equal/Contains/Join/Split`。',
  unicode: 'Unicode 支持：`IsLetter/IsDigit/IsSpace/IsUpper/IsLower`、大小写转换、编码转换（UTF-8/16/32）。',
  io: '流式 I/O 基础接口：`Reader`（Read）/ `Writer`（Write）/ `ReadWriter`/`Closer`。`io.Copy` 会用 `WriterTo`/`ReaderFrom` 优化，`io.ReadAll` 读全部。',
  bufio: '带缓冲 I/O：`NewReader/NewWriter/NewScanner`。`Scanner` 按行/分隔符扫描，替代 `bufio.ReadString`，默认 64KB 行上限。',
  os: '操作系统接口：文件（`Open/Create/ReadFile/WriteFile`）、目录（`ReadDir/MkdirAll`）、进程（`Exit/Getenv/Args`）。',
  path: '**用 `/` 分隔**的路径工具（不碰文件系统）：`Join/Dir/Base/Ext/Clean`。处理 URL 路径用它，处理磁盘路径用 filepath。',
  filepath: '按当前 OS 分隔符的路径工具：`Join/Abs/Rel/Walk/Glob`，自动处理 Windows 与 POSIX 差异。',
  time: '`Now/Since/After/Until/NewTimer/NewTicker/Format/Parse/Location`。`time.After` 在 select 里是惯用超时写法；`Ticker` 需 `Stop` 防泄漏。',
  sort: '`sort.Slice`（任意切片）、`sort.Ints`（基本类型）、`sort.SliceStable`（稳定排序）、`sort.Search`（二分定位）。',
  math: '浮点函数 `Sqrt/Pow/Abs/Floor/Ceil/Log/Exp/Max/Min`，以及 `MaxInt`/`MinInt` 等位宽常量（Go 1.17+）。',
  regexp: '`MustCompile`（编译失败 panic，初始化用）/ `Compile`（返回 error）/ `MatchString/FindString/ReplaceAllString`。RE2 语法保证线性时间、无回溯。',
  log: '`log.Printf/Println/Fatal/Panic`，`New(w, prefix, flag)` 定制。`Fatal` 会 `os.Exit(1)`，`Panic` 会 panic。',
  net: '网络 I/O：`Dial/Listen`、`Conn.Read/Write`、地址解析（`ResolveTCPAddr`）、IP 处理。`http.Server` 建在它之上。',
  http: '`http.Get/Post`、`Client`（可设超时与 Transport）、`Server` + `Handler`、`ServeMux` 路由、`Request/Response`。生产应设 `ReadHeaderTimeout`。',
  encoding: '编解码器父包，`json`、`xml`、`base64`、`csv`、`gob` 等都在其下。',
  json: '`Marshal/Unmarshal`、`Decoder/Encoder`（流式）。`Struct` 标签控制字段名与 `omitempty`。**`Unmarshal` 忽略未知字段**，且大小写不敏感匹配。',
  xml: '`Marshal/Unmarshal`、`Decoder`（流式 + Token 遍历）。`XMLName`/`XMLAttr` 结构标签支持元素与属性。',
  errors: '`New/Is/As/Join/Unwrap`。`Is` 比对哨兵值，`As` 按类型提取并赋值目标指针，`Join` 合并多错误（Go 1.20+）。',
  构建标签: '`//go:build linux && amd64` 编译约束，决定文件在哪些平台参与构建。旧式 `// +build` 已弃用。文件名后缀（`_linux.go`、`_amd64.go`、`_test.go`）是等价的隐式标签。',
  交叉编译: '`GOOS=linux GOARCH=arm64 go build` 直接产出目标平台二进制。纯 Go 代码无需 C 交叉工具链；涉及 cgo 时需对应平台的交叉编译器。',
  cgo: '在 Go 中调用 C 代码。用 `import "C"` 配合 C 头文件，代价是失去跨平台可移植性与内存安全保证，并会禁用部分 Go 优化。性能关键或必须复用 C 库时才用。',
};

/**
 * 内容覆写：这些条目不能沿用 CARRY —— 它们的 CARRY 源与另一个节点是同一个（泛型），
 * 照搬会让父子两个节点正文一字不差。子节点写自己的内容，父节点（泛型）保留规范原文。
 */
const CONTENT_OVERRIDE = {
  类型参数: '泛型语法里的类型占位符（`func Map[T, U any](s []T, f func(T) U) []U` 中的 T/U）。' +
    '约束写法三种：`any`（无约束）、`interface{ M() }`（仅约束方法集）、`~int | ~float64`（按底层类型约束，`~` 是近似前缀）。' +
    '类型实参在多数调用点可由编译器推断；类型参数必须在函数/类型声明处具名，不能在函数体内引入。',
};



const goNode = findNode(tree, 'go');
if (!goNode) throw new Error('目录树里找不到 go 节点');

/** 递归建树 */
const buildTree = (name, spec, parent) => {
  const id = treeIdOf(name);
  const isMechanism = spec === 'm';
  const poolId = poolIdOf(name);

  // 正文：先搬运既有节点（含规范原文），否则用新写文案
  const override = CONTENT_OVERRIDE[name];
  const src = pool[CARRY[name]];
  const root = override ?? (src ? pool[CARRY[name]].card?.rootContent : AUTHORED[name]);
  const tabs = override ? [] : (src ? (pool[CARRY[name]].card?.tabs ?? []) : []);

  upsert(poolId, name, {
    kind: isMechanism ? 'mechanism' : 'concept',
    role: isMechanism ? 'mechanism' : undefined,
    root: root ?? '',
    tabs,
    extra: { tags: [name, 'go'] },
  });
  // upsert 只在 rootContent 为空时才写入；覆写条目必须强制落盘，
  // 否则第二次跑脚本会一直留着上一轮 carry 过来的重复正文。
  if (override) {
    pool[poolId].card.rootContent = override;
    pool[poolId].card.tabs = [];
  }

  let entry = (parent.children ??= []).find((c) => c.name === name);
  if (!entry) entry = { id, name, nodeRef: poolId, children: [] };
  else { entry.id = id; entry.nodeRef = poolId; entry.children ??= []; }
  parent.children = parent.children.filter((c, i) => c === entry || parent.children.indexOf(c) === i);
  if (parent.children.indexOf(entry) === -1) parent.children.push(entry);

  if (spec && typeof spec === 'object') {
    for (const [childName, childSpec] of Object.entries(spec)) buildTree(childName, childSpec, entry);
  }
};


// 先清空 go 的子树结构（节点保留在池里，避免销毁既有内容），再按清单重建
const removedTreeNodes = [];
const stripTree = (node) => {
  for (const c of node.children ?? []) {
    removedTreeNodes.push(`${node.name}/${c.name}`);
    stripTree(c);
  }
  node.children = [];
};
notes.push(`清空 go 原有子树结构：${removedTreeNodes.length} 个树节点（池节点保留）`);
stripTree(goNode);

for (const [name, spec] of Object.entries(TREE_SPEC)) {
  buildTree(name, spec, goNode);
}

// ══ 2. 25 个关键字：不挂树、rootContent 留空，仅作为搜索入口 ══
// 清单要求「仅通过 related 边指向实际概念」——正文清空，内容由概念节点承载。
const KEYWORD_TARGET = {
  chan: 'channel', go: 'go', select: 'select', defer: 'defer', func: '函数声明',
  struct: '结构体', interface: '接口', map: 'Map', var: '变量', const: '常量',
  type: '类型定义', range: 'range', return: 'return', if: 'if', for: 'for',
  switch: 'switch', case: 'switch', default: 'switch', else: 'if', break: 'break',
  continue: 'continue', fallthrough: 'fallthrough', goto: 'goto', import: '导入',
  package: '包声明',
};
const kwCleared = [];
for (const [kw, targetName] of Object.entries(KEYWORD_TARGET)) {
  const id = `k_go_keyword_${kw}`;
  const node = upsert(id, kw, { kind: 'concept', extra: { tags: [kw, 'go', '关键字'] } });
  // 显式豁免：空壳。抹掉上一版填进去的正文（那些内容在概念节点里已有更完整版本）
  if ((node.card.rootContent || '').trim() || (node.card.tabs || []).length) {
    node.card.rootContent = '';
    node.card.tabs = [];
    kwCleared.push(kw);
  }
  addEdge(`edge_go_kw_${kw}`, id, poolIdOf(targetName), 'related', '关键字 → 概念', 'related');
}
notes.push(`关键字空壳化（清空上一版正文）：${kwCleared.length} 个`);

// 不在清单 25 个之列的历史关键字节点：上一轮按 33 个拆过，本次清单只要 25 个。
// 多出来的 k_go_keyword_string / _slice 既不在清单里，又**带正文**（违反「关键字全空壳」
// 的约定），而 字符串 / 切片 概念节点已承载规范原文，故一并删除。
const KEYWORD_EXTRA_REMOVED = [];
for (const id of Object.keys(pool)) {
  if (!id.startsWith('k_go_keyword_')) continue;
  if (KEYWORD_TARGET[id.replace('k_go_keyword_', '')]) continue;
  delete pool[id];
  KEYWORD_EXTRA_REMOVED.push(id);
}
if (KEYWORD_EXTRA_REMOVED.length) {
  for (let i = edges.length - 1; i >= 0; i -= 1) {
    if (KEYWORD_EXTRA_REMOVED.includes(edges[i].source) || KEYWORD_EXTRA_REMOVED.includes(edges[i].target)) edges.splice(i, 1);
  }
  notes.push(`删除清单外的历史关键字节点：${KEYWORD_EXTRA_REMOVED.join(', ')}`);
}

// ══ 3. 机制节点：真实 mechanismSpec + 配套节点（卸树留池）══
/**
 * 机制内部节点按 CONSTITUTION §2.5「卸树留池」：进 node-pool，不进目录树。
 * 校验要求（validateMechanismSpec）：trigger/participant/state/outcome 非空、state ≥ 2、
 * transition 边非空、引用节点必须存在、转移边须 state-transition/causality、约束边须 constraint。
 */
const MECHANISMS = {
  切片扩容: {
    phenomenon: 'append 超出容量时自动分配更大底层数组',
    triggers: ['append 超出 cap'],
    participants: ['旧底层数组', '新底层数组', 'runtime.growslice'],
    states: ['共享', '独立'],
    transitions: [['未触发扩容', '共享', '写入共享数组'], ['触发扩容', '独立', '分配新数组并拷贝']],
    constraints: ['扩容阈值 1024 是硬编码'],
    outcomes: ['新切片拥有独立底层数组'],
    failures: ['内存不足导致 OOM panic'],
    trigger: 'append(s, v...) 且 len(s)+len(v) > cap(s)',
  },
  'channel 收发': {
    phenomenon: 'goroutine 间通过 channel 安全传输数据',
    triggers: ['发送操作', '接收操作'],
    participants: ['发送方 G', '接收方 G', 'hchan 结构体', 'sudog'],
    states: ['空', '部分填充', '满', '已关闭'],
    transitions: [['无缓冲有等待接收者', '部分填充', '栈到栈直接 memmove'], ['缓冲已满', '满', '发送方挂入 sendq'], ['close', '已关闭', '接收返回零值']],
    constraints: ['close 只能由发送方执行', 'nil channel 收发永久阻塞'],
    outcomes: ['数据送达接收方，双方恢复 runnable'],
    failures: ['向已关闭 channel 发送 panic', '重复 close panic'],
    trigger: '`ch <- v`（发送）或 `v := <-ch`（接收）',
  },
  'defer 执行': {
    phenomenon: '函数返回前按 LIFO 顺序执行延迟调用',
    triggers: ['函数正常 return', 'panic 展开'],
    participants: ['defer 栈（_defer 链表）', '命名返回值', '闭包'],
    states: ['注册', '待执行', '已执行'],
    transitions: [['注册 defer 语句', '待执行', '压入 G 的 defer 链表'], ['函数返回', '已执行', '从链表头逐个弹出']],
    constraints: ['参数在注册时求值', 'Go 1.14 起 defer 改为栈分配'],
    outcomes: ['所有 defer 执行完毕，函数返回'],
    failures: ['defer 中再次 panic 覆盖此前未 recover 的 panic'],
    trigger: '函数正常 return 或 panic 展开',
  },
  'GMP 调度': {
    phenomenon: 'N 个 goroutine 在 M 个 OS 线程上高效多路复用',
    triggers: ['goroutine 创建', 'G 阻塞', '系统调用', 'GC STW', '抢占信号'],
    participants: ['G（goroutine）', 'M（OS 线程）', 'P（逻辑处理器）', 'GRQ（全局队列）', 'sysmon', 'netpoller'],
    states: ['idle', 'runnable', 'running', 'waiting', 'dead'],
    transitions: [['本地队列取出', 'running', 'P 执行 G'], ['G 阻塞', 'waiting', 'M 与 P 解绑'], ['运行超 10ms', 'runnable', 'SIGURG 强制让出']],
    constraints: ['P 数量 = GOMAXPROCS', '本地队列最大 256 且无锁', 'M 上限 10000'],
    outcomes: ['goroutine 切换成本约几百纳秒'],
    failures: ['死锁导致 runtime panic', 'M 超 10000 触发 panic'],
    trigger: 'goroutine 创建、阻塞、唤醒、系统调用、GC STW、抢占信号',
  },
  'Mutex 加锁': {
    phenomenon: '多个 goroutine 互斥访问临界区',
    triggers: ['Lock 调用'],
    participants: ['请求锁的 G', '原子状态位 state', '信号量 sema'],
    states: ['未锁定', '正常模式', '饥饿模式'],
    transitions: [['CAS 成功', '正常模式', '直接持锁'], ['自旋失败', '正常模式', '挂入 sema 队列'], ['等待超 1ms', '饥饿模式', '严格 FIFO 排尾']],
    constraints: ['不可重入', '不可拷贝', 'Unlock 必须由持锁者执行'],
    outcomes: ['持锁 G 独占临界区并唤醒下一等待者'],
    failures: ['重入或循环等待导致死锁', 'Unlock 未持锁触发 panic'],
    trigger: '`mu.Lock()`',
  },
  垃圾回收: {
    phenomenon: '自动回收不再被引用的堆对象',
    triggers: ['堆达阈值', '两分钟无 GC', 'runtime.GC()'],
    participants: ['标记器 marker', '写屏障', 'mutator', 'GC 协调器'],
    states: ['白色', '灰色', '黑色'],
    transitions: [['标记开始', '灰色', 'root 全部标灰'], ['并发标记', '黑色', 'marker 扫完引用'], ['清除阶段', '白色', '白色对象内存归还']],
    constraints: ['STW 目标小于 500 微秒', '写屏障开销约 4-7%', '不分代'],
    outcomes: ['白色对象内存归还给分配器'],
    failures: ['标记漏标导致存活对象被误回收', 'GC 跟不上分配速率导致 OOM'],
    trigger: '堆内存达阈值（GOGC）、两分钟无 GC、runtime.GC()',
  },
  逃逸分析: {
    phenomenon: '编译期决定变量分配在栈还是堆',
    triggers: ['编译期分析'],
    participants: ['编译器', '变量'],
    states: ['栈分配', '堆分配'],
    transitions: [['判定逃逸', '堆分配', '返回/闭包捕获/存入接口/可变参数'], ['判定不逃逸', '栈分配', '函数返回即回收']],
    constraints: ['是优化行为不是语言规范', '不同 Go 版本判定可能不同'],
    outcomes: ['不逃逸走栈，逃逸交给 GC'],
    failures: ['逃逸加剧 GC 压力'],
    trigger: '编译期（`go build -gcflags="-m"` 查看）',
  },
  内存模型: {
    phenomenon: '规定跨 goroutine 的内存可见性与顺序',
    triggers: ['channel 收发', 'sync 包操作', '原子操作'],
    participants: ['goroutine', '共享变量'],
    states: ['无同步', 'happens-before 成立'],
    transitions: [['执行同步操作', 'happens-before 成立', '前序写对后续读可见'], ['未同步', '无同步', '无顺序保证即数据竞争']],
    constraints: ['同一 goroutine 内按程序顺序', '跨 goroutine 必须经同步建立顺序'],
    outcomes: ['有 happens-before 则等同于顺序执行'],
    failures: ['数据竞争导致未定义行为'],
    trigger: 'channel 收发 / sync 操作 / 原子操作',
  },
};

/** 建一个机制内部节点（卸树留池：不进目录树） */
const mechNode = (mech, suffix, label, root, kind = 'state') =>
  upsert(`k_go_${slug(mech)}_${suffix}`, label, {
    kind, root, tabs: [], extra: { tags: [label, 'go', mech] },
  }).id;

for (const [mechName, spec] of Object.entries(MECHANISMS)) {
  const mechId = poolIdOf(mechName);
  // kind 取值必须落在 KnowledgeNodeKind 枚举内（concept/entity/state/event/rule/mechanism/evidence）。
  // 沿用既有机制（如 k_1782820185793_jpet7h）的惯例：触发=event，参与者/约束=entity，状态=state。
  const triggerIds = spec.triggers.map((t) => mechNode(mechName, `trigger_${slug(t)}`, t, `触发：${t}`, 'event'));
  const participantIds = spec.participants.map((p) => mechNode(mechName, `part_${slug(p)}`, p, `参与者：${p}`, 'entity'));
  const stateIds = spec.states.map((s) => mechNode(mechName, `state_${slug(s)}`, s, `状态：${s}`, 'state'));
  const outcomeIds = spec.outcomes.map((o) => mechNode(mechName, `out_${slug(o)}`, o, `结果：${o}`, 'entity'));
  const failureIds = spec.failures.map((f) => mechNode(mechName, `fail_${slug(f)}`, f, `失败：${f}`, 'event'));

  // 转移边：from 若不是状态节点则从机制根出发；kind 必须是 state-transition
  const transitionEdgeIds = [];
  spec.transitions.forEach(([from, to, how], i) => {
    const fromId = spec.states.includes(from) ? `k_go_${slug(mechName)}_state_${slug(from)}` : mechId;
    const toId = `k_go_${slug(mechName)}_state_${slug(to)}`;
    const eid = `edge_go_${slug(mechName)}_t${i}`;
    addEdge(eid, fromId, toId, 'transitions-to', how, 'state-transition');
    transitionEdgeIds.push(eid);
  });

  // 约束节点：也是"机制声明的一部分"，必须登记进 spec，否则 validateMechanismSpec 报
  // 「constraintEdgeIds 的关系端点不在机制声明中」。归入 participantNodeIds（约束是机制
  // 的构成要素之一，语义上不属于触发/状态/结果）。
  const constraintIds = spec.constraints.map((c, i) =>
    mechNode(mechName, `con${i}`, c, `约束：${c}`, 'entity'));
  const constraintEdgeIds = [];
  spec.constraints.forEach((c, i) => {
    const eid = `edge_go_${slug(mechName)}_c${i}`;
    addEdge(eid, mechId, constraintIds[i], 'constrains', c, 'constraint');
    constraintEdgeIds.push(eid);
  });

  upsert(mechId, mechName, {
    kind: 'mechanism', role: 'mechanism', root: spec.phenomenon,
    tabs: [
      tab('trigger', '触发', spec.trigger),
      tab('participants', '参与者', spec.participants.join('、')),
      tab('states', '状态', spec.states.join(' → ')),
      tab('transitions', '转移', spec.transitions.map(([f, t, h]) => `${f} → ${t}：${h}`).join('\n')),
      tab('constraints', '约束', spec.constraints.join('；')),
      tab('outcomes', '结果', spec.outcomes.join('；')),
      tab('failures', '失败', spec.failures.join('；')),
    ],
    extra: {
      tags: [mechName, 'go', 'mechanism'],
      dimensions: ['go', 'runtime'],
      mechanismSpec: {
        phenomenonNodeId: mechId,
        triggerNodeIds: triggerIds,
        participantNodeIds: [...participantIds, ...constraintIds],
        stateNodeIds: stateIds,
        transitionEdgeIds,
        constraintEdgeIds,
        outcomeNodeIds: outcomeIds,
        failureNodeIds: failureIds,
      },
    },
  });
}

// ══ 3.5 清理上一版自造、且不在最终清单里的节点 ══
// 上一版（apply-go-content-merge.mjs）造了 51 个节点（基础语法/面向对象/错误处理/运行时/
// 进阶/工程化 等分支与 k_go_mech_* 机制卡）。最终清单没有它们，正文已 CARRY 到新节点，
// 留着就是"池里有、树上没有"的孤儿。只删这 51 个，**不碰任何改动前就存在的节点**。
const PREVIOUS_MERGE_NODES = [
  'k_go_basic_syntax', 'k_go_basic_variable', 'k_go_basic_const', 'k_go_basic_zero_value',
  'k_go_basic_scope', 'k_go_basic_conversion', 'k_go_basic_alias', 'k_go_basic_string',
  'k_go_basic_func', 'k_go_basic_closure', 'k_go_basic_defer', 'k_go_control_flow',
  'k_go_oop', 'k_go_method', 'k_go_method_set', 'k_go_empty_interface', 'k_go_type_assertion',
  'k_go_error_handling', 'k_go_error', 'k_go_panic', 'k_go_recover', 'k_go_channel',
  'k_go_data_race', 'k_go_deadlock', 'k_go_sync', 'k_go_sync_mutex', 'k_go_sync_rwmutex',
  'k_go_sync_waitgroup', 'k_go_sync_once', 'k_go_sync_pool', 'k_go_sync_map',
  'k_go_gmp', 'k_go_gc', 'k_go_escape_analysis', 'k_go_stack_heap', 'k_go_reflect',
  'k_go_generic_ext', 'k_go_unsafe', 'k_go_package_concept', 'k_go_module', 'k_go_test_concept',
  'k_go_mech_gmp', 'k_go_mech_channel', 'k_go_mech_mutex', 'k_go_mech_slice_growth',
  'k_go_mech_gc', 'k_go_mech_defer',
  'k_go_runtime', 'k_go_advanced', 'k_go_engineering',
];
const removedPool = [];
// 关键：清单里的 id 与上一版部分**同名同 id**（如 channel、error、panic、reflect、unsafe…）。
// 那些是最终清单要用的节点，不能删 —— 正文正是从它们 carry 过来的。
const specIds = new Set();
const collectSpecIds = (spec) => {
  for (const [name, child] of Object.entries(spec)) {
    specIds.add(poolIdOf(name));
    if (child && typeof child === 'object') collectSpecIds(child);
  }
};
collectSpecIds(TREE_SPEC);
for (const id of PREVIOUS_MERGE_NODES) {
  if (specIds.has(id)) { notes.push(`保留 ${id}（最终清单在用，正文已 carry）`); continue; }
  if (!pool[id]) continue;
  delete pool[id];
  removedPool.push(id);
}
// 连带删除指向它们的边（这些节点只被上一版建的边引用）
const removedEdges = edges.length;
for (let i = edges.length - 1; i >= 0; i -= 1) {
  if (removedPool.includes(edges[i].source) || removedPool.includes(edges[i].target)) edges.splice(i, 1);
}
notes.push(`清理上一版遗留节点 ${removedPool.length} 个及其边 ${removedEdges - edges.length} 条`);

// ══ 4. 关系边（清单列出的核心边）══
const RELATIONS = [
  ['切片', '数组', 'structure'], ['切片扩容', '切片', 'instance-of'],
  ['channel 收发', 'channel', 'instance-of'], ['类型断言', '接口', 'belongs-to'],
  ['类型定义', '类型别名', 'related'], ['方法', '函数声明', 'kinds'],
  ['方法集', '方法', 'belongs-to'], ['方法集', '接口', 'related'],
  ['闭包', '函数声明', 'kinds'], ['defer 执行', 'defer', 'instance-of'],
  ['GMP 调度', 'go', 'instance-of'], ['go', 'channel', 'dependency'],
  ['select', 'channel', 'dependency'], ['发送语句', 'channel', 'dependency'],
  ['错误包装', 'error', 'belongs-to'], ['哨兵错误', 'error', 'kinds'],
  ['recover', 'panic', 'related'], ['可见性', '包声明', 'belongs-to'],
  ['初始化顺序', 'init', 'related'], ['模块', '包声明', 'structure'],
  ['Mutex 加锁', 'sync', 'instance-of'], ['context', 'go', 'dependency'],
  ['垃圾回收', '逃逸分析', 'related'], ['内存模型', 'go', 'related'],
  ['reflect', '接口', 'dependency'], ['json', '结构体', 'dependency'],
  ['http', '接口', 'dependency'], ['testing', '函数声明', 'dependency'],
];
for (const [src, tgt, kind] of RELATIONS) {
  addEdge(`edge_go_rel_${slug(src)}_${slug(tgt)}`, poolIdOf(src), poolIdOf(tgt), kind, `${src} → ${tgt}`, kind);
}

// ══ 5. 自检 ══
// 5.1 机制 spec 必须自洽（与 validateMechanismSpec 同口径）
for (const [mechName] of Object.entries(MECHANISMS)) {
  const id = poolIdOf(mechName);
  const node = pool[id];
  const spec = node?.mechanismSpec;
  if (!spec) { problems.push(`${mechName} 缺少 mechanismSpec`); continue; }
  if (node.kind !== 'mechanism') problems.push(`${mechName}.kind 必须是 mechanism`);
  if (spec.phenomenonNodeId !== id) problems.push(`${mechName}.phenomenonNodeId 必须指向自身`);
  for (const key of ['triggerNodeIds', 'participantNodeIds', 'stateNodeIds', 'outcomeNodeIds']) {
    if (!spec[key]?.length) problems.push(`${mechName}.${key} 不能为空`);
  }
  if (spec.stateNodeIds.length < 2) problems.push(`${mechName} 至少需要两个状态`);
  if (!spec.transitionEdgeIds.length) problems.push(`${mechName}.transitionEdgeIds 不能为空`);
  for (const nid of [spec.phenomenonNodeId, ...spec.triggerNodeIds, ...spec.participantNodeIds,
    ...spec.stateNodeIds, ...spec.outcomeNodeIds, ...spec.failureNodeIds]) {
    if (!pool[nid]) problems.push(`${mechName} 引用不存在的节点：${nid}`);
  }
  // 状态节点的 kind 必须是 state
  for (const nid of spec.stateNodeIds) {
    if (pool[nid]?.kind !== 'state') problems.push(`${mechName} 状态节点 kind 必须是 state：${nid}`);
  }
  // 转移/约束边的**两端都必须已声明**（这条是 validateMechanismSpec 的硬规则，
  // 漏了会让整个机制投影返回 null，界面显示「当前知识不构成机制」）
  const declared = new Set([spec.phenomenonNodeId, ...spec.triggerNodeIds, ...spec.participantNodeIds,
    ...spec.stateNodeIds, ...spec.outcomeNodeIds, ...spec.failureNodeIds]);
  const edgeById = new Map(edges.map((e) => [e.id, e]));
  const checkEdges = (ids, label) => {
    for (const eid of ids) {
      const e = edgeById.get(eid);
      if (!e) { problems.push(`${mechName} ${label} 边不存在：${eid}`); continue; }
      if (!declared.has(e.source) || !declared.has(e.target)) {
        problems.push(`${mechName} ${label} 边的端点未登记进机制声明：${eid}`);
      }
    }
  };
  checkEdges(spec.transitionEdgeIds, '转移');
  checkEdges(spec.constraintEdgeIds, '约束');
  for (const eid of spec.transitionEdgeIds) {
    const e = edgeById.get(eid);
    if (e && !['state-transition', 'causality'].includes(e.relationKind)) {
      problems.push(`${mechName} 转移边 relationKind 非法：${e.relationKind}`);
    }
  }
  for (const eid of spec.constraintEdgeIds) {
    const e = edgeById.get(eid);
    if (e && e.relationKind !== 'constraint') {
      problems.push(`${mechName} 约束边 relationKind 非法：${e.relationKind}`);
    }
  }
}

// 5.2 go 子树的 nodeRef 必须存在
const checkTree = (node, path) => {
  if (node.nodeRef && !pool[node.nodeRef]) problems.push(`树节点 ${path}/${node.name} nodeRef 悬空：${node.nodeRef}`);
  for (const c of node.children ?? []) checkTree(c, `${path}/${node.name}`);
};
checkTree(goNode, '');

// 5.3 关键字必须是空壳且不在树上
const treeNodeIds = new Set();
const collectTreeIds = (n) => { if (n.id) treeNodeIds.add(n.id); (n.children ?? []).forEach(collectTreeIds); };
collectTreeIds(tree);
for (const kw of Object.keys(KEYWORD_TARGET)) {
  const node = pool[`k_go_keyword_${kw}`];
  if (!node) { problems.push(`关键字节点缺失：${kw}`); continue; }
  if ((node.card.rootContent || '').trim() || (node.card.tabs || []).length) {
    problems.push(`关键字 ${kw} 不是空壳（清单要求 rootContent 为空）`);
  }
}

// 5.4 本次新增/改动与 Go 域相关的边，两端必须存在
//     （不扫全库：仓库里 Java / key_constraint 等分支**改动前就有**悬空边，不归本次管）
const goEdgeIds = new Set(createdEdges);
for (const e of edges) {
  const touchesGo = e.source.startsWith('k_go_') || e.target.startsWith('k_go_');
  if (goEdgeIds.has(e.id) || touchesGo) {
    if (!pool[e.source] || !pool[e.target]) problems.push(`Go 域边 ${e.id} 悬空：${e.source} → ${e.target}`);
  }
}

// 5.5 kind 必须在 KnowledgeNodeKind 枚举内（枚举外的 kind 渲染层会当默认分支处理）
const VALID_KINDS = new Set(['concept', 'entity', 'state', 'event', 'rule', 'mechanism', 'evidence']);
for (const id of Object.keys(pool).filter((i) => i.startsWith('k_go_'))) {
  const kind = pool[id].kind;
  if (kind && !VALID_KINDS.has(kind)) problems.push(`节点 ${id} 的 kind 非法：${kind}`);
}
const preExistingDangling = edges.filter(
  (e) => !pool[e.source] || !pool[e.target],
).length;
if (preExistingDangling) notes.push(`另有 ${preExistingDangling} 条**改动前就存在**的悬空边（非 Go 域，未处理）`);

// 5.6 ID_ALIAS 回归节点不得被复制出「同内容双节点」
//     （k_go_generic 挂了树，就不能再冒出一个 k_go_泛型）
for (const [name, realId] of Object.entries(ID_ALIAS)) {
  const dupId = `k_go_${slug(name)}`;
  if (dupId !== realId && pool[dupId]) {
    problems.push(`别名节点 ${name} 被复制：既有 ${realId} 与新生成 ${dupId} 内容重复`);
  }
  if (!pool[realId]) problems.push(`别名节点 ${name} 的既有 id 不在池中：${realId}`);
}

if (problems.length) {
  console.error('✖ 自检未通过，拒绝写盘：');
  const seen = new Set();
  for (const p of problems) { if (!seen.has(p)) { seen.add(p); console.error('   ' + p); } }
  process.exit(1);
}

const treeNodeCount = (() => { let n = 0; const w = (x) => { n += 1; (x.children ?? []).forEach(w); }; w(goNode); return n; })();
const goPoolIds = Object.keys(pool).filter((i) => i.startsWith('k_go_'));
const mechInternals = goPoolIds.filter((i) => /_state_|_trigger_|_part_|_out_|_fail_|_con\d/.test(i));

console.log('✔ 自检通过');
for (const n of notes) console.log('  · ' + n);
console.log(`  go 子树树节点：${treeNodeCount}（清单 114 条目 + 10 分组 + go 根 = 124，加回归的 泛型/版本策略 = 125）`);
console.log(`  k_go_* 池节点：${goPoolIds.length} = 概念/机制 ${goPoolIds.length - mechInternals.length} + 机制内部 ${mechInternals.length} + 关键字空壳 25`);
console.log(`  机制节点：${Object.keys(MECHANISMS).length}，关系边：${createdEdges.length}`);

write(POOL, pool);
write(TREE, tree);
write(EDGES, edges);
console.log(dryRun ? '\n(--dry-run，未写盘)' : `\n✔ 已写入 ${dataDir}`);


