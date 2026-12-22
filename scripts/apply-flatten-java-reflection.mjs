/**
 * Java 目录重构 · 第四刀：拍平反射包层级。
 *
 * 现状：
 *   反射与动态特性 / java.lang.reflect / 类 / 内部类
 *   + 外部引用类型桶（8 个，其中 3 个是集合框架的重复挂载）
 *
 * 处理：
 *   1. 11 个内部类折进类卡片的「内部结构」tab；
 *   2. 去掉 java.lang.reflect 包节点，包正文转进「反射与动态特性」卡片；
 *   3. 35 个类节点按 6 组归位：反射入口 / 成员访问 / 类型系统 / 动态代理 / 反射异常 / 权限；
 *   4. 外部引用：3 个重复挂载删除；RuntimeException 归异常体系；其余 4 个归反射组；
 *   5. 同步清理 pool / node-index / blocks / edges。
 *
 * 用法：
 *   node scripts/apply-flatten-java-reflection.mjs           # 预检
 *   node scripts/apply-flatten-java-reflection.mjs --apply   # 备份 + 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { buildNodeIndex } from './rebuild-node-index.mjs'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'

const JAVA_ROOT_ID = 'tree_1782746457614_osttpr'
const REFLECT = '反射与动态特性'
const PACKAGE = 'java.lang.reflect'
const BUCKET = '外部引用类型'
const FILES = ['tree-data.json', 'node-pool.json', 'concept-blocks.json', 'knowledge-edges.json', 'questions.json']

const GROUP_ORDER = ['反射入口', '成员访问', '类型系统', '动态代理', '反射异常', '权限']
const CLASS_GROUPS = new Map()
const assign = (group, names) => { for (const n of names) CLASS_GROUPS.set(n, group) }
assign('反射入口', ['Array', 'Modifier', 'Member'])
assign('成员访问', ['AccessibleObject', 'AccessFlag', 'Constructor', 'Executable', 'Field', 'Method', 'Parameter', 'RecordComponent'])
assign('类型系统', ['AnnotatedArrayType', 'AnnotatedElement', 'AnnotatedParameterizedType', 'AnnotatedType', 'AnnotatedTypeVariable', 'AnnotatedWildcardType', 'ClassFileFormatVersion', 'GenericArrayType', 'GenericDeclaration', 'ParameterizedType', 'Type', 'TypeVariable', 'WildcardType'])
assign('动态代理', ['InvocationHandler', 'Proxy', 'ProxyGenerator', 'ReflectAccess'])
assign('反射异常', ['GenericSignatureFormatError', 'InaccessibleObjectException', 'InvocationTargetException', 'MalformedParameterizedTypeException', 'MalformedParametersException', 'UndeclaredThrowableException'])
assign('权限', ['ReflectPermission'])

const BUCKET_TARGETS = new Map([
  ['ClassFormatError', '反射异常'],
  ['ReflectiveOperationException', '反射异常'],
  ['BasicPermission', '权限'],
  ['JavaLangReflectAccess', '动态代理'],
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
const addTab = (pool, node, label, content, id) => {
  const p = pool[node.nodeRef]
  if (!p) throw new Error(`pool 缺 ${node.nodeRef}`)
  p.card = p.card ?? {}
  p.card.tabs = p.card.tabs ?? []
  if (p.card.tabs.some((t) => t.label === label)) return
  p.card.tabs.push({ id, label, content })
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
const refl = java ? findTop(java, REFLECT) : null
if (!refl) problems.push(`找不到「${REFLECT}」`)

let pkg, bucket, workflow, classNode
try {
  pkg = direct(refl, PACKAGE)
  bucket = direct(refl, BUCKET)
  workflow = direct(refl, '工作流程')
  classNode = direct(refl, 'java.lang.Class<T>')
} catch (err) { problems.push(err.message) }

const classNodes = []
const innerNodes = []
if (pkg) {
  for (const c of pkg.children ?? []) {
    classNodes.push(c)
    const rec = (n) => { for (const k of n.children ?? []) { innerNodes.push(k); rec(k) } }
    rec(c)
  }
}
const bucketNodes = bucket?.children ?? []
const bucketSnapshot = [...bucketNodes]
if (classNodes.length !== 35) problems.push(`反射类节点 ${classNodes.length} ≠ 35`)
if (innerNodes.length !== 11) problems.push(`反射内部类 ${innerNodes.length} ≠ 11`)
if (bucketNodes.length !== 8) problems.push(`反射外部引用 ${bucketNodes.length} ≠ 8`)
for (const name of CLASS_GROUPS.keys()) {
  if (!classNodes.some((c) => c.name === name)) problems.push(`反射类节点缺失：${name}`)
}
for (const name of BUCKET_TARGETS.keys()) {
  if (!bucketNodes.some((c) => c.name === name)) problems.push(`外部引用缺失：${name}`)
}

// 重复挂载：Serializable / AbstractSet / Iterator 应已在别处存在
const mounts = new Map()
walk(java, (n) => {
  if (!mounts.has(n.nodeRef)) mounts.set(n.nodeRef, [])
  mounts.get(n.nodeRef).push(n)
})
const pkgNodes = new Set()
if (pkg) walk(pkg, (n) => pkgNodes.add(n))
const bucketNodeSet = new Set(bucketNodes)
const hasOutsideMount = (ref) => (mounts.get(ref) ?? []).some((n) => !pkgNodes.has(n) && !bucketNodeSet.has(n))
const duplicateBucket = bucketNodes.filter((n) => hasOutsideMount(n.nodeRef))
if (duplicateBucket.length !== 2) problems.push(`重复外部引用 ${duplicateBucket.length} ≠ 2`)
// Iterator 是桶里独有的 stub（49 字），与集合框架的 Iterator 概念重复，直接丢弃
const DROP_BUCKET = new Set(['Iterator'])
for (const name of DROP_BUCKET) {
  if (!bucketNodes.some((c) => c.name === name)) problems.push(`待丢弃外部引用缺失：${name}`)
}

const innerRefs = new Set(innerNodes.map((n) => n.nodeRef))
const questionHits = questions.filter((q) => innerRefs.has(q.relatedNodeId))
if (questionHits.length) problems.push(`问题库引用了内部类：${questionHits.map((q) => q.id).join(', ')}`)

for (const cls of classNodes) {
  if ((pool[cls.nodeRef]?.card?.tabs ?? []).some((t) => t.label === '内部结构')) {
    problems.push(`${cls.name} 已有「内部结构」tab，疑似重复执行`)
  }
}
for (const name of GROUP_ORDER) {
  if ((refl?.children ?? []).some((c) => c.name === name)) problems.push(`反射下已存在组「${name}」`)
}

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

const beforeCount = count(java)
const removedTreeNodes = innerNodes.length + 1 + 1 + duplicateBucket.length + DROP_BUCKET.size
console.log('✅ 预检通过')
console.log(`   反射：${count(refl)} 节点；类 ${classNodes.length}，内部类 ${innerNodes.length}，外部引用 ${bucketNodes.length}`)
console.log(`   重复外部引用：${duplicateBucket.map((n) => n.name).join('、')}；丢弃 stub：${[...DROP_BUCKET].join('、')}`)
console.log(`   新建 6 组；删除内部类/包/桶/重复共 ${removedTreeNodes}`)
console.log(`   树节点 ${beforeCount} → ${beforeCount - removedTreeNodes + GROUP_ORDER.length}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 备份 + 落盘
// ══════════════════════════════════════════════════════════════════════
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDir = path.join('/tmp', `kos-java-reflection-backup-${stamp}`)
fs.mkdirSync(backupDir, { recursive: true })
for (const f of FILES) fs.copyFileSync(path.join(DATA, f), path.join(backupDir, f))
console.log(`\n备份：${backupDir}`)

// 1) 内部类折进类卡片
// 先记下内部类 ref：下面会清空 children，步骤 10 再遍历就收集不到，
// 这些 ref 会漏出 deleteRefs，残留在 pool / blocks / edges。
const foldedInnerRefs = new Set(innerNodes.map((n) => n.nodeRef))
let folded = 0
for (const cls of classNodes) {
  if (!(cls.children ?? []).length) continue
  const content = (cls.children ?? []).map((c) => internalMarkdown(c, pool)).join('\n\n')
  addTab(pool, cls, '内部结构', content, `internal:${cls.id}`)
  folded += 1
  cls.children = []
}

// 2) 包正文转进反射根
const pkgText = cardText(pool[pkg.nodeRef])
if (pkgText) addTab(pool, refl, '合并说明：java.lang.reflect', pkgText, `merge:${refl.id}:reflect`)

// 3) 类节点从包摘下
for (const cls of classNodes) detach(pkg, cls)
// 4) 外部引用摘下（遍历快照，避免 splice 活数组跳过元素）
for (const n of bucketSnapshot) detach(bucket, n)

// 5) 创建 6 个组节点
const groups = new Map()
const groupRefs = []
for (let i = 0; i < GROUP_ORDER.length; i += 1) {
  const name = GROUP_ORDER[i]
  const id = `tree_reflect_group_${i}_${Date.now()}`
  const ref = `k_reflect_group_${i}_${Date.now()}`
  const node = { id, name, count: 0, nodeRef: ref, children: [] }
  pool[ref] = { id: ref, label: name, tags: [], card: { nodeId: ref, title: name, tabs: [] } }
  groups.set(name, node)
  groupRefs.push(ref)
}

// 6) 归位类节点
for (const cls of classNodes) attach(groups.get(CLASS_GROUPS.get(cls.name)), cls)
// 7) 归位外部引用
for (const n of bucketSnapshot) {
  if (duplicateBucket.includes(n)) continue
  if (DROP_BUCKET.has(n.name)) continue
  if (n.name === 'RuntimeException') attach(findTop(java, '异常体系'), n)
  else if (BUCKET_TARGETS.has(n.name)) attach(groups.get(BUCKET_TARGETS.get(n.name)), n)
  else problems.push(`外部引用没有归位目标：${n.name}`)
}
// 8) 工作流程 / Class<T> 归反射入口
attach(groups.get('反射入口'), workflow)
attach(groups.get('反射入口'), classNode)

// 9) 反射根 = 6 组
refl.children = GROUP_ORDER.map((name) => groups.get(name))

// 10) 清理
const afterRefs = new Set()
walk(java, (n) => afterRefs.add(n.nodeRef))
const originalRefs = new Set(foldedInnerRefs)
if (pkg) walk(pkg, (n) => originalRefs.add(n.nodeRef))
originalRefs.add(bucket.nodeRef)
for (const n of duplicateBucket) originalRefs.add(n.nodeRef)
for (const n of bucketSnapshot) if (DROP_BUCKET.has(n.name)) originalRefs.add(n.nodeRef)
const deleteRefs = new Set([...originalRefs].filter((r) => !afterRefs.has(r)))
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

// 11) 写盘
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
const refl2 = java2 ? findTop(java2, REFLECT) : null
const post = []

if (!java2) post.push('落盘后找不到 Java 根')
if (!refl2) post.push(`落盘后找不到「${REFLECT}」`)
if (refl2) {
  const names = (refl2.children ?? []).map((c) => c.name)
  if (JSON.stringify(names) !== JSON.stringify(GROUP_ORDER)) post.push(`反射分组顺序不一致：${names.join('、')}`)
  for (const name of GROUP_ORDER) {
    const g = (refl2.children ?? []).find((c) => c.name === name)
    if (!g) post.push(`缺组「${name}」`)
    else if (!(g.children ?? []).length) post.push(`组「${name}」为空`)
  }
  for (const [name, group] of CLASS_GROUPS) {
    const g = (refl2.children ?? []).find((c) => c.name === group)
    const ref = classNodes.find((c) => c.name === name)?.nodeRef
    if (!ref) { post.push(`类节点缺失：${name}`); continue }
    if (!(g?.children ?? []).some((c) => c.nodeRef === ref)) post.push(`${name} 不在「${group}」下`)
  }
  if ((refl2.children ?? []).some((c) => c.name === PACKAGE || c.name === BUCKET)) {
    post.push('反射下仍有包/外部引用节点')
  }
  const afterCount = count(java2)
  if (afterCount !== beforeCount - removedTreeNodes + GROUP_ORDER.length) {
    post.push(`树节点 ${afterCount} ≠ 预期 ${beforeCount - removedTreeNodes + GROUP_ORDER.length}`)
  }
}
for (const r of deleteRefs) {
  if (pool2[r]) post.push(`pool 仍含已删 ${r}`)
  if (blocks2.blocks.some((b) => b.nodeId === r)) post.push(`blocks 仍含已删 ${r}`)
  if (edges2.some((e) => e.source === r || e.target === r)) post.push(`edges 仍含已删 ${r}`)
}
// 抽查内部结构
for (const name of ['AccessFlag', 'Proxy', 'ProxyGenerator']) {
  const cls = classNodes.find((c) => c.name === name)
  const tab = (pool2[cls?.nodeRef]?.card?.tabs ?? []).find((t) => t.label === '内部结构')
  if (!tab) post.push(`${name} 缺「内部结构」tab`)
}

if (post.length) {
  console.error('❌ 落盘后复核失败：')
  for (const p of post.slice(0, 40)) console.error('  - ' + p)
  process.exit(1)
}
console.log('\n✅ 落盘完成，复核通过')
console.log(`   反射：${GROUP_ORDER.length} 组，${count(refl2)} 节点`)
console.log(`   树节点：${beforeCount} → ${count(java2)}`)
console.log(`   池：${Object.keys(pool2).length}；block：${blocks2.blocks.length}；edge：${beforeEdges} → ${edges2.length}`)
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
