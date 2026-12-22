/**
 * Java 目录重构 · 第一刀：顶层 19 → 11（不删节点，只搬移/改名）。
 *
 * 目标顶层（按显示顺序）：
 *   基础语法 / 数据类型 / 面向对象 / 异常体系 / 集合框架 / 函数式与 Stream /
 *   并发编程 / I/O 与网络 / 反射与动态特性 / JVM 执行系统 / 平台与生态
 *
 * 复用既有顶层节点，避免新建节点带来的 pool/index/block/edge 连锁：
 *   Java syntax            → 基础语法
 *   Java syntax/数据类型    → 数据类型（提为顶层）
 *   面向对象                → 面向对象
 *   Java syntax/异常体系    → 异常体系（提为顶层）
 *   集合框架                → 集合框架
 *   特殊类                  → 函数式与 Stream（原孩子全部搬走）
 *   java并发编程            → 并发编程
 *   非阻塞 I/O（NIO 模型）  → I/O 与网络
 *   反射                    → 反射与动态特性
 *   执行系统                → JVM 执行系统
 *   Java 平台版本           → 平台与生态
 *
 * 用法：
 *   node scripts/apply-restructure-java-top-level.mjs           # 预检
 *   node scripts/apply-restructure-java-top-level.mjs --apply   # 备份 + 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { buildNodeIndex } from './rebuild-node-index.mjs'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'

const JAVA_ROOT_ID = 'tree_1782746457614_osttpr'
const EXPECTED_TOP = [
  '类加载机制', 'java并发编程', '锁', 'Java 平台版本', '执行系统', '特殊类',
  'Javadoc', 'Android 平台', 'Java syntax', '类', '集合框架', '反射',
  '面向对象', '对象', '包', '类库', '序列化', '阻塞 I/O（BIO 模型）', '非阻塞 I/O（NIO 模型）',
]
const TARGET_ORDER = [
  '基础语法', '数据类型', '面向对象', '异常体系', '集合框架', '函数式与 Stream',
  '并发编程', 'I/O 与网络', '反射与动态特性', 'JVM 执行系统', '平台与生态',
]
const RENAMES = new Map([
  ['Java syntax', '基础语法'],
  ['特殊类', '函数式与 Stream'],
  ['java并发编程', '并发编程'],
  ['非阻塞 I/O（NIO 模型）', 'I/O 与网络'],
  ['反射', '反射与动态特性'],
  ['执行系统', 'JVM 执行系统'],
  ['Java 平台版本', '平台与生态'],
])

const FILES = ['tree-data.json', 'node-pool.json']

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
  const rec = (n, parent) => {
    visit(n, parent)
    for (const c of n.children ?? []) rec(c, n)
  }
  rec(root, null)
}
const findById = (root, id) => {
  let hit = null
  walk(root, (n) => { if (n.id === id) hit = n })
  return hit
}
const child = (node, name) => {
  const c = (node.children ?? []).find((x) => x.name === name)
  if (!c) throw new Error(`找不到子节点「${name}」（父「${node.name}」）`)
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
const rename = (node, pool, name) => {
  node.name = name
  const p = pool[node.nodeRef]
  if (!p) return
  p.label = name
  if (p.card) p.card.title = name
}
const count = (n) => 1 + (n.children ?? []).reduce((s, c) => s + count(c), 0)
const refs = (root) => {
  const out = []
  walk(root, (n) => out.push(n.nodeRef))
  return out.sort()
}

// ══════════════════════════════════════════════════════════════════════
// 预检
// ══════════════════════════════════════════════════════════════════════
const raw = Object.fromEntries(FILES.map((f) => [f, rd(f)]))
const tree = clone(JSON.parse(raw['tree-data.json']))
const pool = clone(JSON.parse(raw['node-pool.json']))
const root = tree.root ?? tree

const problems = []
const java = findById(root, JAVA_ROOT_ID)
if (!java) problems.push(`找不到 Java 根 ${JAVA_ROOT_ID}`)
const beforeRefs = java ? refs(java) : []
const beforeCount = java ? count(java) : 0

const top = new Map()
if (java) {
  const names = (java.children ?? []).map((c) => c.name)
  for (const name of EXPECTED_TOP) {
    if (!names.includes(name)) problems.push(`Java 根缺顶层「${name}」`)
  }
  const extra = names.filter((n) => !EXPECTED_TOP.includes(n))
  if (extra.length) problems.push(`Java 根有预期外顶层：${extra.join('、')}`)
  for (const c of java.children ?? []) top.set(c.name, c)
}

const need = (name) => {
  const n = top.get(name)
  if (!n) problems.push(`缺顶层节点「${name}」`)
  return n
}

// 先抓取所有要拆的节点，再做任何移动
const javaSyntax = need('Java syntax')
const special = need('特殊类')
const lib = need('类库')
const classNode = need('类')

let dataType, exception, syntaxElements, commonTypes, optional
try {
  if (javaSyntax) {
    dataType = child(javaSyntax, '数据类型')
    exception = child(javaSyntax, '异常体系')
    syntaxElements = child(javaSyntax, 'Java 语法要素')
    commonTypes = child(syntaxElements, '通用类型')
  }
  if (classNode) {
    const javaLang = child(classNode, 'java.lang')
    const object = child(javaLang, 'Object')
    optional = child(object, 'Optional')
  }
} catch (err) {
  problems.push(err.message)
}

const oopNames = ['Java 封装', '成员内部类', '静态内部类', 'Java 继承', 'Java 多态', 'Java 抽象类', 'Java 接口', 'Java 类']
const syntaxOop = []
if (javaSyntax) {
  for (const name of oopNames) {
    try { syntaxOop.push(child(javaSyntax, name)) } catch (err) { problems.push(err.message) }
  }
}
const javaGeneric = javaSyntax ? (() => { try { return child(javaSyntax, 'Java 泛型') } catch (e) { problems.push(e.message); return null } })() : null
const threadSyntax = javaSyntax ? (() => { try { return child(javaSyntax, '线程') } catch (e) { problems.push(e.message); return null } })() : null

const specialGeneric = special ? (() => { try { return child(special, '泛型') } catch (e) { problems.push(e.message); return null } })() : null
const specialPlatform = []
if (special) {
  for (const name of ['小程序', 'Servlet', 'JavaServer Pages', 'Swing 应用程序', 'JavaFX 应用程序']) {
    try { specialPlatform.push(child(special, name)) } catch (err) { problems.push(err.message) }
  }
}

const libGroups = {
  data: ['java.lang.String', 'java.lang.StringBuilder', 'java.lang.StringBuffer', 'Character 类', 'java.lang.Enum'],
  io: ['java.io 字节流（Byte Streams）', 'java.io 字符流（Character Streams）', 'File 类', '控制台 I/O', 'Selector使用流程', 'Path', 'FileSystem', 'java.nio.file.Files', 'Java 网络编程（Socket）'],
  stream: ['Java 8 Stream'],
  platform: ['JDBC 连接 MySQL', 'Java 发送邮件（JavaMail）', 'java.util.Date', 'Calendar', 'GregorianCalendar', 'java.util.Base64', 'java.util.Scanner'],
}
const libNodes = { data: [], io: [], stream: [], platform: [] }
if (lib) {
  for (const [group, names] of Object.entries(libGroups)) {
    for (const name of names) {
      try { libNodes[group].push(child(lib, name)) } catch (err) { problems.push(err.message) }
    }
  }
}

const commonSplit = { exception: [], reflect: [] }
if (commonTypes) {
  for (const name of ['java.lang.Throwable', 'java.lang.Error', 'java.lang.Exception']) {
    try { commonSplit.exception.push(child(commonTypes, name)) } catch (err) { problems.push(err.message) }
  }
  try { commonSplit.reflect.push(child(commonTypes, 'java.lang.Class<T>')) } catch (err) { problems.push(err.message) }
}

// 目标节点与预期计数（含目标根自身）
const expectedCounts = {
  '基础语法': 92,
  '数据类型': 94,
  '面向对象': 12,
  '异常体系': 5,
  '集合框架': 47,
  '函数式与 Stream': 4,
  '并发编程': 604,
  'I/O 与网络': 48,
  '反射与动态特性': 59,
  'JVM 执行系统': 116,
  '平台与生态': 28,
}
for (const name of TARGET_ORDER) {
  const source = {
    '基础语法': 'Java syntax',
    '数据类型': 'Java syntax/数据类型',
    '面向对象': '面向对象',
    '异常体系': 'Java syntax/异常体系',
    '集合框架': '集合框架',
    '函数式与 Stream': '特殊类',
    '并发编程': 'java并发编程',
    'I/O 与网络': '非阻塞 I/O（NIO 模型）',
    '反射与动态特性': '反射',
    'JVM 执行系统': '执行系统',
    '平台与生态': 'Java 平台版本',
  }[name]
  if (!source) problems.push(`目标「${name}」没有复用来源`)
}

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

console.log('✅ 预检通过')
console.log(`   Java 根：${java.name} (${beforeCount} 节点)`)
console.log(`   顶层：${(java.children ?? []).length} → ${TARGET_ORDER.length}`)
console.log(`   节点总数保持：${beforeCount}`)
console.log('   目标计数：')
for (const name of TARGET_ORDER) console.log(`     ${name}  ${expectedCounts[name]}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 备份 + 落盘
// ══════════════════════════════════════════════════════════════════════
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDir = path.join('/tmp', `kos-java-top-level-backup-${stamp}`)
fs.mkdirSync(backupDir, { recursive: true })
for (const f of FILES) fs.copyFileSync(path.join(DATA, f), path.join(backupDir, f))
console.log(`\n备份：${backupDir}`)

// 1) 摘下 19 个顶层
const detached = new Map()
for (const name of EXPECTED_TOP) {
  const node = top.get(name)
  detached.set(name, detach(java, node))
}

// 2) 拆孩子（此时父节点已脱离 Java 根，但子树仍完整）
for (const n of [dataType, exception, ...syntaxOop, javaGeneric, threadSyntax]) {
  if (n) detach(javaSyntax, n)
}
if (commonTypes) detach(syntaxElements, commonTypes)
if (specialGeneric) detach(special, specialGeneric)
for (const n of specialPlatform) detach(special, n)
for (const group of Object.values(libNodes)) for (const n of group) detach(lib, n)
for (const n of [...commonSplit.exception, ...commonSplit.reflect]) detach(commonTypes, n)
if (optional) {
  const object = child(child(classNode, 'java.lang'), 'Object')
  detach(object, optional)
}

// 3) 复用/改名 11 个顶层
const targets = new Map()
const reuse = new Map([
  ['基础语法', detached.get('Java syntax')],
  ['数据类型', dataType],
  ['面向对象', detached.get('面向对象')],
  ['异常体系', exception],
  ['集合框架', detached.get('集合框架')],
  ['函数式与 Stream', detached.get('特殊类')],
  ['并发编程', detached.get('java并发编程')],
  ['I/O 与网络', detached.get('非阻塞 I/O（NIO 模型）')],
  ['反射与动态特性', detached.get('反射')],
  ['JVM 执行系统', detached.get('执行系统')],
  ['平台与生态', detached.get('Java 平台版本')],
])
for (const [name, node] of reuse) {
  if (!node) throw new Error(`复用节点缺失：${name}`)
  if (node.name !== name) rename(node, pool, name)
  targets.set(name, node)
}

// 4) 归位
for (const n of [detached.get('包')]) attach(targets.get('基础语法'), n)
for (const n of [specialGeneric, javaGeneric, commonTypes, ...libNodes.data]) attach(targets.get('数据类型'), n)
for (const n of syntaxOop) attach(targets.get('面向对象'), n)
for (const n of commonSplit.exception) attach(targets.get('异常体系'), n)
for (const n of [libNodes.stream[0], optional]) if (n) attach(targets.get('函数式与 Stream'), n)
for (const n of [detached.get('锁'), threadSyntax]) attach(targets.get('并发编程'), n)
for (const n of [detached.get('阻塞 I/O（BIO 模型）'), detached.get('序列化'), ...libNodes.io]) attach(targets.get('I/O 与网络'), n)
for (const n of commonSplit.reflect) attach(targets.get('反射与动态特性'), n)
for (const n of [detached.get('类加载机制'), detached.get('对象')]) attach(targets.get('JVM 执行系统'), n)
for (const n of [detached.get('Javadoc'), detached.get('Android 平台'), ...specialPlatform, classNode, ...libNodes.platform, lib]) {
  attach(targets.get('平台与生态'), n)
}

// 5) 11 个顶层按顺序挂回 Java 根
java.children = TARGET_ORDER.map((name) => targets.get(name))

// 6) 写盘
writeJsonKeepFormat(path.join(DATA, 'tree-data.json'), tree, hasTrailingNewline(raw['tree-data.json']))
writeJsonKeepFormat(path.join(DATA, 'node-pool.json'), pool, hasTrailingNewline(raw['node-pool.json']))
const index = buildNodeIndex(pool)
writeJsonKeepFormat(path.join(DATA, 'node-index.json'), index, true)

// ══════════════════════════════════════════════════════════════════════
// 落盘后复核
// ══════════════════════════════════════════════════════════════════════
const tree2 = rdJson('tree-data.json')
const pool2 = rdJson('node-pool.json')
const root2 = tree2.root ?? tree2
const java2 = findById(root2, JAVA_ROOT_ID)
const post = []

if (!java2) post.push('落盘后找不到 Java 根')
else {
  const names = (java2.children ?? []).map((c) => c.name)
  if (JSON.stringify(names) !== JSON.stringify(TARGET_ORDER)) {
    post.push(`顶层顺序不一致：${names.join('、')}`)
  }
  for (const name of TARGET_ORDER) {
    const n = (java2.children ?? []).find((c) => c.name === name)
    if (!n) { post.push(`缺顶层「${name}」`); continue }
    const actual = count(n)
    if (actual !== expectedCounts[name]) post.push(`${name} 计数 ${actual} ≠ ${expectedCounts[name]}`)
  }
  const afterRefs = refs(java2)
  if (afterRefs.length !== beforeRefs.length) post.push(`nodeRef 数 ${afterRefs.length} ≠ ${beforeRefs.length}`)
  const a = beforeRefs.join('\n')
  const b = afterRefs.join('\n')
  if (a !== b) post.push('nodeRef 多重集前后不一致（疑似丢节点/重复挂载）')
  if (count(java2) !== beforeCount) post.push(`总节点数 ${count(java2)} ≠ ${beforeCount}`)
  for (const n of [...java2.children ?? []]) {
    const p = pool2[n.nodeRef]
    if (!p) post.push(`pool 缺 ${n.name} (${n.nodeRef})`)
    else if (p.label !== n.name) post.push(`pool label「${p.label}」≠ 树名「${n.name}」`)
  }
}

if (post.length) {
  console.error('❌ 落盘后复核失败：')
  for (const p of post) console.error('  - ' + p)
  process.exit(1)
}
console.log('\n✅ 落盘完成，复核通过')
console.log(`   顶层：${TARGET_ORDER.length} 个，节点总数 ${beforeCount} 不变`)
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
