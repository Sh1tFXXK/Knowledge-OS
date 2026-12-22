/**
 * 拆分两个 JVM 章节卡节点（用户 2026-12-08 裁决）：
 *   - JVM 核心概念  k_vault_javajvm01jvm_1h8bru
 *   - JVM 排障实战  k_vault_javajvm05jvm_v8wpw8
 *
 * 这两个节点是「整章卡片」而不是原子概念，内容本应属于既有原子节点。
 * 本脚本把每节正文并入对应原子节点，然后：
 *   tree-data        → 从 jvm 宿主摘除 2 个叶子（保留其余 18 个子原顺序）
 *   knowledge-edges  → 按**精确 id** 删除 2 条 treebind 边
 *   node-pool        → 删除 2 个实体（内容已全部并入目标，无知识丢失）
 *   node-index       → 删除 2 条索引
 *   concept-blocks   → 删除 2 个 block 及其 2 条连边
 *
 * 映射（来源章节 → 目标原子节点）：
 *   A1 JDK/JRE/JVM 关系      → k_jvm_jdk_jre（目标已逐字覆盖，无需追加）
 *   A2 运行时数据区总览      → k_1782794616728_i5obct.rootContent
 *   A3 对象创建流程          → asplit_obj_trigger_new.rootContent
 *   A4 判断对象是否已死      → k_atom_reachability.def / k_1783171290294_ib0kwi.def
 *   A5 Class 文件            → k_java_class_bytes.def
 *   B1 CPU 占用过高排查      → k_1783173221009_ygz927.def
 *   B2 OOM 异常排查          → k_1786353277269_msn0ma9et.rootContent
 *   B3 常用工具清单          → k_1783173221009_ygz927.def
 *   B4 溢出 vs 泄漏          → k_1786353277269_msn0ma9et.rootContent 已覆盖，无需追加
 *   B5 什么情况不一定是泄漏  → k_jvm_mem_leak.def
 *   B6 四种引用              → 四条原子 k_atom_{strong,soft,weak,phantom}_ref.def
 *   B7 面试回答模板          → k_1783173221009_ygz927.def
 *
 * 用法：
 *   node scripts/apply-split-jvm-vault-chapters.mjs           # 预检（不写 data）
 *   node scripts/apply-split-jvm-vault-chapters.mjs --apply   # 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'

const SOURCES = [
  { id: 'k_vault_javajvm01jvm_1h8bru', treeId: 'tree_vault_javajvm01jvm_1h8bru', label: 'JVM 核心概念' },
  { id: 'k_vault_javajvm05jvm_v8wpw8', treeId: 'tree_vault_javajvm05jvm_v8wpw8', label: 'JVM 排障实战' },
]
const HOST_TREE_ID = 'tree_1782749694516_2ntoss'
const HOST_EXPECTED_CHILDREN_BEFORE = 20
const HOST_EXPECTED_CHILDREN_AFTER = 18

const BLOCK_IDS = [
  'java_k_vault_javajvm01jvm_1h8bru',
  'java_k_vault_javajvm05jvm_v8wpw8',
]
const EDGE_IDS = [
  'treebind:tree_1782749694516_2ntoss:tree_vault_javajvm01jvm_1h8bru',
  'treebind:tree_1782749694516_2ntoss:tree_vault_javajvm05jvm_v8wpw8',
]

const FILES = ['tree-data.json', 'node-pool.json', 'node-index.json', 'concept-blocks.json', 'knowledge-edges.json']

// ══════════════════════════════════════════════════════════════════════
// 合并正文（逐行数组，避免模板字符串里的反引号转义噪音）
// ══════════════════════════════════════════════════════════════════════
const A2 = [
  '## 运行时数据区总览（补充）',
  '',
  '| 区域 | 是否线程共享 | 作用 | 常见问题 |',
  '| --- | --- | --- | --- |',
  '| 堆 | 是 | 存放对象实例和数组 | `Java heap space` |',
  '| 方法区 | 是 | 类信息、常量、静态变量、JIT 代码 | 早期是 `PermGen space`，现在是 `Metaspace` |',
  '| 虚拟机栈 | 否 | 栈帧、局部变量表、操作数栈 | `StackOverflowError` |',
  '| 本地方法栈 | 否 | 服务于 native 方法 | 本地调用问题 |',
  '| 程序计数器 | 否 | 当前线程字节码执行位置 | 几乎不会 OOM |',
  '',
  '```mermaid',
  'flowchart TB',
  '    subgraph Shared[线程共享]',
  '        MA[方法区]',
  '        HEAP[堆]',
  '    end',
  '',
  '    subgraph Private[线程私有]',
  '        PC[程序计数器]',
  '        VM[虚拟机栈]',
  '        NATIVE[本地方法栈]',
  '    end',
  '```',
].join('\n')

const A3 = [
  '## 完整对象创建流程',
  '',
  '```mermaid',
  'flowchart LR',
  '    A[new 指令] --> B{类是否已加载?}',
  '    B -- 否 --> C[触发类加载]',
  '    B -- 是 --> D[分配内存]',
  '    C --> D',
  '    D --> E[内存置零]',
  '    E --> F[设置对象头]',
  '    F --> G["执行 <init>"]',
  '    G --> H[对象可用]',
  '```',
  '',
  '### 面试回答模板',
  '',
  '1. 遇到 `new` 指令，先检查对应类是否已被加载、解析和初始化。',
  '2. 类已加载后，在堆中为对象分配内存。',
  '3. 分配方式通常有两种：`指针碰撞` 和 `空闲列表`。',
  '4. 分配后将对象实例空间初始化为零值。',
  '5. 设置对象头，比如哈希码、GC 分代年龄、锁标志位等。',
  '6. 最后执行构造方法，对象才算真正创建完成。',
  '',
  '### 指针碰撞 vs 空闲列表',
  '',
  '| 方式 | 适用场景 | 特点 |',
  '| --- | --- | --- |',
  '| 指针碰撞 | 内存规整 | 通过移动分界指针完成分配，效率高 |',
  '| 空闲列表 | 内存不规整 | 维护可用内存列表，分配更灵活 |',
].join('\n')

const A4_REACH = [
  '补充：判断对象是否已死',
  '',
  '- 引用计数法：实现简单，但无法解决循环引用。',
  '- 可达性分析法：从 GC Roots 出发，不可达对象才可能被回收。',
  '- 结论：现代 JVM 主要使用 `可达性分析`。',
].join('\n')

const A4_RC = [
  '局限：实现简单，但无法解决循环引用，因此现代 JVM 主要使用可达性分析。',
].join('\n')

const A5 = [
  'Class 文件本质：',
  '',
  '- 一组以 `8` 位字节为基础单位的二进制流。',
  '- 采用伪结构存储，只有两类数据类型：',
  '- `无符号数`：`u1`、`u2`、`u4`、`u8`',
  '- `表`：由多个无符号数或其他表构成的复合结构。',
].join('\n')

const B1 = [
  '## CPU 占用过高排查',
  '',
  '1. 用 `top` 或系统监控找到 CPU 高的进程 PID。',
  '2. 用 `top -H -p <pid>` 找到占用 CPU 高的线程。',
  '3. 用 `jstack <pid>` 导出线程栈。',
  '4. 结合线程 ID 定位热点线程对应的代码位置。',
  '',
  '```mermaid',
  'flowchart TD',
  '    A[CPU 飙高] --> B[定位 Java 进程 PID]',
  '    B --> C[定位高 CPU 线程]',
  '    C --> D[jstack 导出线程栈]',
  '    D --> E[定位死循环/锁竞争/频繁 GC]',
  '```',
].join('\n')

const B2 = [
  '## JVM OOM 排查',
  '',
  '### 常见类型',
  '',
  '| 错误 | 含义 |',
  '| --- | --- |',
  '| `Java heap space` | 堆内存不足 |',
  '| `StackOverflowError` | 栈深度过深 |',
  '| `PermGen space` | 旧版本永久代不足 |',
  '| `Metaspace` | 元空间不足 |',
  '',
  '### 排查步骤',
  '',
  '1. 查看系统状态，确认是否为单机资源瓶颈。',
  '2. 用 `ps`、`jps` 等找到 Java 进程。',
  '3. 用 `jstat -gcutil <pid> interval` 看 GC 状态。',
  '4. 用 `jmap -histo:live <pid>` 看对象分布。',
  '5. 必要时执行 `jmap -dump:format=b,file=<file> <pid>` 导出堆转储。',
  '6. 用 MAT 等工具分析大对象、引用链和泄漏点。',
].join('\n')

const B3 = [
  '## 常用工具清单',
  '',
  '| 工具 | 作用 | 示例 |',
  '| --- | --- | --- |',
  '| `jps` | 查看 Java 进程 | `jps` |',
  '| `jinfo` | 查看 JVM 参数 | `jinfo <pid>` |',
  '| `jstat` | 看 GC 统计信息 | `jstat -gc 123 250 20` |',
  '| `jstack` | 导出线程栈 | `jstack <pid>` |',
  '| `jmap` | 看堆、导出 dump | `jmap -histo <pid>` |',
].join('\n')

const B5 = [
  '## 什么情况不一定是内存泄漏',
  '',
  '- 方法里创建了很大的对象。',
  '- 存在正常业务上的大集合缓存。',
  '- 生命周期合理的全局变量持有对象。',
  '',
  '判断标准不是「对象大不大」，而是「对象是否还应该被引用」。',
  '',
  '补充：内存泄漏长期累积，常常最终导致 OOM。',
].join('\n')

const B6 = {
  strong: '补充：默认引用类型；只要强引用存在，通常不会回收。',
  soft: '补充：内存不足前可保留，内存紧张时回收。',
  weak: '补充：生命周期更短，下一次 GC 即可能回收。',
  phantom: '补充：几乎不影响对象生命周期，主要用于跟踪回收事件。',
}

const B7 = [
  '## 排障回答模板',
  '',
  '被问「线上 JVM 问题怎么排查」时：',
  '',
  '1. 先确认现象，是 CPU 高、频繁 GC、还是 OOM。',
  '2. 再用 `jps/jstat/jstack/jmap` 拿证据。',
  '3. 然后从线程、对象分布、GC 行为三条线定位原因。',
  '4. 最后结合代码、参数、收集器做修复和验证。',
].join('\n')

// ══════════════════════════════════════════════════════════════════════
// 基础设施
// ══════════════════════════════════════════════════════════════════════
const rd = (f) => fs.readFileSync(path.join(DATA, f), 'utf8')
const rdJson = (f) => JSON.parse(rd(f))
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex')
const clone = (x) => JSON.parse(JSON.stringify(x))
const hasTrailingNewline = (s) => s.endsWith('\n')

function writeJsonKeepFormat(abs, value, trailingNewline) {
  const text = JSON.stringify(value, null, 2) + (trailingNewline ? '\n' : '')
  const tmp = abs + '.tmp-' + process.pid + '-' + Date.now()
  fs.writeFileSync(tmp, text, 'utf8')
  try {
    fs.renameSync(tmp, abs)
  } catch {
    fs.writeFileSync(abs, text, 'utf8')
    try { fs.unlinkSync(tmp) } catch { /* noop */ }
  }
}

const walk = (root, visit) => {
  const rec = (n, parent) => {
    visit(n, parent)
    for (const c of n.children || []) rec(c, n)
  }
  rec(root, null)
}
const findTreeById = (root, id) => {
  let hit = null
  walk(root, (n, parent) => { if (n.id === id) hit = { node: n, parent } })
  return hit
}
function detachChild(parent, childId) {
  const kids = parent.children ?? []
  const idx = kids.findIndex((c) => c.id === childId)
  if (idx < 0) throw new Error('children 中找不到 ' + childId)
  return kids.splice(idx, 1)[0]
}
const tabOf = (node, id) => (node?.card?.tabs ?? []).find((t) => t.id === id)

// 目标节点 → 合并段（field 决定追加到 rootContent 还是 def tab）
const MERGES = [
  { targetId: 'k_1782794616728_i5obct', field: 'rootContent', marker: '## 运行时数据区总览（补充）', text: A2, sourceCheck: ['JVM 运行时数据区', 'Java heap space'] },
  { targetId: 'asplit_obj_trigger_new', field: 'rootContent', marker: '## 完整对象创建流程', text: A3, sourceCheck: ['对象创建流程', '指针碰撞'] },
  { targetId: 'k_atom_reachability', field: 'def', marker: '补充：判断对象是否已死', text: A4_REACH, sourceCheck: ['引用计数法', '可达性分析'] },
  { targetId: 'k_1783171290294_ib0kwi', field: 'def', marker: '局限：实现简单，但无法解决循环引用', text: A4_RC, sourceCheck: ['引用计数法', '循环引用'] },
  { targetId: 'k_java_class_bytes', field: 'def', marker: 'Class 文件本质：', text: A5, sourceCheck: ['Class 文件', '无符号数'] },
  { targetId: 'k_1783173221009_ygz927', field: 'def', marker: '## CPU 占用过高排查', text: B1, sourceCheck: ['CPU 资源占用过高', 'jstack'] },
  { targetId: 'k_1786353277269_msn0ma9et', field: 'rootContent', marker: '## JVM OOM 排查', text: B2, sourceCheck: ['OOM 异常排查', 'jmap -dump'] },
  { targetId: 'k_1783173221009_ygz927', field: 'def', marker: '## 常用工具清单', text: B3, sourceCheck: ['常用工具清单', 'jstat'] },
  { targetId: 'k_jvm_mem_leak', field: 'def', marker: '## 什么情况不一定是内存泄漏', text: B5, sourceCheck: ['什么情况不一定是内存泄漏', '对象是否还应该被引用'] },
  { targetId: 'k_atom_strong_ref', field: 'def', marker: B6.strong, text: B6.strong, sourceCheck: ['强引用'] },
  { targetId: 'k_atom_soft_ref', field: 'def', marker: B6.soft, text: B6.soft, sourceCheck: ['软引用'] },
  { targetId: 'k_atom_weak_ref', field: 'def', marker: B6.weak, text: B6.weak, sourceCheck: ['弱引用'] },
  { targetId: 'k_atom_phantom_ref', field: 'def', marker: B6.phantom, text: B6.phantom, sourceCheck: ['虚引用'] },
  { targetId: 'k_1783173221009_ygz927', field: 'def', marker: '## 排障回答模板', text: B7, sourceCheck: ['一套可复用的面试回答'] },
]

// ══════════════════════════════════════════════════════════════════════
// 预检
// ══════════════════════════════════════════════════════════════════════
const raw = Object.fromEntries(FILES.map((f) => [f, rd(f)]))
const tree = clone(JSON.parse(raw['tree-data.json']))
const pool = clone(JSON.parse(raw['node-pool.json']))
const index = clone(JSON.parse(raw['node-index.json']))
const blocks = clone(JSON.parse(raw['concept-blocks.json']))
const edges = clone(JSON.parse(raw['knowledge-edges.json']))

const problems = []
const notes = []

// 1. 来源实体齐全
for (const s of SOURCES) {
  const hit = findTreeById(tree.root ?? tree, s.treeId)
  if (!hit) problems.push(`tree 缺 ${s.treeId}`)
  else {
    if (hit.node.name !== s.label) problems.push(`${s.treeId} 名称 ${hit.node.name} ≠ ${s.label}`)
    if ((hit.node.children ?? []).length !== 0) problems.push(`${s.treeId} 不是叶子`)
    if (hit.parent?.id !== HOST_TREE_ID) problems.push(`${s.treeId} 的父是 ${hit.parent?.id}，不是 ${HOST_TREE_ID}`)
  }
  if (!pool[s.id]) problems.push(`node-pool 缺 ${s.id}`)
  if (!Object.prototype.hasOwnProperty.call(index, s.id)) problems.push(`node-index 缺 ${s.id}`)
  if (!blocks.blocks.some((b) => b.nodeId === s.id)) problems.push(`concept-blocks 缺 ${s.id} 的 block`)
  if (!edges.some((e) => e.id === EDGE_IDS[SOURCES.indexOf(s)])) problems.push(`knowledge-edges 缺 ${EDGE_IDS[SOURCES.indexOf(s)]}`)
}

const host = findTreeById(tree.root ?? tree, HOST_TREE_ID)
if (!host) problems.push(`找不到宿主 ${HOST_TREE_ID}`)
else {
  const before = (host.node.children ?? []).length
  if (before !== HOST_EXPECTED_CHILDREN_BEFORE) problems.push(`宿主子数 ${before} ≠ 预期 ${HOST_EXPECTED_CHILDREN_BEFORE}`)
}

// 2. 目标存在、内容字段可写、尚未合并
const sourceText = SOURCES.map((s) => [
  String(pool[s.id]?.card?.rootContent ?? ''),
  ...((pool[s.id]?.card?.tabs ?? []).map((t) => String(t.content ?? ''))),
].join('\n')).join('\n')

for (const m of MERGES) {
  const node = pool[m.targetId]
  if (!node) { problems.push(`目标缺 ${m.targetId}`); continue }
  const current = m.field === 'rootContent' ? node.card?.rootContent : tabOf(node, m.field)?.content
  if (typeof current !== 'string') { problems.push(`${m.targetId} 缺字段 ${m.field}`); continue }
  if (current.includes(m.marker)) problems.push(`${m.targetId} 已含标记「${m.marker}」，疑似重复执行`)
  for (const phrase of m.sourceCheck) {
    if (!sourceText.includes(phrase)) problems.push(`来源正文缺校验词「${phrase}」`)
  }
}

// 3. 删除面计数
const blockHits = blocks.blocks.filter((b) => BLOCK_IDS.includes(b.id))
if (blockHits.length !== 2) problems.push(`待删 block 数 ${blockHits.length} ≠ 2`)
const connHits = blocks.connections.filter(
  (c) => BLOCK_IDS.includes(c.sourceBlockId) || BLOCK_IDS.includes(c.targetBlockId),
)
if (connHits.length !== 2) problems.push(`待删 connection 数 ${connHits.length} ≠ 2`)
const edgeHits = edges.filter((e) => EDGE_IDS.includes(e.id))
if (edgeHits.length !== 2) problems.push(`待删 edge 数 ${edgeHits.length} ≠ 2`)

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

console.log('✅ 预检通过')
console.log(`   来源：${SOURCES.map((s) => s.label).join(' / ')}`)
console.log(`   合并：${MERGES.length} 段 → ${new Set(MERGES.map((m) => m.targetId)).size} 个目标节点`)
console.log(`   删除：2 个 tree 叶子 / 2 个 pool 实体 / 2 条 index / 2 个 block / 2 条 connection / 2 条 treebind 边`)
console.log(`   宿主子数：${HOST_EXPECTED_CHILDREN_BEFORE} → ${HOST_EXPECTED_CHILDREN_AFTER}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 落盘
// ══════════════════════════════════════════════════════════════════════
// 1) 合并正文（同一目标多段按 MERGES 顺序追加）
for (const m of MERGES) {
  const node = pool[m.targetId]
  const current = m.field === 'rootContent' ? node.card.rootContent : tabOf(node, m.field).content
  const next = current.trimEnd() + '\n\n' + m.text.trim() + '\n'
  if (m.field === 'rootContent') node.card.rootContent = next
  else tabOf(node, m.field).content = next
}

// 2) 摘树
for (const s of SOURCES) {
  const hit = findTreeById(tree.root ?? tree, s.treeId)
  detachChild(hit.parent, s.treeId)
}

// 3) 池 / 索引
for (const s of SOURCES) {
  delete pool[s.id]
  delete index[s.id]
}

// 4) 概念块
blocks.blocks = blocks.blocks.filter((b) => !BLOCK_IDS.includes(b.id))
blocks.connections = blocks.connections.filter(
  (c) => !BLOCK_IDS.includes(c.sourceBlockId) && !BLOCK_IDS.includes(c.targetBlockId),
)

// 5) 精确 id 删边
const remainingEdges = edges.filter((e) => !EDGE_IDS.includes(e.id))
edges.length = 0
edges.push(...remainingEdges)

// 6) 原子写，保留末尾换行
writeJsonKeepFormat(path.join(DATA, 'node-pool.json'), pool, hasTrailingNewline(raw['node-pool.json']))
writeJsonKeepFormat(path.join(DATA, 'tree-data.json'), tree, hasTrailingNewline(raw['tree-data.json']))
writeJsonKeepFormat(path.join(DATA, 'node-index.json'), index, hasTrailingNewline(raw['node-index.json']))
writeJsonKeepFormat(path.join(DATA, 'concept-blocks.json'), blocks, hasTrailingNewline(raw['concept-blocks.json']))
writeJsonKeepFormat(path.join(DATA, 'knowledge-edges.json'), edges, hasTrailingNewline(raw['knowledge-edges.json']))

// ══════════════════════════════════════════════════════════════════════
// 落盘后复核
// ══════════════════════════════════════════════════════════════════════
const pool2 = rdJson('node-pool.json')
const tree2 = rdJson('tree-data.json')
const index2 = rdJson('node-index.json')
const blocks2 = rdJson('concept-blocks.json')
const edges2 = rdJson('knowledge-edges.json')
const post = []

for (const s of SOURCES) {
  if (pool2[s.id]) post.push(`pool 仍含 ${s.id}`)
  if (Object.prototype.hasOwnProperty.call(index2, s.id)) post.push(`index 仍含 ${s.id}`)
  if (findTreeById(tree2.root ?? tree2, s.treeId)) post.push(`tree 仍含 ${s.treeId}`)
  if (blocks2.blocks.some((b) => b.nodeId === s.id)) post.push(`blocks 仍含 ${s.id}`)
  if (edges2.some((e) => EDGE_IDS.includes(e.id))) post.push(`edges 仍含 ${s.id} 的 treebind`)
}
const host2 = findTreeById(tree2.root ?? tree2, HOST_TREE_ID)
if ((host2?.node.children ?? []).length !== HOST_EXPECTED_CHILDREN_AFTER) {
  post.push(`宿主子数 ${(host2?.node.children ?? []).length} ≠ ${HOST_EXPECTED_CHILDREN_AFTER}`)
}
for (const m of MERGES) {
  const node = pool2[m.targetId]
  const current = m.field === 'rootContent' ? node?.card?.rootContent : tabOf(node, m.field)?.content
  if (!String(current ?? '').includes(m.marker)) post.push(`${m.targetId} 未出现标记「${m.marker}」`)
}

if (post.length) {
  console.error('❌ 落盘后复核失败：')
  for (const p of post) console.error('  - ' + p)
  process.exit(1)
}
console.log('✅ 落盘完成，复核通过')
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
