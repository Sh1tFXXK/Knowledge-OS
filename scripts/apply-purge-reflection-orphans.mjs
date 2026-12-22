/**
 * Java 目录重构 · 补刀：清掉反射拍平漏删的 11 个内部类。
 *
 * apply-flatten-java-reflection.mjs 先把类节点从包节点摘下、清空 children，
 * 再遍历包节点收集 originalRefs，导致这 11 个内部类的 nodeRef 漏出 deleteRefs，
 * 残留在 node-pool / concept-blocks / knowledge-edges 里。
 * 它们的正文已折进父类卡片的「内部结构」tab，问题库无引用。
 *
 * 用法：
 *   node scripts/apply-purge-reflection-orphans.mjs           # 预检
 *   node scripts/apply-purge-reflection-orphans.mjs --apply   # 备份 + 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { buildNodeIndex } from './rebuild-node-index.mjs'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'
const FILES = ['node-pool.json', 'concept-blocks.json', 'knowledge-edges.json']

const ORPHANS = [
  ['k_java_type_52781be957e82820', 'AccessFlagSet'],
  ['k_java_type_cf003ed47162c3a3', 'AccessFlagIterator'],
  ['k_java_type_ff165b8e3ab95b7a', 'InvocationException'],
  ['k_java_type_1c8cc5c37fdf1bc2', 'FieldSetter'],
  ['k_java_type_3ee370c2d4ac2070', 'ProxyBuilder'],
  ['k_java_type_4d61ae04092c2f6d', 'PrimitiveTypeInfo'],
  ['k_java_type_5073a0ee6a67e542', 'ParameterData'],
  ['k_java_type_6800167e8d898c2f', 'ProxyMethod'],
  ['k_java_type_a7de4121560f6a6b', 'Location'],
  ['k_java_type_b7b512f73f5aa846', 'Cache'],
  ['k_java_type_e5813d41a498857d', 'ProxyClassContext'],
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

const raw = Object.fromEntries(FILES.map((f) => [f, rd(f)]))
const pool = clone(JSON.parse(raw['node-pool.json']))
const blocks = clone(JSON.parse(raw['concept-blocks.json']))
const edges = clone(JSON.parse(raw['knowledge-edges.json']))
const tree = rdJson('tree-data.json')
const questions = rdJson('questions.json')

const mounted = new Set()
walk(tree.root ?? tree, (n) => { if (n.nodeRef) mounted.add(n.nodeRef) })

const problems = []
const refs = new Set(ORPHANS.map(([r]) => r))
for (const [ref, label] of ORPHANS) {
  if (!pool[ref]) problems.push(`pool 缺 ${label}（${ref}）`)
  else if (pool[ref].label !== label) problems.push(`${ref} label「${pool[ref].label}」≠「${label}」`)
  if (mounted.has(ref)) problems.push(`${label} 仍挂在目录树里，不能删`)
  if (questions.some((q) => q.relatedNodeId === ref)) problems.push(`问题库引用了 ${label}`)
}
const orphanBlocks = blocks.blocks.filter((b) => refs.has(b.nodeId))
if (orphanBlocks.length !== ORPHANS.length) problems.push(`对应 block ${orphanBlocks.length} ≠ ${ORPHANS.length}`)

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

const blockIds = new Set(orphanBlocks.map((b) => b.id))
const connCount = blocks.connections.filter((c) => blockIds.has(c.sourceBlockId) || blockIds.has(c.targetBlockId)).length
const edgeCount = edges.filter((e) => refs.has(e.source) || refs.has(e.target)).length
console.log('✅ 预检通过')
console.log(`   删除 pool ${refs.size} / block ${orphanBlocks.length} / connection ${connCount} / edge ${edgeCount}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDir = path.join('/tmp', `kos-reflection-orphans-backup-${stamp}`)
fs.mkdirSync(backupDir, { recursive: true })
for (const f of FILES) fs.copyFileSync(path.join(DATA, f), path.join(backupDir, f))
console.log(`\n备份：${backupDir}`)

for (const ref of refs) delete pool[ref]
blocks.blocks = blocks.blocks.filter((b) => !refs.has(b.nodeId))
blocks.connections = blocks.connections.filter((c) => !blockIds.has(c.sourceBlockId) && !blockIds.has(c.targetBlockId))
const keptEdges = edges.filter((e) => !refs.has(e.source) && !refs.has(e.target))
edges.length = 0
edges.push(...keptEdges)

writeJsonKeepFormat(path.join(DATA, 'node-pool.json'), pool, hasTrailingNewline(raw['node-pool.json']))
writeJsonKeepFormat(path.join(DATA, 'concept-blocks.json'), blocks, hasTrailingNewline(raw['concept-blocks.json']))
writeJsonKeepFormat(path.join(DATA, 'knowledge-edges.json'), edges, hasTrailingNewline(raw['knowledge-edges.json']))
const index = buildNodeIndex(pool)
writeJsonKeepFormat(path.join(DATA, 'node-index.json'), index, true)

const pool2 = rdJson('node-pool.json')
const blocks2 = rdJson('concept-blocks.json')
const edges2 = rdJson('knowledge-edges.json')
const post = []
for (const ref of refs) {
  if (pool2[ref]) post.push(`pool 仍含 ${ref}`)
  if (blocks2.blocks.some((b) => b.nodeId === ref)) post.push(`blocks 仍含 ${ref}`)
  if (edges2.some((e) => e.source === ref || e.target === ref)) post.push(`edges 仍含 ${ref}`)
}
if (post.length) {
  console.error('❌ 落盘后复核失败：')
  for (const p of post) console.error('  - ' + p)
  process.exit(1)
}
console.log('\n✅ 落盘完成，复核通过')
console.log(`   池：${Object.keys(pool2).length}；block：${blocks2.blocks.length}；edge：${edges2.length}`)
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
