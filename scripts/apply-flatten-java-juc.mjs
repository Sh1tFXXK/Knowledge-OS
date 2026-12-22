/**
 * Java 目录重构 · 第二刀：拍平 JUC 包层级。
 *
 * 现状：
 *   并发编程 / juc / concurrent / java.util.concurrent[.locks|.atomic] / 类 / 内部类
 *   共 380 节点，其中 94 个类节点、246 个内部类节点、5 个包/容器节点、35 个外部引用。
 *
 * 处理：
 *   1. 每个类节点的全部后代（内部类）折进该类卡片的「内部结构」tab，树里删除；
 *   2. 去掉 juc / concurrent / java.util.concurrent / .locks / .atomic 五层包节点；
 *   3. 类节点：9 个在别处已有规范挂载的，只删 JUC 这一份；其余 85 个暂时挂到「并发编程」下，
 *      下一刀再按概念组归位；
 *   4. 外部引用类型桶：20 个已有规范挂载的删除，15 个唯一的按域归位；
 *   5. 同步清理被删节点的 pool / node-index / concept-blocks / knowledge-edges。
 *
 * 正文不丢：内部类的 rootContent + tabs 全部写入父类卡片的「内部结构」tab。
 *
 * 用法：
 *   node scripts/apply-flatten-java-juc.mjs           # 预检
 *   node scripts/apply-flatten-java-juc.mjs --apply   # 备份 + 落盘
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
const PACKAGE_NAMES = ['java.util.concurrent', 'java.util.concurrent.locks', 'java.util.concurrent.atomic']
const BUCKET = '外部引用类型'

const FILES = ['tree-data.json', 'node-pool.json', 'concept-blocks.json', 'knowledge-edges.json', 'questions.json']

// 唯一外部引用的归位
const UNIQUE_TARGETS = new Map([
  ['AutoCloseable', '异常体系'],
  ['IllegalStateException', '异常体系'],
  ['Comparable', '集合框架'],
  ['Enumeration', '集合框架'],
  ['ListIterator', '集合框架'],
  ['Entry', '集合框架'],
  ['Spliterator', '集合框架'],
  ['Number', '数据类型'],
  ['Runnable', '并发编程'],
  ['Thread', '并发编程'],
  ['ThreadContainer', '并发编程'],
  ['WeakReference', 'JVM 执行系统'],
  ['Random', '平台与生态'],
  ['BiConsumer', '函数式与 Stream'],
  ['Supplier', '函数式与 Stream'],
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

const walk = (root, visit, pathArr = []) => {
  visit(root, pathArr)
  for (const c of root.children ?? []) walk(c, visit, [...pathArr, root.name])
}
const findById = (root, id) => {
  let hit = null
  walk(root, (n) => { if (n.id === id) hit = n })
  return hit
}
const findTop = (java, name) => (java.children ?? []).find((c) => c.name === name)
const detach = (parent, node) => {
  const kids = parent.children ?? []
  const i = kids.indexOf(node)
  if (i < 0) throw new Error(`「${node.name}」不是「${parent.name}」的直接子节点`)
  kids.splice(i, 1)
}
const attach = (parent, node) => {
  parent.children = parent.children ?? []
  if (parent.children.includes(node)) throw new Error(`「${node.name}」已挂在「${parent.name}」下`)
  parent.children.push(node)
}
const count = (n) => 1 + (n.children ?? []).reduce((s, c) => s + count(c), 0)

const cardText = (p) => {
  if (!p?.card) return ''
  const parts = []
  if (typeof p.card.rootContent === 'string' && p.card.rootContent.trim()) parts.push(p.card.rootContent.trim())
  for (const t of p.card.tabs ?? []) if (typeof t.content === 'string' && t.content.trim()) parts.push(t.content.trim())
  return parts.join('\n\n')
}

function internalMarkdown(node, pool, depth = 0) {
  const heading = '#'.repeat(Math.min(3 + depth, 6))
  const parts = [`${heading} ${node.name}`]
  const text = cardText(pool[node.nodeRef])
  if (text) parts.push(text)
  for (const c of node.children ?? []) parts.push(internalMarkdown(c, pool, depth + 1))
  return parts.join('\n\n')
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
const concurrency = java ? findTop(java, CONCURRENCY) : null
if (!concurrency) problems.push(`找不到「${CONCURRENCY}」`)

const juc = concurrency ? (concurrency.children ?? []).find((c) => c.name === 'juc') : null
if (!juc) problems.push('找不到 juc')
const concurrent = juc ? (juc.children ?? []).find((c) => c.name === 'concurrent') : null
if (!concurrent) problems.push('找不到 concurrent')
const bucket = concurrent ? (concurrent.children ?? []).find((c) => c.name === BUCKET) : null
if (!bucket) problems.push(`找不到 ${BUCKET}`)

const packageNodes = []
const classNodes = []
const innerNodes = []
const bucketNodes = []
if (concurrent) {
  for (const name of PACKAGE_NAMES) {
    const pkg = (concurrent.children ?? []).find((c) => c.name === name)
    if (!pkg) { problems.push(`找不到包节点 ${name}`); continue }
    packageNodes.push(pkg)
    for (const cls of pkg.children ?? []) {
      classNodes.push(cls)
      const rec = (n) => { for (const k of n.children ?? []) { innerNodes.push(k); rec(k) } }
      rec(cls)
    }
  }
  for (const c of bucket.children ?? []) bucketNodes.push(c)
}

const innerRefs = new Set(innerNodes.map((n) => n.nodeRef))
const classRefs = new Set(classNodes.map((n) => n.nodeRef))
const bucketRefs = new Set(bucketNodes.map((n) => n.nodeRef))
const jucRefs = new Set()
if (juc) walk(juc, (n) => jucRefs.add(n.nodeRef))
const jucNodeSet = new Set()
if (juc) walk(juc, (n) => jucNodeSet.add(n))

// 每个 nodeRef 在树里的挂载点（对象身份）
const mounts = new Map()
walk(java, (n) => {
  if (!mounts.has(n.nodeRef)) mounts.set(n.nodeRef, [])
  mounts.get(n.nodeRef).push(n)
})
const hasOutsideMount = (ref) => (mounts.get(ref) ?? []).some((n) => !jucNodeSet.has(n))

if (classNodes.length !== 94) problems.push(`类节点 ${classNodes.length} ≠ 94`)
if (innerNodes.length !== 246) problems.push(`内部类节点 ${innerNodes.length} ≠ 246`)
if (bucketNodes.length !== 34) problems.push(`外部引用 ${bucketNodes.length} ≠ 34`)
if (innerRefs.size !== innerNodes.length) problems.push('内部类 nodeRef 有重复，预期一一对应')

const duplicateClasses = classNodes.filter((n) => hasOutsideMount(n.nodeRef))
const uniqueClasses = classNodes.filter((n) => !hasOutsideMount(n.nodeRef))
const duplicateBucket = bucketNodes.filter((n) => hasOutsideMount(n.nodeRef))
const uniqueBucket = bucketNodes.filter((n) => !hasOutsideMount(n.nodeRef))
if (duplicateClasses.length !== 9) problems.push(`重复挂载类节点 ${duplicateClasses.length} ≠ 9`)
if (uniqueBucket.length !== 15) problems.push(`唯一外部引用 ${uniqueBucket.length} ≠ 15`)
for (const n of uniqueBucket) {
  if (!UNIQUE_TARGETS.has(n.name)) problems.push(`唯一外部引用没有归位目标：${n.name}`)
}

// 内部类不应被问题库引用
const questionHits = questions.filter((q) => innerRefs.has(q.relatedNodeId))
if (questionHits.length) problems.push(`问题库引用了内部类：${questionHits.map((q) => q.id).join(', ')}`)

// 类卡片不应已有「内部结构」tab
for (const cls of classNodes) {
  const p = pool[cls.nodeRef]
  if (!p) { problems.push(`pool 缺类节点 ${cls.name} (${cls.nodeRef})`); continue }
  if ((p.card?.tabs ?? []).some((t) => t.label === '内部结构')) {
    problems.push(`${cls.name} 已有「内部结构」tab，疑似重复执行`)
  }
}

// 目标顶层存在
for (const target of new Set([...UNIQUE_TARGETS.values(), CONCURRENCY])) {
  if (!findTop(java, target)) problems.push(`找不到归位目标「${target}」`)
}

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

const beforeTreeCount = count(java)
const beforePool = Object.keys(pool).length
console.log('✅ 预检通过')
console.log(`   juc 子树：${count(juc)} 节点；类节点 ${classNodes.length}，内部类 ${innerNodes.length}`)
console.log(`   类节点：唯一 ${uniqueClasses.length}，重复挂载 ${duplicateClasses.length}`)
console.log(`   外部引用：唯一 ${uniqueBucket.length}，重复 ${duplicateBucket.length}`)
console.log(`   预计删除：内部类 ${innerNodes.length} + 包/容器 ${packageNodes.length + 2} + 桶 1 + 重复类 ${duplicateClasses.length} + 重复引用 ${duplicateBucket.length}`)
console.log(`   树节点 ${beforeTreeCount} → 约 ${beforeTreeCount - (innerNodes.length + packageNodes.length + 2 + 1 + duplicateClasses.length + duplicateBucket.length)}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 备份 + 落盘
// ══════════════════════════════════════════════════════════════════════
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDir = path.join('/tmp', `kos-java-juc-backup-${stamp}`)
fs.mkdirSync(backupDir, { recursive: true })
for (const f of FILES) fs.copyFileSync(path.join(DATA, f), path.join(backupDir, f))
console.log(`\n备份：${backupDir}`)

// 1) 内部类折进类卡片，类变叶子
let foldedTabs = 0
for (const cls of classNodes) {
  if (!(cls.children ?? []).length) continue
  const p = pool[cls.nodeRef]
  p.card = p.card ?? {}
  p.card.tabs = p.card.tabs ?? []
  const content = (cls.children ?? []).map((c) => internalMarkdown(c, pool)).join('\n\n')
  p.card.tabs.push({
    id: `internal:${cls.id}`,
    label: '内部结构',
    content,
  })
  foldedTabs += 1
  cls.children = []
}

// 2) 类节点从包节点摘下
for (const pkg of packageNodes) {
  for (const cls of [...(pkg.children ?? [])]) detach(pkg, cls)
}

// 3) 唯一外部引用从桶摘下并归位
for (const n of uniqueBucket) {
  detach(bucket, n)
  attach(findTop(java, UNIQUE_TARGETS.get(n.name)), n)
}

// 4) 整个 juc 子树摘掉
detach(concurrency, juc)

// 5) 类节点：重复的丢弃（规范挂载已在别处），唯一的挂到并发编程下
for (const cls of uniqueClasses) attach(concurrency, cls)
// duplicateClasses 不再挂载

// 6) 计算真正需要删除的 nodeRef（原 juc 子树里、处理后树中已不存在的）
const afterRefs = new Set()
walk(java, (n) => afterRefs.add(n.nodeRef))
const deleteRefs = new Set([...jucRefs].filter((r) => !afterRefs.has(r)))
const deletedBlockIds = new Set(
  blocks.blocks.filter((b) => deleteRefs.has(b.nodeId)).map((b) => b.id),
)

// 7) 清理 pool / blocks / connections / edges
for (const r of deleteRefs) delete pool[r]
blocks.blocks = blocks.blocks.filter((b) => !deleteRefs.has(b.nodeId))
blocks.connections = blocks.connections.filter(
  (c) => !deletedBlockIds.has(c.sourceBlockId) && !deletedBlockIds.has(c.targetBlockId),
)
const beforeEdges = edges.length
const keptEdges = edges.filter((e) => !deleteRefs.has(e.source) && !deleteRefs.has(e.target))
edges.length = 0
edges.push(...keptEdges)

// 8) 问题库若引用被删节点，直接报错（预检已查内部类，这里兜底）
const danglingQuestions = questions.filter((q) => deleteRefs.has(q.relatedNodeId))
if (danglingQuestions.length) {
  console.error('❌ 问题库引用了将被删除的节点：')
  for (const q of danglingQuestions) console.error(`  - ${q.id} ${q.text}`)
  process.exit(1)
}

// 9) 写盘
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
  for (const name of ['juc', 'concurrent', ...PACKAGE_NAMES, BUCKET]) {
    if ((con2.children ?? []).some((c) => c.name === name)) post.push(`并发编程下仍有「${name}」`)
  }
}
for (const r of deleteRefs) {
  if (pool2[r]) post.push(`pool 仍含已删 ${r}`)
  if (blocks2.blocks.some((b) => b.nodeId === r)) post.push(`blocks 仍含已删 ${r}`)
  if (edges2.some((e) => e.source === r || e.target === r)) post.push(`edges 仍含已删 ${r}`)
}
for (const cls of uniqueClasses) {
  if (!(con2?.children ?? []).some((c) => c.id === cls.id)) post.push(`唯一类节点未挂到并发编程：${cls.name}`)
}
for (const n of uniqueBucket) {
  const target = findTop(java2, UNIQUE_TARGETS.get(n.name))
  if (!(target?.children ?? []).some((c) => c.id === n.id)) {
    post.push(`唯一外部引用未归位：${n.name}`)
  }
}
for (const cls of classNodes) {
  if (!pool2[cls.nodeRef]) post.push(`pool 缺类节点 ${cls.name}`)
}
// 抽查内部结构 tab
const sample = ['ConcurrentHashMap', 'CompletableFuture', 'ReentrantReadWriteLock', 'LongAdder']
for (const name of sample) {
  const cls = classNodes.find((c) => c.name === name)
  if (!cls) { post.push(`抽查类节点缺失：${name}`); continue }
  const tab = (pool2[cls.nodeRef]?.card?.tabs ?? []).find((t) => t.label === '内部结构')
  if (!tab) post.push(`${name} 缺「内部结构」tab`)
  else if (!tab.content.includes(cls.children?.[0]?.name ?? '\u0000')) {
    // cls.children 已清空，用原节点名做弱校验：至少应包含一个已知内部类名
    const known = { ConcurrentHashMap: 'MapReduceKeysTask', CompletableFuture: 'UniApply', ReentrantReadWriteLock: 'FairSync', LongAdder: 'SerializationProxy' }[name]
    if (known && !tab.content.includes(known)) post.push(`${name} 的「内部结构」tab 缺 ${known}`)
  }
}
const afterTreeCount = count(java2)
const removedTreeNodes =
  innerNodes.length + packageNodes.length + 2 + 1 + duplicateClasses.length + duplicateBucket.length
if (afterTreeCount !== beforeTreeCount - removedTreeNodes) {
  post.push(`树节点 ${afterTreeCount} ≠ 预期 ${beforeTreeCount - removedTreeNodes}（删除树节点 ${removedTreeNodes}）`)
}

if (post.length) {
  console.error('❌ 落盘后复核失败：')
  for (const p of post.slice(0, 30)) console.error('  - ' + p)
  process.exit(1)
}
console.log('\n✅ 落盘完成，复核通过')
console.log(`   树节点：${beforeTreeCount} → ${afterTreeCount}（删除 ${deleteRefs.size} 个 ref）`)
console.log(`   池：${beforePool} → ${Object.keys(pool2).length}`)
console.log(`   block：${blocks.blocks.length}；edge：${beforeEdges} → ${edges2.length}`)
console.log(`   内部类折进 ${foldedTabs} 个类卡片的「内部结构」tab`)
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
