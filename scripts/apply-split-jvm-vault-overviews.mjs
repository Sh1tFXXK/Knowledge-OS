/**
 * 拆分两个 JVM 总览/笔记型章节卡节点（用户 2026-12-08 裁决：与上一批同一处理）：
 *   - JVM 知识地图        k_vault_javajvm00jvm_1bt7uj
 *   - 类加载机制（学习笔记） k_vault_javajvm02_5esqz0
 *
 * 处理原则与 apply-split-jvm-vault-chapters.mjs 一致：正文并入既有原子节点，
 * 然后从 tree / pool / index / concept-blocks / knowledge-edges 整体移除。
 *
 * 类加载笔记映射：
 *   §1 类加载过程五阶段表 → 逐行并入 加载Loading / 验证 / 准备 / 解析 / 初始化 五个阶段节点
 *   §1 流程图             → 类加载机制根节点
 *   §2 什么是类加载机制   → 根节点已有同句，无需追加
 *   §3 预定义类加载器表   → 类加载器根节点（对照表）
 *   §4 双亲委派模型       → 双亲委派机制节点
 *   §5 触发类初始化行为   → 初始化Initalization 节点
 *   §6 加载 vs 初始化     → 分别并入 加载Loading / 初始化Initalization
 *
 * 知识地图映射：
 *   §2 核心脉络流程图     → jvm 域根节点
 *   §3 高频面试框架表     → 逐行拆到对应节点：
 *        JVM 基础 / 内存模型 / 对象创建 / 类加载 已在目标节点有等价内容，不重复追加
 *        类加载器/双亲委派 → 双亲委派节点（§4.3 作用已含）
 *        GC 算法           → 回收算法节点
 *        收集器 CMS/G1     → CMS / G1 节点各加一条对比
 *        故障排查          → 调试工具节点
 *   §5 一句话总览         → jvm 域根节点
 *   §1 学习路径 mindmap   → 纯导航、与目录树重复，丢弃
 *   §4 目录导航           → 纯目录清单、与目录树重复，丢弃
 *
 * 用法：
 *   node scripts/apply-split-jvm-vault-overviews.mjs           # 预检（不写 data）
 *   node scripts/apply-split-jvm-vault-overviews.mjs --apply   # 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'

const SOURCES = [
  { id: 'k_vault_javajvm00jvm_1bt7uj', treeId: 'tree_vault_javajvm00jvm_1bt7uj', label: 'JVM 知识地图' },
  { id: 'k_vault_javajvm02_5esqz0', treeId: 'tree_vault_javajvm02_5esqz0', label: '类加载机制（学习笔记）' },
]
const HOST_TREE_ID = 'tree_1782749694516_2ntoss'
const HOST_EXPECTED_CHILDREN_BEFORE = 18
const HOST_EXPECTED_CHILDREN_AFTER = 16

const BLOCK_IDS = [
  'java_k_vault_javajvm00jvm_1bt7uj',
  'java_k_vault_javajvm02_5esqz0',
]
const EDGE_IDS = [
  'treebind:tree_1782749694516_2ntoss:tree_vault_javajvm00jvm_1bt7uj',
  'treebind:tree_1782749694516_2ntoss:tree_vault_javajvm02_5esqz0',
  'edge_vault_classloading_relates',
]

const FILES = ['tree-data.json', 'node-pool.json', 'node-index.json', 'concept-blocks.json', 'knowledge-edges.json']

// ══════════════════════════════════════════════════════════════════════
// 合并正文
// ══════════════════════════════════════════════════════════════════════
const LOADING = [
  '面试表达：把 class 文件「搬进 JVM」。',
  '',
  '补充：「加载」与「初始化」的区别',
  '',
  '- 加载：把类字节流读入 JVM，并建立运行时表示。',
].join('\n')

const VERIFY = '面试表达：防止不合法字节码危害虚拟机。'
const PREPARE = '面试表达：这里是默认值，不是程序里写的赋值。'
const RESOLVE = '面试表达：常见于常量池引用解析。'

const INIT = [
  '面试表达：真正执行类初始化逻辑。',
  '',
  '## 哪些行为会触发类初始化',
  '',
  '- 遇到 `new`、`getstatic`、`putstatic`、`invokestatic`。',
  '- 反射调用时。',
  '- 初始化子类时，若父类未初始化，会先初始化父类。',
  '- JVM 启动时执行主类。',
  '- JDK 1.7 的动态语言支持相关调用场景。',
  '',
  '补充：「加载」与「初始化」的区别',
  '',
  '- 初始化：执行静态变量显式赋值与静态代码块。',
].join('\n')

const CLASS_FLOW = [
  '## 类加载过程',
  '',
  '```mermaid',
  'flowchart LR',
  '    A[加载] --> B[验证]',
  '    B --> C[准备]',
  '    C --> D[解析]',
  '    D --> E[初始化]',
  '```',
].join('\n')

const LOADERS_TABLE = [
  '## JVM 预定义类加载器（对照）',
  '',
  '| 类加载器 | 作用 | 典型加载范围 |',
  '| --- | --- | --- |',
  '| Bootstrap ClassLoader | 启动类加载器 | 核心类库 |',
  '| Extension ClassLoader | 扩展类加载器 | 扩展目录下类库 |',
  '| Application ClassLoader | 应用程序类加载器 | `classpath` 下应用类 |',
].join('\n')

const PARENT_DELEGATION = [
  '## 双亲委派模型',
  '',
  '```mermaid',
  'flowchart BT',
  '    U1[自定义类加载器] --> APP[Application ClassLoader]',
  '    U2[自定义类加载器] --> APP',
  '    APP --> EXT[Extension ClassLoader]',
  '    EXT --> BOOT[Bootstrap ClassLoader]',
  '```',
  '',
  '### 执行逻辑',
  '',
  '1. 一个类加载器收到加载请求，不会先自己加载。',
  '2. 它会把请求逐层向上委派给父加载器。',
  '3. 父加载器无法完成时，子加载器才会尝试自己加载。',
  '4. 都失败后，抛出 `ClassNotFoundException`。',
  '',
  '### 作用',
  '',
  '- 避免类被重复加载。',
  '- 保证 Java 核心类优先加载，防止核心 API 被篡改。',
].join('\n')

const JVM_ROOT = [
  '## JVM 核心脉络',
  '',
  '```mermaid',
  'flowchart TD',
  '    A[写 Java 代码] --> B[编译成 .class]',
  '    B --> C[类加载器加载]',
  '    C --> D[运行时数据区]',
  '    D --> E[对象创建与方法执行]',
  '    E --> F[GC 回收]',
  '    F --> G[参数调优与故障排查]',
  '```',
  '',
  '## 一句话总览',
  '',
  '- JVM 是 Java 的运行基础，负责类加载、字节码执行、内存管理与垃圾回收。',
  '- 面试中不要把 JVM 当成零散名词表，要围绕 `内存 -> 类加载 -> 执行 -> GC -> 排障` 形成链路。',
].join('\n')

const GC_ALGOS = '面试回答：常见垃圾回收算法有标记-清除、标记-复制、标记-整理、分代收集。'

const CMS = [
  '## 与 G1 的区别',
  '',
  '- CMS 以低停顿为目标，采用标记-清除，会产生内存碎片。',
  '- G1 按 Region 划分堆，整体标记-整理、局部复制，停顿可预测。',
].join('\n')

const G1 = [
  '## 与 CMS 的区别',
  '',
  '- G1 按 Region 划分堆，整体标记-整理、局部复制，停顿可预测。',
  '- CMS 以低停顿为目标，采用标记-清除，会产生内存碎片。',
].join('\n')

const TROUBLESHOOT = '面试抓手：先定位进程，再看线程、堆、GC。'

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

const MERGES = [
  { targetId: 'k_1782820357471_875aqe', field: 'rootContent', marker: '面试表达：把 class 文件', text: LOADING, sourceCheck: ['加载', '搬进 JVM'] },
  { targetId: 'k_1782826425922_5pjthq', field: 'def', marker: VERIFY, text: VERIFY, sourceCheck: ['验证', '不合法字节码'] },
  { targetId: 'k_1782826452083_aw2bvo', field: 'def', marker: PREPARE, text: PREPARE, sourceCheck: ['准备', '默认值'] },
  { targetId: 'k_1782826471510_sd2aui', field: 'def', marker: RESOLVE, text: RESOLVE, sourceCheck: ['解析', '常量池引用解析'] },
  { targetId: 'k_1782826391040_p5q1jk', field: 'def', marker: '## 哪些行为会触发类初始化', text: INIT, sourceCheck: ['初始化', '触发类初始化'] },
  { targetId: 'k_1782820185793_jpet7h', field: 'rootContent', marker: '## 类加载过程', text: CLASS_FLOW, sourceCheck: ['类加载过程'] },
  { targetId: 'k_1782812528662_wzvpbe', field: 'rootContent', marker: '## JVM 预定义类加载器（对照）', text: LOADERS_TABLE, sourceCheck: ['JVM 预定义的类加载器', 'Bootstrap ClassLoader'] },
  { targetId: 'k_1782829209297_ul6awg', field: 'def', marker: '## 双亲委派模型', text: PARENT_DELEGATION, sourceCheck: ['双亲委派模型', 'ClassNotFoundException'] },
  { targetId: 'k_1782749694486_vyrfzy', field: 'rootContent', marker: '## JVM 核心脉络', text: JVM_ROOT, sourceCheck: ['核心脉络', '一句话总览'] },
  { targetId: 'k_jvm_gc_algos', field: 'def', marker: '面试回答：常见垃圾回收算法', text: GC_ALGOS, sourceCheck: ['常见垃圾回收算法'] },
  { targetId: 'k_jvm_cms', field: 'rootContent', marker: '## 与 G1 的区别', text: CMS, sourceCheck: ['CMS 和 G1 区别'] },
  { targetId: 'k_1783171609391_x3bqux', field: 'def', marker: '## 与 CMS 的区别', text: G1, sourceCheck: ['CMS 和 G1 区别'] },
  { targetId: 'k_1783173221009_ygz927', field: 'def', marker: TROUBLESHOOT, text: TROUBLESHOOT, sourceCheck: ['CPU 高/OOM 怎么排查'] },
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
}
for (const id of EDGE_IDS) {
  if (!edges.some((e) => e.id === id)) problems.push(`knowledge-edges 缺 ${id}`)
}

const host = findTreeById(tree.root ?? tree, HOST_TREE_ID)
if (!host) problems.push(`找不到宿主 ${HOST_TREE_ID}`)
else {
  const before = (host.node.children ?? []).length
  if (before !== HOST_EXPECTED_CHILDREN_BEFORE) problems.push(`宿主子数 ${before} ≠ 预期 ${HOST_EXPECTED_CHILDREN_BEFORE}`)
}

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

const blockHits = blocks.blocks.filter((b) => BLOCK_IDS.includes(b.id))
if (blockHits.length !== 2) problems.push(`待删 block 数 ${blockHits.length} ≠ 2`)
const connHits = blocks.connections.filter(
  (c) => BLOCK_IDS.includes(c.sourceBlockId) || BLOCK_IDS.includes(c.targetBlockId),
)
if (connHits.length !== 2) problems.push(`待删 connection 数 ${connHits.length} ≠ 2`)
const edgeHits = edges.filter((e) => EDGE_IDS.includes(e.id))
if (edgeHits.length !== 3) problems.push(`待删 edge 数 ${edgeHits.length} ≠ 3`)

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

console.log('✅ 预检通过')
console.log(`   来源：${SOURCES.map((s) => s.label).join(' / ')}`)
console.log(`   合并：${MERGES.length} 段 → ${new Set(MERGES.map((m) => m.targetId)).size} 个目标节点`)
console.log(`   删除：2 个 tree 叶子 / 2 个 pool 实体 / 2 条 index / 2 个 block / 2 条 connection / 3 条边`)
console.log(`   宿主子数：${HOST_EXPECTED_CHILDREN_BEFORE} → ${HOST_EXPECTED_CHILDREN_AFTER}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 落盘
// ══════════════════════════════════════════════════════════════════════
for (const m of MERGES) {
  const node = pool[m.targetId]
  const current = m.field === 'rootContent' ? node.card.rootContent : tabOf(node, m.field).content
  const next = current.trimEnd() + '\n\n' + m.text.trim() + '\n'
  if (m.field === 'rootContent') node.card.rootContent = next
  else tabOf(node, m.field).content = next
}

for (const s of SOURCES) {
  const hit = findTreeById(tree.root ?? tree, s.treeId)
  detachChild(hit.parent, s.treeId)
}

for (const s of SOURCES) {
  delete pool[s.id]
  delete index[s.id]
}

blocks.blocks = blocks.blocks.filter((b) => !BLOCK_IDS.includes(b.id))
blocks.connections = blocks.connections.filter(
  (c) => !BLOCK_IDS.includes(c.sourceBlockId) && !BLOCK_IDS.includes(c.targetBlockId),
)

const remainingEdges = edges.filter((e) => !EDGE_IDS.includes(e.id))
edges.length = 0
edges.push(...remainingEdges)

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
}
for (const id of EDGE_IDS) {
  if (edges2.some((e) => e.id === id)) post.push(`edges 仍含 ${id}`)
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
