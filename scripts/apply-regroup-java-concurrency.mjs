/**
 * Java 目录重构 · 第三刀：并发编程按概念组归位。
 *
 * 目标 12 组：
 *   线程基础 / 线程间通信 / 线程封闭 / 内存模型 / 锁 / 并发容器 /
 *   同步工具 / 原子类 / 线程池与 Executor / Fork/Join / 异步编程 / 并发编程实践
 *
 * 处理：
 *   - 85 个 JUC 类节点按概念组挂载；
 *   - 旧分组「常见类」「Java中的阻塞队列」「线程」的正文转进目标卡片后删除根节点；
 *   - 删除重复的 CylicBarrier（content=0）和 Executor框架 下重复挂载的 ScheduleThreadPoolExecutor；
 *   - 并发编程的直接孩子收敛为 12 个组。
 *
 * 用法：
 *   node scripts/apply-regroup-java-concurrency.mjs           # 预检
 *   node scripts/apply-regroup-java-concurrency.mjs --apply   # 备份 + 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { buildNodeIndex } from './rebuild-node-index.mjs'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'

const JAVA_ROOT_ID = 'tree_1782746457614_osttpr'
const CONCURRENCY = '并发编程'
const FILES = ['tree-data.json', 'node-pool.json', 'concept-blocks.json', 'knowledge-edges.json', 'questions.json']

const GROUP_ORDER = [
  '线程基础', '线程间通信', '线程封闭', '内存模型', '锁', '并发容器',
  '同步工具', '原子类', '线程池与 Executor', 'Fork/Join', '异步编程', '并发编程实践',
]

const RENAMES = new Map([
  ['线程的状态', '线程基础'],
  ['线程封闭 / thread confinement', '线程封闭'],
  ['Java中的并发工具类', '同步工具'],
  ['Java中的13个原子操作类', '原子类'],
  ['线程池', '线程池与 Executor'],
  ['Fork/Join框架', 'Fork/Join'],
  ['Executor框架', '异步编程'],
  ['Java并发编程实践', '并发编程实践'],
])

const CLASS_GROUPS = new Map()
const assign = (group, names) => { for (const n of names) CLASS_GROUPS.set(n, group) }
assign('锁', ['AbstractOwnableSynchronizer', 'AbstractQueuedLongSynchronizer', 'AbstractQueuedSynchronizer', 'Condition', 'Lock', 'LockSupport', 'ReadWriteLock', 'ReentrantReadWriteLock', 'StampedLock'])
assign('并发容器', ['BlockingDeque', 'ConcurrentLinkedDeque', 'ConcurrentMap', 'ConcurrentNavigableMap', 'ConcurrentSkipListMap', 'ConcurrentSkipListSet', 'CopyOnWriteArrayList', 'CopyOnWriteArraySet', 'DelayQueue', 'DelayScheduler', 'Delayed', 'LinkedBlockingDeque', 'LinkedBlockingQueue', 'LinkedTransferQueue', 'TransferQueue'])
assign('同步工具', ['BrokenBarrierException', 'CountDownLatch', 'CyclicBarrier', 'Exchanger', 'Flow', 'Joiners', 'Phaser', 'Semaphore', 'StructureViolationException', 'StructuredTaskScope', 'StructuredTaskScopeImpl', 'SubmissionPublisher', 'TimeoutException'])
assign('原子类', ['AtomicBoolean', 'AtomicInteger', 'AtomicIntegerArray', 'AtomicIntegerFieldUpdater', 'AtomicLong', 'AtomicLongArray', 'AtomicLongFieldUpdater', 'AtomicMarkableReference', 'AtomicReference', 'AtomicReferenceArray', 'AtomicReferenceFieldUpdater', 'AtomicStampedReference', 'DoubleAccumulator', 'DoubleAdder', 'LongAccumulator', 'LongAdder', 'Striped64'])
assign('线程池与 Executor', ['AbstractExecutorService', 'Executor', 'ExecutorCompletionService', 'ExecutorService', 'Executors', 'Helpers', 'RejectedExecutionException', 'RejectedExecutionHandler', 'ScheduledExecutorService', 'ScheduledThreadPoolExecutor', 'ThreadFactory', 'ThreadPerTaskExecutor', 'TimeUnit'])
assign('Fork/Join', ['CountedCompleter', 'ForkJoinPool', 'ForkJoinTask', 'ForkJoinWorkerThread', 'RecursiveAction', 'RecursiveTask'])
assign('异步编程', ['Callable', 'CancellationException', 'CompletableFuture', 'CompletionException', 'CompletionService', 'CompletionStage', 'ExecutionException', 'Future', 'RunnableFuture', 'RunnableScheduledFuture', 'ScheduledFuture'])
assign('线程基础', ['ThreadLocalRandom'])

const STUB_GROUPS = new Map([
  ['线程优先级', '线程基础'],
  ['Daemon线程', '线程基础'],
  ['上下文切换', '线程基础'],
  ['Java 线程基础', '线程基础'],
  ['Runnable', '线程基础'],
  ['Thread', '线程基础'],
  ['ThreadContainer', '线程基础'],
  ['进程间通信', '线程间通信'],
  ['并发编程模型的两个关键问题', '内存模型'],
  ['并发编程模型的分类', '内存模型'],
  ['内存原子性', '内存模型'],
  ['延迟初始化', '内存模型'],
  ['Synchronized 关键字', '锁'],
  ['死锁', '锁'],
  ['并发互斥锁', '锁'],
  ['CAS', '原子类'],
  ['JUC 工具', '同步工具'],
])

const rd = (f) => fs.readFileSync(path.join(DATA, f), 'utf8')
const rdJson = (f) => JSON.parse(rd(f))
const hasTrailingNewline = (s) => s.endsWith('\n')
const clone = (x) => JSON.parse(JSON.stringify(x))
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex')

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
  visit(root)
  for (const c of root.children ?? []) walk(c, visit)
}
const findById = (root, id) => {
  let hit = null
  walk(root, (n) => { if (n.id === id) hit = n })
  return hit
}
const findTop = (java, name) => (java.children ?? []).find((c) => c.name === name)
const direct = (parent, name) => {
  const c = (parent.children ?? []).find((x) => x.name === name)
  if (!c) throw new Error(`「${parent.name}」下找不到「${name}」`)
  return c
}
const detach = (parent, node) => {
  const kids = parent.children ?? []
  const i = kids.indexOf(node)
  if (i < 0) throw new Error(`「${node.name}」不是「${parent.name}」的直接子节点`)
  kids.splice(i, 1)
  return node
}
const take = (parent, name) => detach(parent, direct(parent, name))
const attach = (parent, node) => {
  parent.children = parent.children ?? []
  if (parent.children.includes(node)) throw new Error(`「${node.name}」已挂在「${parent.name}」下`)
  parent.children.push(node)
}
const count = (n) => 1 + (n.children ?? []).reduce((s, c) => s + count(c), 0)
const rename = (node, pool, name) => {
  node.name = name
  const p = pool[node.nodeRef]
  if (!p) return
  p.label = name
  if (p.card) p.card.title = name
}
const cardText = (p) => {
  if (!p?.card) return ''
  const parts = []
  if (typeof p.card.rootContent === 'string' && p.card.rootContent.trim()) parts.push(p.card.rootContent.trim())
  for (const t of p.card.tabs ?? []) if (typeof t.content === 'string' && t.content.trim()) parts.push(t.content.trim())
  return parts.join('\n\n')
}
const addMergeTab = (pool, target, label, text) => {
  if (!text.trim()) return
  const p = pool[target.nodeRef]
  if (!p) throw new Error(`pool 缺 ${target.nodeRef}`)
  p.card = p.card ?? {}
  p.card.tabs = p.card.tabs ?? []
  if (p.card.tabs.some((t) => t.label === label)) return
  p.card.tabs.push({ id: `merge:${target.id}:${p.card.tabs.length}`, label, content: text })
}

// ══════════════════════════════════════════════════════════════════════
// 预检
// ══════════════════════════════════════════════════════════════════════
const raw = Object.fromEntries(FILES.map((f) => [f, rd(f)]))
const tree = clone(JSON.parse(raw['tree-data.json']))
const pool = clone(JSON.parse(raw['node-pool.json']))
const blocks = clone(JSON.parse(raw['concept-blocks.json']))
const edges = clone(JSON.parse(raw['knowledge-edges.json']))
const questions = clone(JSON.parse(raw['questions.json']))
const root = tree.root ?? tree

const problems = []
const java = findById(root, JAVA_ROOT_ID)
if (!java) problems.push(`找不到 Java 根 ${JAVA_ROOT_ID}`)
const con = java ? findTop(java, CONCURRENCY) : null
if (!con) problems.push(`找不到「${CONCURRENCY}」`)

// 组根
const groups = new Map()
for (const [oldName, newName] of RENAMES) {
  try {
    const n = direct(con, oldName)
    groups.set(newName, n)
  } catch (err) { problems.push(err.message) }
}
for (const name of ['线程间通信', '内存模型', '锁', '并发容器']) {
  try { groups.set(name, direct(con, name)) } catch (err) { problems.push(err.message) }
}

// 85 个类节点
const classNodes = new Map()
for (const name of CLASS_GROUPS.keys()) {
  try { classNodes.set(name, direct(con, name)) } catch (err) { problems.push(err.message) }
}
if (classNodes.size !== 85) problems.push(`类节点 ${classNodes.size} ≠ 85`)

// 小节点
for (const name of STUB_GROUPS.keys()) {
  try { direct(con, name) } catch (err) { problems.push(err.message) }
}

// 旧分组孩子
const moves = []
const plan = (parent, name, target) => {
  try { moves.push({ node: direct(parent, name), target, from: parent }) } catch (err) { problems.push(err.message) }
}
const threadGroup = groups.get('线程基础')
const commGroup = groups.get('线程间通信')
const memGroup = groups.get('内存模型')
const lockGroup = groups.get('锁')
const containerGroup = groups.get('并发容器')
const toolGroup = groups.get('同步工具')
const atomicGroup = groups.get('原子类')
const poolGroup = groups.get('线程池与 Executor')
const forkGroup = groups.get('Fork/Join')
const asyncGroup = groups.get('异步编程')

const common = (() => { try { return direct(con, '常见类') } catch (e) { problems.push(e.message); return null } })()
const blocking = (() => { try { return direct(con, 'Java中的阻塞队列') } catch (e) { problems.push(e.message); return null } })()
const threadRoot = (() => { try { return direct(con, '线程') } catch (e) { problems.push(e.message); return null } })()

if (threadGroup) {
  for (const name of ['线程对象', '线程应用实例']) plan(con, name, threadGroup)
  for (const name of ['线程优先级', 'Daemon线程', '上下文切换', 'Java 线程基础', 'Runnable', 'Thread', 'ThreadContainer']) plan(con, name, threadGroup)
  for (const [name, group] of CLASS_GROUPS) if (group === '线程基础') moves.push({ node: classNodes.get(name), target: threadGroup, from: con })
}
if (threadRoot) for (const c of threadRoot.children ?? []) moves.push({ node: c, target: threadGroup, from: threadRoot })
if (commGroup) plan(con, '进程间通信', commGroup)
if (memGroup) for (const name of ['并发编程模型的两个关键问题', '并发编程模型的分类', '内存原子性', '延迟初始化']) plan(con, name, memGroup)

if (lockGroup) {
  for (const name of ['Synchronized 关键字', '死锁', '并发互斥锁']) plan(con, name, lockGroup)
  if (common) for (const name of ['AQS', 'ReentrantLock']) plan(common, name, lockGroup)
  for (const [name, group] of CLASS_GROUPS) if (group === '锁') moves.push({ node: classNodes.get(name), target: lockGroup, from: con })
}

if (containerGroup) {
  if (common) for (const name of ['ConcurrentHashMap', 'BlockingQueue']) plan(common, name, containerGroup)
  if (blocking) for (const c of blocking.children ?? []) moves.push({ node: c, target: containerGroup, from: blocking })
  plan(con, 'ConcurrentLinkedQueue', containerGroup)
  for (const [name, group] of CLASS_GROUPS) if (group === '并发容器') moves.push({ node: classNodes.get(name), target: containerGroup, from: con })
}

if (toolGroup) {
  plan(con, 'JUC 工具', toolGroup)
  for (const [name, group] of CLASS_GROUPS) if (group === '同步工具') moves.push({ node: classNodes.get(name), target: toolGroup, from: con })
}

if (atomicGroup) {
  plan(con, 'CAS', atomicGroup)
  for (const [name, group] of CLASS_GROUPS) if (group === '原子类') moves.push({ node: classNodes.get(name), target: atomicGroup, from: con })
}

if (poolGroup) {
  if (groups.get('异步编程')) {
    for (const name of ['Executor框架的两级调度模型', '早期 Executor 设计']) plan(groups.get('异步编程'), name, poolGroup)
  }
  for (const [name, group] of CLASS_GROUPS) if (group === '线程池与 Executor') moves.push({ node: classNodes.get(name), target: poolGroup, from: con })
}

if (forkGroup) {
  for (const [name, group] of CLASS_GROUPS) if (group === 'Fork/Join') moves.push({ node: classNodes.get(name), target: forkGroup, from: con })
}

if (asyncGroup) {
  if (common) plan(common, 'Futures', asyncGroup)
  for (const [name, group] of CLASS_GROUPS) if (group === '异步编程') moves.push({ node: classNodes.get(name), target: asyncGroup, from: con })
}

// 删除项
const deletions = []
if (common) deletions.push({ node: common, parent: con, contentTo: con, label: '合并说明：常见类' })
if (blocking) deletions.push({ node: blocking, parent: con, contentTo: containerGroup, label: '合并说明：阻塞队列' })
if (threadRoot) deletions.push({ node: threadRoot, parent: con, contentTo: threadGroup, label: '合并说明：线程' })
if (common) {
  try { deletions.push({ node: direct(common, 'CylicBarrier'), parent: common }) } catch (err) { problems.push(err.message) }
}
if (asyncGroup) {
  try { deletions.push({ node: direct(asyncGroup, 'ScheduleThreadPoolExecutor'), parent: asyncGroup }) } catch (err) { problems.push(err.message) }
}
// 删除项里的重复 Schedule 必须与线程池下的同 ref 节点互为重复
const dupSchedule = deletions.find((d) => d.node?.name === 'ScheduleThreadPoolExecutor')?.node
if (dupSchedule) {
  const canonical = (poolGroup?.children ?? []).find((c) => c.name === 'ScheduleThreadPoolExecutor')
  if (!canonical) problems.push('线程池下找不到 ScheduleThreadPoolExecutor 规范挂载')
  else if (canonical.nodeRef !== dupSchedule.nodeRef) problems.push('重复 ScheduleThreadPoolExecutor 的 ref 不一致')
}

// 问题库不能引用将被彻底删除的 ref（重复挂载的 ref 仍存活）
const deletedTreeRefs = new Set(deletions.map((d) => d.node.nodeRef))
const questionHits = questions.filter((q) => deletedTreeRefs.has(q.relatedNodeId))
if (questionHits.length) problems.push(`问题库引用了待删节点：${questionHits.map((q) => q.id).join(', ')}`)

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

const beforeCount = count(java)
console.log('✅ 预检通过')
console.log(`   并发编程：${count(con)} 节点，直接孩子 ${(con.children ?? []).length}`)
console.log(`   归位移动：${moves.length} 个节点；删除根/重复：${deletions.length}`)
console.log(`   12 组：${GROUP_ORDER.join(' / ')}`)
console.log(`   树节点 ${beforeCount} → ${beforeCount - deletions.length}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 备份 + 落盘
// ══════════════════════════════════════════════════════════════════════
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDir = path.join('/tmp', `kos-java-concurrency-backup-${stamp}`)
fs.mkdirSync(backupDir, { recursive: true })
for (const f of FILES) fs.copyFileSync(path.join(DATA, f), path.join(backupDir, f))
console.log(`\n备份：${backupDir}`)

// 1) 组根改名
for (const [oldName, newName] of RENAMES) {
  const n = groups.get(newName)
  if (n && n.name !== newName) rename(n, pool, newName)
}

// 2) 删除根正文转进目标卡片
for (const d of deletions) {
  if (!d.contentTo) continue
  const text = cardText(pool[d.node.nodeRef])
  addMergeTab(pool, d.contentTo, d.label, text)
}

// 3) 移动
for (const m of moves) {
  if (!m.node) continue
  const parent = m.from ?? con
  detach(parent, m.node)
  attach(m.target, m.node)
}

// 4) 删除根/重复节点
for (const d of deletions) {
  if (!d.node) continue
  if (d.parent && (d.parent.children ?? []).includes(d.node)) detach(d.parent, d.node)
}

// 5) 并发编程直接孩子 = 12 组
con.children = GROUP_ORDER.map((name) => groups.get(name))

// 6) 清理彻底删除的 ref
const afterRefs = new Set()
walk(java, (n) => afterRefs.add(n.nodeRef))
const deleteRefs = new Set([...deletedTreeRefs].filter((r) => !afterRefs.has(r)))
const deletedBlockIds = new Set(blocks.blocks.filter((b) => deleteRefs.has(b.nodeId)).map((b) => b.id))
for (const r of deleteRefs) delete pool[r]
blocks.blocks = blocks.blocks.filter((b) => !deleteRefs.has(b.nodeId))
blocks.connections = blocks.connections.filter(
  (c) => !deletedBlockIds.has(c.sourceBlockId) && !deletedBlockIds.has(c.targetBlockId),
)
const beforeEdges = edges.length
const keptEdges = edges.filter((e) => !deleteRefs.has(e.source) && !deleteRefs.has(e.target))
edges.length = 0
edges.push(...keptEdges)

const danglingQuestions = questions.filter((q) => deleteRefs.has(q.relatedNodeId))
if (danglingQuestions.length) {
  console.error('❌ 问题库引用了将被删除的节点：')
  for (const q of danglingQuestions) console.error(`  - ${q.id} ${q.text}`)
  process.exit(1)
}

// 7) 写盘
writeJsonKeepFormat(path.join(DATA, 'tree-data.json'), tree, hasTrailingNewline(raw['tree-data.json']))
writeJsonKeepFormat(path.join(DATA, 'node-pool.json'), pool, hasTrailingNewline(raw['node-pool.json']))
writeJsonKeepFormat(path.join(DATA, 'concept-blocks.json'), blocks, hasTrailingNewline(raw['concept-blocks.json']))
writeJsonKeepFormat(path.join(DATA, 'knowledge-edges.json'), edges, hasTrailingNewline(raw['knowledge-edges.json']))
const index = buildNodeIndex(pool)
writeJsonKeepFormat(path.join(DATA, 'node-index.json'), index, true)

// ══════════════════════════════════════════════════════════════════════
// 落盘后复核
// ══════════════════════════════════════════════════════════════════════
const tree2 = rdJson('tree-data.json')
const pool2 = rdJson('node-pool.json')
const blocks2 = rdJson('concept-blocks.json')
const edges2 = rdJson('knowledge-edges.json')
const root2 = tree2.root ?? tree2
const java2 = findById(root2, JAVA_ROOT_ID)
const con2 = java2 ? findTop(java2, CONCURRENCY) : null
const post = []

if (!java2) post.push('落盘后找不到 Java 根')
if (!con2) post.push(`落盘后找不到「${CONCURRENCY}」`)
if (con2) {
  const names = (con2.children ?? []).map((c) => c.name)
  if (JSON.stringify(names) !== JSON.stringify(GROUP_ORDER)) post.push(`并发编程分组顺序不一致：${names.join('、')}`)
  for (const name of GROUP_ORDER) {
    const g = (con2.children ?? []).find((c) => c.name === name)
    if (!g) post.push(`缺分组「${name}」`)
    else if (!(g.children ?? []).length) post.push(`分组「${name}」为空`)
  }
  // 85 个类节点在正确组下
  for (const [name, group] of CLASS_GROUPS) {
    const g = (con2.children ?? []).find((c) => c.name === group)
    if (!g) { post.push(`缺组「${group}」`); continue }
    const ref = classNodes.get(name)?.nodeRef
    if (!ref) { post.push(`类节点缺失：${name}`); continue }
    if (!(g.children ?? []).some((c) => c.nodeRef === ref)) post.push(`${name} 不在「${group}」下`)
  }
  // 删除项不在树里
  for (const d of deletions) {
    if (!d.node) continue
    let found = false
    walk(java2, (n) => { if (n.id === d.node.id) found = true })
    if (found) post.push(`待删节点仍在树里：${d.node.name}`)
  }
  const afterCount = count(java2)
  if (afterCount !== beforeCount - deletions.length) {
    post.push(`树节点 ${afterCount} ≠ 预期 ${beforeCount - deletions.length}`)
  }
}
for (const r of deleteRefs) {
  if (pool2[r]) post.push(`pool 仍含已删 ${r}`)
  if (blocks2.blocks.some((b) => b.nodeId === r)) post.push(`blocks 仍含已删 ${r}`)
  if (edges2.some((e) => e.source === r || e.target === r)) post.push(`edges 仍含已删 ${r}`)
}

if (post.length) {
  console.error('❌ 落盘后复核失败：')
  for (const p of post.slice(0, 40)) console.error('  - ' + p)
  process.exit(1)
}
console.log('\n✅ 落盘完成，复核通过')
console.log(`   并发编程直接孩子：${GROUP_ORDER.length} 组`)
console.log(`   树节点：${beforeCount} → ${count(java2)}`)
console.log(`   池：${Object.keys(pool2).length}；block：${blocks2.blocks.length}；edge：${beforeEdges} → ${edges2.length}`)
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
