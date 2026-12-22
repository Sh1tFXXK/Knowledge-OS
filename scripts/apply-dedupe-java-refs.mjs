/**
 * Java 目录重构 · 第五刀：清理 5 个重复 nodeRef 挂载。
 *
 * 这些 ref 在多个路径下挂同一张卡，树里只保留一个规范位置：
 *   包        → 基础语法 / 包
 *   原始类型  → 数据类型 / 原始类型
 *   内部类    → 数据类型 / 引用类型 / Java类 / 声明 / 内部类
 *   抽象类    → 数据类型 / 引用类型 / Java类 / 抽象类
 *   Object    → 平台与生态 / 类 / java.lang / Object
 *
 * 只删树挂载，不删 pool/block/edge：规范挂载仍在使用同一个 ref。
 *
 * 用法：
 *   node scripts/apply-dedupe-java-refs.mjs           # 预检
 *   node scripts/apply-dedupe-java-refs.mjs --apply   # 备份 + 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { buildNodeIndex } from './rebuild-node-index.mjs'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'
const JAVA_ROOT_ID = 'tree_1782746457614_osttpr'
const FILES = ['tree-data.json', 'node-pool.json']

const DEDUPE = [
  {
    ref: 'k_1784281148267_2scm9i',
    keep: ['基础语法', '包'],
    drop: ['基础语法', '程序结构', '包'],
  },
  {
    ref: 'k_1784039594063_ddeiyo',
    keep: ['数据类型', '原始类型'],
    drop: ['数据类型', '通用类型', '原始类型'],
  },
  {
    ref: 'k_1784044129424_ffqm4z',
    keep: ['数据类型', '引用类型', 'Java类', '声明', '内部类'],
    drop: ['数据类型', '引用类型', 'Java类', '内部类'],
  },
  {
    ref: 'k_1789371087163_g81kcs',
    keep: ['数据类型', '引用类型', 'Java类', '抽象类'],
    drop: ['数据类型', '引用类型', 'Java类', '修饰符', '抽象类'],
  },
  {
    ref: 'k_1789371087163_g81kcs',
    keep: ['数据类型', '引用类型', 'Java类', '抽象类'],
    drop: ['数据类型', '引用类型', 'Java类', '继承', '抽象类'],
  },
  {
    ref: 'k_java_syntax_java_lang_object_yk8ls4',
    keep: ['平台与生态', '类', 'java.lang', 'Object'],
    drop: ['数据类型', '通用类型', 'java.lang.Object'],
  },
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
const findByPath = (java, names) => {
  let node = java
  for (const name of names) {
    const next = (node.children ?? []).find((c) => c.name === name)
    if (!next) throw new Error(`路径不存在：${names.join(' / ')}（断在「${name}」）`)
    node = next
  }
  return node
}
const detach = (parent, node) => {
  const kids = parent.children ?? []
  const i = kids.indexOf(node)
  if (i < 0) throw new Error(`「${node.name}」不是「${parent.name}」的直接子节点`)
  kids.splice(i, 1)
}
const count = (n) => 1 + (n.children ?? []).reduce((s, c) => s + count(c), 0)

// ══════════════════════════════════════════════════════════════════════
const raw = Object.fromEntries(FILES.map((f) => [f, rd(f)]))
const tree = clone(JSON.parse(raw['tree-data.json']))
const pool = clone(JSON.parse(raw['node-pool.json']))
const root = tree.root ?? tree
const java = findById(root, JAVA_ROOT_ID)
if (!java) { console.error('❌ 找不到 Java 根'); process.exit(1) }

const problems = []
const plans = []
for (const d of DEDUPE) {
  try {
    const keep = findByPath(java, d.keep)
    const drop = findByPath(java, d.drop)
    if (keep.nodeRef !== d.ref) problems.push(`保留点 ${d.keep.join('/')} ref ${keep.nodeRef} ≠ ${d.ref}`)
    if (drop.nodeRef !== d.ref) problems.push(`删除点 ${d.drop.join('/')} ref ${drop.nodeRef} ≠ ${d.ref}`)
    const parent = findByPath(java, d.drop.slice(0, -1))
    plans.push({ ...d, keepNode: keep, dropNode: drop, parent })
  } catch (err) { problems.push(err.message) }
}
// 删除点不能有孩子（否则会连带丢内容）
for (const p of plans) {
  if ((p.dropNode.children ?? []).length) problems.push(`${p.dropNode.name} 有 ${p.dropNode.children.length} 个孩子，不能直接删`)
}

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

const beforeCount = count(java)
console.log('✅ 预检通过')
console.log(`   删除挂载：${plans.length} 个；树节点 ${beforeCount} → ${beforeCount - plans.length}`)
for (const p of plans) console.log(`     ${p.drop.join(' / ')}  →  保留 ${p.keep.join(' / ')}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDir = path.join('/tmp', `kos-java-dedupe-backup-${stamp}`)
fs.mkdirSync(backupDir, { recursive: true })
for (const f of FILES) fs.copyFileSync(path.join(DATA, f), path.join(backupDir, f))
console.log(`\n备份：${backupDir}`)

for (const p of plans) detach(p.parent, p.dropNode)
writeJsonKeepFormat(path.join(DATA, 'tree-data.json'), tree, hasTrailingNewline(raw['tree-data.json']))
writeJsonKeepFormat(path.join(DATA, 'node-pool.json'), pool, hasTrailingNewline(raw['node-pool.json']))
const index = buildNodeIndex(pool)
writeJsonKeepFormat(path.join(DATA, 'node-index.json'), index, true)

// 复核
const tree2 = rdJson('tree-data.json')
const root2 = tree2.root ?? tree2
const java2 = findById(root2, JAVA_ROOT_ID)
const post = []
const mounts = new Map()
walk(java2, (n) => {
  if (!mounts.has(n.nodeRef)) mounts.set(n.nodeRef, 0)
  mounts.set(n.nodeRef, mounts.get(n.nodeRef) + 1)
})
for (const d of DEDUPE) {
  if (mounts.get(d.ref) !== 1) post.push(`${d.ref} 仍有 ${mounts.get(d.ref)} 个挂载`)
}
if (count(java2) !== beforeCount - plans.length) post.push(`树节点 ${count(java2)} ≠ ${beforeCount - plans.length}`)

if (post.length) {
  console.error('❌ 落盘后复核失败：')
  for (const p of post) console.error('  - ' + p)
  process.exit(1)
}
console.log('\n✅ 落盘完成，复核通过')
console.log(`   树节点：${beforeCount} → ${count(java2)}`)
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
