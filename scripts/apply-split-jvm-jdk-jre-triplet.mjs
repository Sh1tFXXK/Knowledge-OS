/**
 * 拆分复合节点「JVM/JRE/JDK」（用户 2026-12-08 裁决）：
 *   k_jvm_jdk_jre 应该拆成三个节点。
 *
 * 树里三个概念本来就各自存在：
 *   jvm → k_1782749694486_vyrfzy（执行系统 / jvm）
 *   JRE → k_1783184196932_cpprvi（执行系统 / JRE）
 *   JDK → k_1783184152399_h2bnjm（执行系统 / JDK）
 * 所以不新建节点，只把复合卡的包含关系并入三者，然后删除复合节点。
 *
 * 用法：
 *   node scripts/apply-split-jvm-jdk-jre-triplet.mjs           # 预检（不写 data）
 *   node scripts/apply-split-jvm-jdk-jre-triplet.mjs --apply   # 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'

const SOURCE_ID = 'k_jvm_jdk_jre'
const SOURCE_TREE_ID = 'tree_jvm_jdk_jre'
const HOST_TREE_ID = 'tree_1782749694516_2ntoss'
const HOST_EXPECTED_CHILDREN_BEFORE = 16
const HOST_EXPECTED_CHILDREN_AFTER = 15

const BLOCK_ID = 'java_k_jvm_jdk_jre'
const CONNECTION_ID = 'conn_cat_java_k_1784337564414_gfzbco_java_k_jvm_jdk_jre'
const EDGE_ID = 'treebind:tree_1782749694516_2ntoss:tree_jvm_jdk_jre'

const FILES = ['tree-data.json', 'node-pool.json', 'node-index.json', 'concept-blocks.json', 'knowledge-edges.json', 'questions.json']
const QUESTION_ID = 'q_jvm_16_jdk_jre'
const QUESTION_REANCHOR_ID = 'k_1782749694486_vyrfzy'

const JVM_TEXT = [
  '## 与 JRE、JDK 的包含关系',
  '',
  '- JVM 是虚拟机，负责把字节码解释/编译为机器指令。',
  '- JRE 包含 JVM 与核心类库（`rt.jar`）。',
  '- JDK 包含 JRE 与开发工具（`javac`、`jdb` 等）。',
  '- 包含关系：`JDK > JRE > JVM`。',
].join('\n')

const JRE_TEXT = [
  '## 与 JVM、JDK 的包含关系',
  '',
  '- JRE 包含 JVM 与核心类库（`rt.jar`）。',
  '- JDK 包含 JRE 与开发工具（`javac`、`jdb` 等）。',
  '- 包含关系：`JDK > JRE > JVM`。',
].join('\n')

const JDK_TEXT = [
  '## 与 JVM、JRE 的包含关系',
  '',
  '- JDK 包含 JRE 与开发工具（`javac`、`jdb` 等）。',
  '- JRE 包含 JVM 与核心类库（`rt.jar`）。',
  '- 包含关系：`JDK > JRE > JVM`。',
].join('\n')

const MERGES = [
  { targetId: 'k_1782749694486_vyrfzy', field: 'rootContent', marker: '## 与 JRE、JDK 的包含关系', text: JVM_TEXT },
  { targetId: 'k_1783184196932_cpprvi', field: 'rootContent', marker: '## 与 JVM、JDK 的包含关系', text: JRE_TEXT },
  { targetId: 'k_1783184152399_h2bnjm', field: 'rootContent', marker: '## 与 JVM、JRE 的包含关系', text: JDK_TEXT },
]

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

// ── 预检 ────────────────────────────────────────────────────────────────
const raw = Object.fromEntries(FILES.map((f) => [f, rd(f)]))
const tree = clone(JSON.parse(raw['tree-data.json']))
const pool = clone(JSON.parse(raw['node-pool.json']))
const index = clone(JSON.parse(raw['node-index.json']))
const blocks = clone(JSON.parse(raw['concept-blocks.json']))
const edges = clone(JSON.parse(raw['knowledge-edges.json']))
const questions = clone(JSON.parse(raw['questions.json']))

const problems = []

const hit = findTreeById(tree.root ?? tree, SOURCE_TREE_ID)
if (!hit) problems.push(`tree 缺 ${SOURCE_TREE_ID}`)
else {
  if (hit.node.nodeRef !== SOURCE_ID) problems.push(`${SOURCE_TREE_ID} nodeRef ${hit.node.nodeRef} ≠ ${SOURCE_ID}`)
  if ((hit.node.children ?? []).length !== 0) problems.push(`${SOURCE_TREE_ID} 不是叶子`)
  if (hit.parent?.id !== HOST_TREE_ID) problems.push(`${SOURCE_TREE_ID} 的父是 ${hit.parent?.id}，不是 ${HOST_TREE_ID}`)
}
if (!pool[SOURCE_ID]) problems.push(`node-pool 缺 ${SOURCE_ID}`)
if (!Object.prototype.hasOwnProperty.call(index, SOURCE_ID)) problems.push(`node-index 缺 ${SOURCE_ID}`)
if (!blocks.blocks.some((b) => b.id === BLOCK_ID)) problems.push(`concept-blocks 缺 ${BLOCK_ID}`)
if (!blocks.connections.some((c) => c.id === CONNECTION_ID)) problems.push(`concept-blocks 缺 ${CONNECTION_ID}`)
if (!edges.some((e) => e.id === EDGE_ID)) problems.push(`knowledge-edges 缺 ${EDGE_ID}`)

const questionRefs = questions.filter((q) => JSON.stringify(q).includes(SOURCE_ID))
if (questionRefs.length !== 1) problems.push(`questions 引用 ${SOURCE_ID} 的条数 ${questionRefs.length} ≠ 1`)
else {
  const q = questionRefs[0]
  if (q.id !== QUESTION_ID) problems.push(`引用问题的 id ${q.id} ≠ ${QUESTION_ID}`)
  if (q.relatedNodeId !== SOURCE_ID) problems.push(`${QUESTION_ID} 的 relatedNodeId ${q.relatedNodeId} ≠ ${SOURCE_ID}`)
}
if (!pool[QUESTION_REANCHOR_ID]) problems.push(`问题重挂目标缺 ${QUESTION_REANCHOR_ID}`)

const host = findTreeById(tree.root ?? tree, HOST_TREE_ID)
if (!host) problems.push(`找不到宿主 ${HOST_TREE_ID}`)
else if ((host.node.children ?? []).length !== HOST_EXPECTED_CHILDREN_BEFORE) {
  problems.push(`宿主子数 ${(host.node.children ?? []).length} ≠ ${HOST_EXPECTED_CHILDREN_BEFORE}`)
}

const sourceText = [
  String(pool[SOURCE_ID]?.card?.rootContent ?? ''),
  ...((pool[SOURCE_ID]?.card?.tabs ?? []).map((t) => String(t.content ?? ''))),
].join('\n')
for (const phrase of ['层级包含关系', 'rt.jar', 'javac']) {
  if (!sourceText.includes(phrase)) problems.push(`来源正文缺校验词「${phrase}」`)
}

for (const m of MERGES) {
  const node = pool[m.targetId]
  if (!node) { problems.push(`目标缺 ${m.targetId}`); continue }
  const current = m.field === 'rootContent' ? node.card?.rootContent : tabOf(node, m.field)?.content
  if (typeof current !== 'string') { problems.push(`${m.targetId} 缺字段 ${m.field}`); continue }
  if (current.includes(m.marker)) problems.push(`${m.targetId} 已含标记「${m.marker}」，疑似重复执行`)
}

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

console.log('✅ 预检通过')
console.log('   拆分：JVM/JRE/JDK → jvm / JRE / JDK（三者均为既有节点）')
console.log('   删除：1 个 tree 叶子 / 1 个 pool 实体 / 1 条 index / 1 个 block / 1 条 connection / 1 条 treebind 边')
console.log(`   问题重挂：${QUESTION_ID} → ${QUESTION_REANCHOR_ID}`)
console.log(`   宿主子数：${HOST_EXPECTED_CHILDREN_BEFORE} → ${HOST_EXPECTED_CHILDREN_AFTER}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ── 落盘 ────────────────────────────────────────────────────────────────
for (const m of MERGES) {
  const node = pool[m.targetId]
  const current = m.field === 'rootContent' ? node.card.rootContent : tabOf(node, m.field).content
  const next = current.trimEnd() + '\n\n' + m.text.trim() + '\n'
  if (m.field === 'rootContent') node.card.rootContent = next
  else tabOf(node, m.field).content = next
}

detachChild(hit.parent, SOURCE_TREE_ID)
delete pool[SOURCE_ID]
delete index[SOURCE_ID]
blocks.blocks = blocks.blocks.filter((b) => b.id !== BLOCK_ID)
blocks.connections = blocks.connections.filter((c) => c.id !== CONNECTION_ID)
const remainingEdges = edges.filter((e) => e.id !== EDGE_ID)
edges.length = 0
edges.push(...remainingEdges)

const question = questions.find((q) => q.id === QUESTION_ID)
if (!question) throw new Error('找不到 ' + QUESTION_ID)
question.relatedNodeId = QUESTION_REANCHOR_ID
question.updatedAt = Date.now()

writeJsonKeepFormat(path.join(DATA, 'node-pool.json'), pool, hasTrailingNewline(raw['node-pool.json']))
writeJsonKeepFormat(path.join(DATA, 'tree-data.json'), tree, hasTrailingNewline(raw['tree-data.json']))
writeJsonKeepFormat(path.join(DATA, 'node-index.json'), index, hasTrailingNewline(raw['node-index.json']))
writeJsonKeepFormat(path.join(DATA, 'concept-blocks.json'), blocks, hasTrailingNewline(raw['concept-blocks.json']))
writeJsonKeepFormat(path.join(DATA, 'knowledge-edges.json'), edges, hasTrailingNewline(raw['knowledge-edges.json']))
writeJsonKeepFormat(path.join(DATA, 'questions.json'), questions, hasTrailingNewline(raw['questions.json']))

// ── 落盘后复核 ──────────────────────────────────────────────────────────
const pool2 = rdJson('node-pool.json')
const tree2 = rdJson('tree-data.json')
const index2 = rdJson('node-index.json')
const blocks2 = rdJson('concept-blocks.json')
const edges2 = rdJson('knowledge-edges.json')
const questions2 = rdJson('questions.json')
const post = []

if (pool2[SOURCE_ID]) post.push(`pool 仍含 ${SOURCE_ID}`)
if (Object.prototype.hasOwnProperty.call(index2, SOURCE_ID)) post.push(`index 仍含 ${SOURCE_ID}`)
if (findTreeById(tree2.root ?? tree2, SOURCE_TREE_ID)) post.push(`tree 仍含 ${SOURCE_TREE_ID}`)
if (blocks2.blocks.some((b) => b.id === BLOCK_ID)) post.push(`blocks 仍含 ${BLOCK_ID}`)
if (blocks2.connections.some((c) => c.id === CONNECTION_ID)) post.push(`connections 仍含 ${CONNECTION_ID}`)
if (edges2.some((e) => e.id === EDGE_ID)) post.push(`edges 仍含 ${EDGE_ID}`)
if (questions2.some((q) => JSON.stringify(q).includes(SOURCE_ID))) post.push(`questions 仍引用 ${SOURCE_ID}`)
if (questions2.find((q) => q.id === QUESTION_ID)?.relatedNodeId !== QUESTION_REANCHOR_ID) {
  post.push(`${QUESTION_ID} 未重挂到 ${QUESTION_REANCHOR_ID}`)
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
