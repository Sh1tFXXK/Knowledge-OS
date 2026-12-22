/**
 * Java 目录重构 · 第六刀：折叠 43 处单子链。
 *
 * 规则（每条链显式声明，不猜）：
 *   MERGE   子节点是父节点的子主题（例子/用法/实现/特性/应用场景/最佳实践/实例…）
 *           → 子节点正文并入父卡片 tab「子主题：<子名>」，删除子节点。
 *   HOIST   子节点是独立概念（Collection / ThreadLocal / SynchronousQueue / ByteBuffer…）
 *           → 子节点提升到父节点的位置，父节点保留，两者变同级。
 *   DROP    父节点是空壳分组（正文为空）
 *           → 父正文并入子卡片 tab「上级说明」，子节点提升，删除父节点。
 *   DROP_EMPTY_CHILD  子节点正文为空
 *           → 直接删除子节点。
 *
 * 删除节点时同步清理 pool / node-index / blocks / edges；
 * 问题库若引用被删节点，重挂到存活节点。
 *
 * 用法：
 *   node scripts/apply-collapse-java-chains.mjs           # 预检
 *   node scripts/apply-collapse-java-chains.mjs --apply   # 备份 + 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { buildNodeIndex } from './rebuild-node-index.mjs'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'
const JAVA_ROOT_ID = 'tree_1782746457614_osttpr'
const FILES = ['tree-data.json', 'node-pool.json', 'concept-blocks.json', 'knowledge-edges.json', 'questions.json']

const MERGE = [
  ['基础语法', 'Java 语法要素', '变量', '变量类型', '局部变量（Local Variables）'],
  ['基础语法', 'Java 语法要素', '关键字', 'final'],
  ['基础语法', 'Java 语法要素', '关键字', 'static', 'static块'],
  ['基础语法', 'Java 语法要素', '关键字', 'this'],
  ['基础语法', '包', '创建'],
  ['数据类型', '引用类型', 'Java类', '修饰符', '访问修饰符'],
  ['数据类型', '引用类型', 'Java类', '字段'],
  ['数据类型', '类型转换', '强制类型转换'],
  ['数据类型', 'java.lang.Enum'],
  ['集合框架', 'Iterable', 'Collection', 'Map', 'HashMap'],
  ['函数式与 Stream', 'Optional'],
  ['并发编程', '锁', '队列同步器', '队列同步器的实现分析'],
  ['并发编程', '锁', 'Condition接口'],
  ['并发编程', '同步工具', '同步屏障CyclicBarrier'],
  ['并发编程', '线程池与 Executor', 'ScheduleThreadPoolExecutor'],
  ['I/O 与网络', '阻塞 I/O（BIO 模型）'],
  ['I/O 与网络', '序列化', '实现 Serializable 接口'],
  ['I/O 与网络', '序列化', '序列化对象'],
  ['I/O 与网络', '控制台 I/O'],
  ['I/O 与网络', 'java.nio.file.Files'],
]

const HOIST = [
  ['基础语法', '控制结构', '条件语句', 'switch 语句'],
  ['数据类型', '引用类型', 'Java类', '方法', '方法修饰符'],
  ['数据类型', '引用类型', 'Java类', '方法', '构造方法', '类型', '参数化构造函数'],
  ['数据类型', '引用类型', 'Java类', '继承'],
  ['集合框架', 'Iterable'],
  ['并发编程', '线程封闭'],
  ['并发编程', '内存模型', '处理器的内存模型'],
  ['并发编程', '并发容器', 'BlockingQueue'],
  ['并发编程', '并发容器', 'Java里的阻塞队列'],
  ['并发编程', '线程池与 Executor', '线程池的使用', '关闭线程池'],
  ['I/O 与网络', 'NIO核心组件', 'Buffer（缓冲区）原理'],
  ['JVM 执行系统', 'jvm', '运行时数据区', '虚拟机栈'],
  ['JVM 执行系统', 'jvm', '运行时数据区', '方法区'],
  ['平台与生态', 'Android 平台'],
]

const DROP = [
  ['基础语法', 'Java 语法要素', '关键字', 'volatile', '特性'],
  ['数据类型', '引用类型', 'Java类', '变量'],
  ['并发编程', '线程基础', '线程应用实例'],
  ['平台与生态', '类'],
  ['平台与生态', '类', 'java.lang'],
]

const DROP_EMPTY_CHILD = [
  ['基础语法', 'Java 语法要素', '关键字', 'volatile', 'volatile内存语义的实现'],
  ['并发编程', '锁', 'Lock接口'],
  ['并发编程', '并发容器', 'ConcurrentHashMap', '存储操作'],
  ['并发编程', '并发编程实践', '生产者消费者模式'],
]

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
const resolve = (java, names) => {
  let node = java
  for (const name of names) {
    const next = (node.children ?? []).find((c) => c.name === name)
    if (!next) throw new Error(`路径断在「${name}」：${names.join(' / ')}`)
    node = next
  }
  return node
}
const parentOf = (java, names) => resolve(java, names.slice(0, -1))
const count = (n) => 1 + (n.children ?? []).reduce((s, c) => s + count(c), 0)
const cardText = (p) => {
  if (!p?.card) return ''
  const parts = []
  if (typeof p.card.rootContent === 'string' && p.card.rootContent.trim()) parts.push(p.card.rootContent.trim())
  for (const t of p.card.tabs ?? []) if (typeof t.content === 'string' && t.content.trim()) parts.push(t.content.trim())
  return parts.join('\n\n')
}
// 整棵子树转成 markdown（标题 + 每张卡片正文），保证折叠不丢正文
function internalMarkdown(node, pool, depth = 0) {
  const heading = '#'.repeat(Math.min(3 + depth, 6))
  const parts = [`${heading} ${node.name}`]
  const text = cardText(pool[node.nodeRef])
  if (text) parts.push(text)
  for (const c of node.children ?? []) parts.push(internalMarkdown(c, pool, depth + 1))
  return parts.join('\n\n')
}
const addTab = (pool, node, label, content, id) => {
  if (!content.trim()) return
  const p = pool[node.nodeRef]
  if (!p) throw new Error(`pool 缺 ${node.nodeRef}`)
  p.card = p.card ?? {}
  p.card.tabs = p.card.tabs ?? []
  if (p.card.tabs.some((t) => t.label === label)) return
  p.card.tabs.push({ id, label, content })
}
const detach = (parent, node) => {
  const kids = parent.children ?? []
  const i = kids.indexOf(node)
  if (i < 0) throw new Error(`「${node.name}」不是「${parent.name}」的直接子节点`)
  kids.splice(i, 1)
  return node
}
const insertAt = (parent, index, node) => {
  parent.children = parent.children ?? []
  parent.children.splice(index, 0, node)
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
if (!java) { console.error('❌ 找不到 Java 根'); process.exit(1) }

// 校验每条链当前确实是单子节点
const checkChain = (names, kind) => {
  try {
    const parent = resolve(java, names)
    const kids = parent.children ?? []
    if (kids.length !== 1) problems.push(`${kind} ${names.join('/')} 有 ${kids.length} 个孩子，不是单子链`)
    return { parent, child: kids[0] }
  } catch (err) { problems.push(`${kind}: ${err.message}`); return null }
}
const mergePlans = MERGE.map((n) => ({ names: n, ...checkChain(n, 'MERGE') }))
const hoistPlans = HOIST.map((n) => {
  const base = checkChain(n, 'HOIST')
  if (!base) return { names: n }
  let grand = null
  try { grand = parentOf(java, n) } catch (err) { problems.push(`HOIST 祖父解析失败：${err.message}`) }
  return { names: n, ...base, grand }
})
const dropPlans = DROP.map((n) => {
  const base = checkChain(n, 'DROP')
  if (!base) return { names: n }
  let grand = null
  try { grand = parentOf(java, n) } catch (err) { problems.push(`DROP 祖父解析失败：${err.message}`) }
  return { names: n, ...base, grand }
})
const emptyPlans = DROP_EMPTY_CHILD.map((n) => {
  try {
    const parent = resolve(java, n)
    const kids = parent.children ?? []
    if (kids.length !== 1) problems.push(`DROP_EMPTY_CHILD ${n.join('/')} 有 ${kids.length} 个孩子`)
    const child = kids[0]
    const text = cardText(pool[child.nodeRef])
    if (text.trim()) problems.push(`DROP_EMPTY_CHILD ${n.join('/')} 的孩子「${child.name}」正文非空`)
    if ((child.children ?? []).length) problems.push(`DROP_EMPTY_CHILD ${n.join('/')} 的孩子「${child.name}」还有子树`)
    return { names: n, parent, child }
  } catch (err) { problems.push(`DROP_EMPTY_CHILD: ${err.message}`); return null }
})

// MERGE 的子节点可能带子树（如 final → final域的内存语义 → 写/读重排序规则），
// 折叠时整棵子树进 tab，删除计数也要按子树算。
const subtreeOf = (node) => {
  const out = []
  const rec = (n) => { out.push(n); for (const c of n.children ?? []) rec(c) }
  rec(node)
  return out
}
for (const p of mergePlans) if (p?.child) p.subtree = subtreeOf(p.child)

// 被删节点
const deleted = []
for (const p of mergePlans) if (p?.subtree) deleted.push(...p.subtree)
for (const p of emptyPlans) if (p?.child) deleted.push(p.child)
for (const p of dropPlans) if (p?.parent) deleted.push(p.parent)
const deletedIds = new Set(deleted.map((n) => n.id))

// 问题库引用检查：引用被删节点的重挂到存活节点
// 注意 DROP 父节点的存活目标是它的孩子，但孩子本身可能也是被删的 DROP 父节点（如 类 → java.lang → Object），
// 所以要沿 DROP 链继续走到真正存活的节点。
const dropByParent = new Map()
for (const p of dropPlans) if (p?.parent && p.child) dropByParent.set(p.parent, p.child)
const survivorOf = (node) => {
  const seen = new Set()
  let cur = node
  while (dropByParent.has(cur)) {
    if (seen.has(cur)) return null
    seen.add(cur)
    cur = dropByParent.get(cur)
  }
  return cur
}
const reanchor = []
for (const q of questions) {
  if (!q.relatedNodeId) continue
  const hit = deleted.find((n) => n.nodeRef === q.relatedNodeId)
  if (!hit) continue
  const plan = mergePlans.find((p) => p?.subtree?.includes(hit)) ?? emptyPlans.find((p) => p?.child === hit)
  const rawSurvivor =
    plan ? plan.parent
      : hoistPlans.find((p) => p?.parent === hit)?.child
        ?? dropByParent.get(hit)
  const survivor = rawSurvivor ? survivorOf(rawSurvivor) : null
  if (!survivor) { problems.push(`问题 ${q.id} 引用的被删节点没有存活目标`); continue }
  reanchor.push({ q, from: hit.nodeRef, to: survivor.nodeRef })
}

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

const beforeCount = count(java)
const removedCount = new Set(deleted.map((n) => n.id)).size
console.log('✅ 预检通过')
console.log(`   MERGE ${mergePlans.length} / HOIST ${hoistPlans.length} / DROP ${dropPlans.length} / DROP_EMPTY_CHILD ${emptyPlans.length}`)
console.log(`   删除节点 ${removedCount}（含 MERGE 子树 ${deleted.length - mergePlans.length - emptyPlans.length - dropPlans.length} 个）；问题重挂 ${reanchor.length}`)
console.log(`   树节点 ${beforeCount} → ${beforeCount - removedCount}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 备份 + 落盘
// ══════════════════════════════════════════════════════════════════════
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDir = path.join('/tmp', `kos-java-chains-backup-${stamp}`)
fs.mkdirSync(backupDir, { recursive: true })
for (const f of FILES) fs.copyFileSync(path.join(DATA, f), path.join(backupDir, f))
console.log(`\n备份：${backupDir}`)

// 1) MERGE：子正文（含整棵子树）进父 tab，删子
for (const p of mergePlans) {
  const text = internalMarkdown(p.child, pool)
  addTab(pool, p.parent, `子主题：${p.child.name}`, text, `merge:${p.child.id}`)
  detach(p.parent, p.child)
}
// 2) DROP_EMPTY_CHILD：删空子
for (const p of emptyPlans) detach(p.parent, p.child)
// 3) HOIST：子提升到父的位置
for (const p of hoistPlans) {
  const parent = p.parent
  const grand = p.grand
  const idx = grand.children.indexOf(parent)
  detach(parent, p.child)
  insertAt(grand, idx + 1, p.child)
}
// 4) DROP：父正文进子 tab，子提升到父的位置，删父
//    从深到浅执行：类 → java.lang → Object 是嵌套链，先处理最深的「类/java.lang」
const dropsDeepestFirst = [...dropPlans].sort((a, b) => b.names.length - a.names.length)
for (const p of dropsDeepestFirst) {
  const parent = p.parent
  const grand = p.grand
  // 嵌套 DROP 链中，上一轮已把更深的孩子提升上来，这里动态取当前唯一孩子
  const child = (parent.children ?? [])[0]
  if (!child) throw new Error(`DROP「${parent.name}」已无孩子`)
  const idx = grand.children.indexOf(parent)
  const text = cardText(pool[parent.nodeRef])
  addTab(pool, child, `上级说明：${parent.name}`, text, `merge:${parent.id}`)
  detach(parent, child)
  detach(grand, parent)
  insertAt(grand, idx, child)
}

// 5) 问题重挂
for (const r of reanchor) {
  r.q.relatedNodeId = r.to
  r.q.updatedAt = Date.now()
}

// 6) 清理彻底删除的 ref
const afterRefs = new Set()
walk(java, (n) => afterRefs.add(n.nodeRef))
const deleteRefs = new Set(deleted.map((n) => n.nodeRef).filter((r) => !afterRefs.has(r)))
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
  console.error('❌ 问题库仍引用被删节点：')
  for (const q of danglingQuestions) console.error(`  - ${q.id}`)
  process.exit(1)
}

// 7) 写盘
writeJsonKeepFormat(path.join(DATA, 'tree-data.json'), tree, hasTrailingNewline(raw['tree-data.json']))
writeJsonKeepFormat(path.join(DATA, 'node-pool.json'), pool, hasTrailingNewline(raw['node-pool.json']))
writeJsonKeepFormat(path.join(DATA, 'concept-blocks.json'), blocks, hasTrailingNewline(raw['concept-blocks.json']))
writeJsonKeepFormat(path.join(DATA, 'knowledge-edges.json'), edges, hasTrailingNewline(raw['knowledge-edges.json']))
writeJsonKeepFormat(path.join(DATA, 'questions.json'), questions, hasTrailingNewline(raw['questions.json']))
const index = buildNodeIndex(pool)
writeJsonKeepFormat(path.join(DATA, 'node-index.json'), index, true)

// ══════════════════════════════════════════════════════════════════════
// 落盘后复核
// ══════════════════════════════════════════════════════════════════════
const tree2 = rdJson('tree-data.json')
const pool2 = rdJson('node-pool.json')
const blocks2 = rdJson('concept-blocks.json')
const edges2 = rdJson('knowledge-edges.json')
const questions2 = rdJson('questions.json')
const root2 = tree2.root ?? tree2
const java2 = findById(root2, JAVA_ROOT_ID)
const post = []

if (!java2) post.push('落盘后找不到 Java 根')
else {
  const afterCount = count(java2)
  if (afterCount !== beforeCount - removedCount) post.push(`树节点 ${afterCount} ≠ 预期 ${beforeCount - removedCount}`)
  // 被删节点不在树里
  const afterIds = new Set()
  walk(java2, (n) => afterIds.add(n.id))
  for (const n of deleted) if (afterIds.has(n.id)) post.push(`被删节点仍在树里：${n.name}`)
  // MERGE：子内容出现在父卡片（含子树正文）
  for (const p of mergePlans) {
    const tabs = pool2[p.parent.nodeRef]?.card?.tabs ?? []
    const tab = tabs.find((t) => t.label === `子主题：${p.child.name}`)
    if (!tab) post.push(`${p.parent.name} 缺子主题 tab「${p.child.name}」`)
    else {
      const childText = internalMarkdown(p.child, pool)
      if (!tab.content.includes(childText.split('\n')[0])) post.push(`${p.parent.name} 的子主题 tab 内容异常`)
    }
  }
  // HOIST：子现在是父的兄弟
  for (const p of hoistPlans) {
    if (!p.grand) continue
    if (!(p.grand.children ?? []).some((c) => c.id === p.child.id)) post.push(`HOIST 后「${p.child.name}」不在「${p.grand.name}」下`)
  }
  // DROP：父正文（若非空）出现在存活节点卡片；存活节点 = 沿 DROP 链走到最底
  for (const p of dropPlans) {
    const survivor = survivorOf(p.child)
    if (!survivor) { post.push(`DROP「${p.parent.name}」没有存活目标`); continue }
    const text = cardText(pool[p.parent.nodeRef])
    if (!text.trim()) continue
    const tabs = pool2[survivor.nodeRef]?.card?.tabs ?? []
    if (!tabs.some((t) => t.label === `上级说明：${p.parent.name}`)) post.push(`${survivor.name} 缺上级说明 tab「${p.parent.name}」`)
  }
}
for (const r of deleteRefs) {
  if (pool2[r]) post.push(`pool 仍含已删 ${r}`)
  if (blocks2.blocks.some((b) => b.nodeId === r)) post.push(`blocks 仍含已删 ${r}`)
  if (edges2.some((e) => e.source === r || e.target === r)) post.push(`edges 仍含已删 ${r}`)
  if (questions2.some((q) => q.relatedNodeId === r)) post.push(`questions 仍引用已删 ${r}`)
}

if (post.length) {
  console.error('❌ 落盘后复核失败：')
  for (const p of post.slice(0, 40)) console.error('  - ' + p)
  process.exit(1)
}
console.log('\n✅ 落盘完成，复核通过')
console.log(`   树节点：${beforeCount} → ${count(java2)}`)
console.log(`   池：${Object.keys(pool2).length}；block：${blocks2.blocks.length}；edge：${beforeEdges} → ${edges2.length}`)
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
