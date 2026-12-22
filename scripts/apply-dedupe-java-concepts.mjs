/**
 * Java 目录重构 · 第七刀：合并重复概念、修正命名、修复乱码正文。
 *
 * 1. FOLD      同一概念的薄卡并入厚卡：薄卡正文进厚卡 tab，薄卡删除；
 *              薄卡的孩子按 childrenTo 归位（'dst' → 厚卡下，'parent' → 原地提升）。
 * 2. HOIST     概念挪到唯一正确的归属层（Math → 平台与生态）。
 * 3. DROP_STUB 纯桩/空卡/重复挂载：直接删除，block/edge/question 重挂到存活节点。
 * 4. COLLAPSE  空壳分组「声明」塌陷，唯一有内容的「内部类」提升到 Java类 下。
 * 5. 通用类型  剩余孩子并到平台与生态，分组正文并进数据类型。
 * 6. 命名      拼写修正 + 同名不同概念改名消歧。
 * 7. 乱码      修复 CJK 字间被插入空格的卡片正文（只删空格，不改字）。
 *
 * 用法：
 *   node scripts/apply-dedupe-java-concepts.mjs           # 预检
 *   node scripts/apply-dedupe-java-concepts.mjs --apply   # 备份 + 落盘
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

// ── FOLD：薄卡 → 厚卡（ref 显式指定，不靠路径猜）────────────────────────
const FOLD = [
  // java.lang 定义桩 → 富卡
  { from: 'k_java_syntax_java_lang_string_14pdgku', to: 'k_java_lang_string', label: '定义：java.lang.String', childrenTo: 'parent' },
  { from: 'k_java_syntax_java_lang_enum_6ieryv', to: 'k_java_lang_enum', label: '定义：java.lang.Enum', childrenTo: 'parent' },
  { from: 'k_java_syntax_java_lang_math_18goobn', to: 'k_1787759011267_pvd61e', label: '定义：java.lang.Math', childrenTo: 'parent' },
  // 集合框架里的 JDK 文档重复挂载 → 并发容器
  { from: 'k_jdk_type_a52687868e9268a6', to: 'k_1785464306149_hjc89n', label: 'JDK 文档：BlockingQueue', childrenTo: 'parent' },
  { from: 'k_1785469566750_s41fsc', to: 'k_1786353277269_msn0ma8wb', label: 'JDK 文档：SynchronousQueue', childrenTo: 'parent' },
  // 内部类只在类声明下留一处
  { from: 'k_vault_java_73fnjs', to: 'k_1786344621359_5xlof7', childrenTo: 'parent' },
  { from: 'k_vault_java_378vi0', to: 'k_1786344709850_rcbpr3', childrenTo: 'parent' },
  // 泛型三份 → 一份
  { from: 'k_1784341179749_n18ikh', to: 'k_1783873515654_g6ka8f', childrenTo: 'parent' },
  { from: 'k_vault_javajava_ezumc3', to: 'k_1783873515654_g6ka8f', childrenTo: 'parent' },
  // Object 的成员 → Object 卡片
  { from: 'k_1787759645451_qajqen', to: 'k_java_syntax_java_lang_object_yk8ls4', label: '构造函数', childrenTo: 'parent' },
  { from: 'k_1787759684586_mxh1vn', to: 'k_java_syntax_java_lang_object_yk8ls4', label: '方法', childrenTo: 'parent' },
  // 锁：概念卡 → 对应 API 卡，子分析归到 API 卡下
  { from: 'k_1786012419539_lcytrx', to: 'k_java_type_4033a9a0f1d91289', label: '概念：Lock接口', childrenTo: 'parent' },
  { from: 'k_1786016077742_lg5b5a', to: 'k_java_type_1f4d71041f30c569', label: '概念：队列同步器', childrenTo: 'dst' },
  { from: 'k_1782846826286_ekdql8', to: 'k_java_type_1f4d71041f30c569', label: '概念：AQS', childrenTo: 'parent' },
  { from: 'k_1786017169554_blpxjf', to: 'k_java_type_8bda9fc7a4027ad0', label: '概念：重入锁', childrenTo: 'dst' },
  { from: 'k_1784571058917_k7qd83', to: 'k_java_type_8d5f9e754651308e', label: '概念：读写锁', childrenTo: 'dst' },
  { from: 'k_1786018757024_u757p8', to: 'k_java_type_4462ef7dbb1efff1', label: '概念：Condition接口', childrenTo: 'parent' },
  { from: 'k_1786019439561_d5llou', to: 'k_java_type_299b3140a43f80da', label: '概念：LockSupport工具', childrenTo: 'parent' },
  { from: 'asplit_concurrency_mutex_lock', to: 'asplit_mutex_lock', label: '概念：并发互斥锁', childrenTo: 'parent' },
  // 同步工具：中文包装卡 → 类节点
  { from: 'k_1786090458399_kpfxe4', to: 'k_java_type_2177848197d66a04', label: '概念：Semaphore', childrenTo: 'dst' },
  { from: 'k_1786089851947_drblzk', to: 'k_java_type_ace2aed4ac59cf0e', label: '概念：CyclicBarrier', childrenTo: 'parent' },
  { from: 'k_1786090970282_3k8uwq', to: 'k_java_type_3fef21bac14e8557', label: '概念：Exchanger', childrenTo: 'parent' },
  // 拼写错的类名 → 正确类节点
  { from: 'k_1785417434549_gyz4q5', to: 'k_java_type_af32be37bc61aea4', label: '概念：定时线程池', childrenTo: 'parent' },
  // 同名不同位置的两处小卡
  { from: 'k_1787802535774_rzvvfh', to: 'KEEP:类变量（Class Variables）', label: '访问修饰符', childrenTo: 'parent' },
  { from: 'k_1782810274459_fc4dll', to: 'KEEP:常量池', label: '字面量', childrenTo: 'parent' },
]

// ── HOIST：挪到唯一正确的父节点 ────────────────────────────────────────
const HOIST = [
  { ref: 'k_1787759011267_pvd61e', to: 'KEEP:平台与生态', after: 'KEEP:Object' }, // Math
]

// ── DROP_STUB：纯桩 / 空卡 / 重复挂载 ───────────────────────────────────
const DROP_STUB = [
  // 「被当前源码直接引用，但声明不在导入范围」是机器生成的占位说明，不是知识
  { ref: 'k_java_type_ecd45d6627c4b1f2', to: 'k_1787757263499_nd13h9', name: '数据类型/Number', placeholder: true },
  { ref: 'k_1786089247552_qt3bs0', to: 'k_java_type_19be8fb57595e954', name: '等待多线程完成的CountDownLatch' },
  { ref: 'k_1789371087163_g81kcs', to: 'k_vault_javajava_sfczzr', name: 'Java类/抽象类' },
  { ref: 'k_1783173688342_6b8756', to: 'k_1782826366835_whaav6', name: '类加载机制/卸载' },
  { ref: 'k_1787742835802_yxpvqo', to: 'k_1787742820906_sai9w2', name: '类型转换/自动类型转换' },
]

// ── 空壳分组塌陷：声明（正文空、4 个空孩子、只剩内部类）───────────────
const COLLAPSE = {
  groupRef: 'k_1784044092211_wkjnz2', // 数据类型/引用类型/Java类/声明
  emptyChildren: [
    'k_1784044118967_jpnip1', // 顶级类
    'k_1784044151359_w5od5q', // 嵌套类
    'k_1784044157215_uy113d', // 本地类
    'k_1789371087163_g0db3p', // 匿名类
  ],
  keepRef: 'k_1784044129424_ffqm4z', // 内部类
}

// ── 通用类型：孩子先挪走，再把分组正文并进数据类型，删分组 ─────────────
const GENERIC_GROUP = {
  ref: 'k_1784039269701_ks8gob', // 数据类型/通用类型
  to: 'KEEP:数据类型',
  label: 'java.lang 隐式导入',
}

// ── 命名修正（tree.name + pool.label + pool.card.title + block.label）───
const RENAME = [
  { ref: 'k_1782931436091_nitl7a', from: '新生代 Yong Generation', to: '新生代 Young Generation' },
  { ref: 'k_1782931459541_ztt6cy', from: '老年代 Old  Generation', to: '老年代 Old Generation' },
  { ref: 'k_1782812719415_bhdt0s', from: 'Extention类加载器', to: 'Extension类加载器' },
  { ref: 'k_1782826391040_p5q1jk', from: '初始化Initalization', to: '初始化 Initialization' },
  { ref: 'k_1785943693747_clmf9f', from: 'Daemon线程', to: 'Daemon 线程' },
  { ref: 'k_1785763472042_yd1lxg', from: 'Synchronized', to: 'synchronized' },
  { ref: 'k_vault_javasynchronized_czjq2n', from: 'Synchronized 关键字', to: 'synchronized 关键字' },
  { ref: 'k_1785416471144_r2smqp', from: 'newScheduleThreadPool', to: 'newScheduledThreadPool' },
  { ref: 'k_1784302644368_65lsxn', from: '通用接口', to: '泛型接口' },
  { ref: 'k_java_thread_state_running', from: 'RUNNING（运行中）', to: 'RUNNING（线程运行中）' },
  { ref: 'tpl_state_running', from: 'RUNNING（运行中）', to: 'RUNNING（线程池运行中）' },
  { ref: 'k_1784367662855_y91xdh', from: 'volatile', to: 'volatile 的内存语义' },
  { ref: 'k_1782826366835_whaav6', from: '卸载Unloading', to: '卸载 Unloading' },
]

// ── 乱码卡片：删掉 CJK/单字母之间被插入的空格，再做少量定点替换 ─────────
const DEGARBLE = [
  {
    ref: 'k_1785763472042_yd1lxg',
    replace: [
      ['Synchronize通过', 'synchronized通过'],
      ['Synchronized', 'synchronized'],
      ['他属于', '它属于'],
      ['昀先进去', '最先进去'],
      ['+ 1', '+1'],
      ['- 1', '-1'],
    ],
  },
  {
    ref: 'k_1785763301239_qc1yn4',
    replace: [
      ['assgin', 'assign'],
      ['u s e和a s s i g n', 'use和assign'],
    ],
  },
  {
    ref: 'k_1784367508652_7bajap',
    replace: [
      ['，，', '，'],
      ['。。', '。'],
      [',。', '。'],
      ['，。', '。'],
    ],
  },
  { ref: 'k_1785416371957_gaxxie', replace: [] },
  {
    ref: 'k_1785416471144_r2smqp',
    replace: [
      ['DEFAULT _ KEEPALIVEMILLIS', 'DEFAULT_KEEPALIVE_MILLIS'],
    ],
  },
]

// ══════════════════════════════════════════════════════════════════════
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
const count = (n) => 1 + (n.children ?? []).reduce((s, c) => s + count(c), 0)
const cardText = (p) => {
  if (!p?.card) return ''
  const parts = []
  if (typeof p.card.rootContent === 'string' && p.card.rootContent.trim()) parts.push(p.card.rootContent.trim())
  for (const t of p.card.tabs ?? []) if (typeof t.content === 'string' && t.content.trim()) parts.push(t.content.trim())
  return parts.join('\n\n')
}
const addTab = (pool, node, label, content, id) => {
  if (!content.trim()) return false
  const p = pool[node.nodeRef]
  if (!p) throw new Error(`pool 缺 ${node.nodeRef}`)
  p.card = p.card ?? {}
  p.card.tabs = p.card.tabs ?? []
  if (p.card.tabs.some((t) => t.label === label)) return false
  p.card.tabs.push({ id, label, content })
  return true
}

// ── 乱码修复 ────────────────────────────────────────────────────────────
const isCJK = (ch) => /[　-〿㐀-䶿一-鿿＀-￯]/.test(ch)
const isAlnum = (ch) => /[0-9A-Za-z_]/.test(ch)
function degarbleText(s) {
  const c = [...s]
  let out = ''
  for (let i = 0; i < c.length; i++) {
    const ch = c[i]
    if (ch !== ' ') { out += ch; continue }
    const prev = c[i - 1]
    const next = c[i + 1]
    if (prev === undefined || next === undefined) { out += ch; continue }
    if (isCJK(prev) && isCJK(next)) continue
    if (isCJK(prev) && isAlnum(next)) continue
    if (isAlnum(prev) && isCJK(next)) continue
    if (/[0-9]/.test(prev) && /[0-9]/.test(next)) continue
    if (/[A-Za-z]/.test(prev) && /[A-Za-z]/.test(next)) {
      // 单字母 token（J V M / m o n i t o r e n t e r）
      const prevSingle = !/[A-Za-z0-9_]/.test(c[i - 2] ?? '')
      const nextSingle = !/[A-Za-z0-9_]/.test(c[i + 2] ?? '')
      if (prevSingle || nextSingle) continue
    }
    out += ch
  }
  return out
}
const gapRatio = (s) => {
  const c = [...s]
  let gaps = 0
  let cjk = 0
  for (let i = 0; i < c.length; i++) {
    if (isCJK(c[i])) cjk++
    if (i > 0 && i < c.length - 1 && c[i] === ' ' && isCJK(c[i - 1]) && isCJK(c[i + 1])) gaps++
  }
  return cjk ? gaps / cjk : 0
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

// 索引：ref → node（Java 子树内）、node → parent
const byRef = new Map()
const parentOf = new Map()
const rec = (n, parent) => {
  if (byRef.has(n.nodeRef)) problems.push(`Java 子树内 ref 重复挂载：${n.nodeRef}`)
  byRef.set(n.nodeRef, n)
  parentOf.set(n, parent)
  for (const c of n.children ?? []) rec(c, n)
}
rec(java, null)

const resolve = (spec) => {
  if (spec.startsWith('KEEP:')) {
    const name = spec.slice(5)
    const hits = []
    walk(java, (n) => { if (n.name === name) hits.push(n) })
    if (hits.length !== 1) { problems.push(`KEEP:${name} 命中 ${hits.length} 个节点，必须唯一`); return null }
    return hits[0]
  }
  const n = byRef.get(spec)
  if (!n) problems.push(`找不到节点 ref=${spec}`)
  return n
}

// 校验 FOLD
const foldPlans = []
for (const f of FOLD) {
  const src = resolve(f.from)
  const dst = resolve(f.to)
  if (!src || !dst) continue
  if (src === dst) { problems.push(`FOLD 源与目标相同：${src.name}`); continue }
  const p = pool[src.nodeRef]
  if (!p) { problems.push(`pool 缺 ${src.name}`); continue }
  if (!cardText(p).trim()) problems.push(`FOLD 源「${src.name}」正文为空，应改用 DROP_STUB`)
  if (!parentOf.get(src)) { problems.push(`「${src.name}」没有父节点`); continue }
  if (parentOf.get(dst) === null && dst !== java) problems.push(`FOLD 目标「${dst.name}」是 Java 根`)
  foldPlans.push({ ...f, src, dst })
}

// 校验 HOIST
const hoistPlans = []
for (const h of HOIST) {
  const node = resolve(h.ref)
  const parent = resolve(h.to)
  const after = resolve(h.after)
  if (!node || !parent || !after) continue
  if (parentOf.get(node) === parent) { problems.push(`「${node.name}」已在「${parent.name}」下`); continue }
  if (!(parent.children ?? []).includes(after)) { problems.push(`HOIST 锚点「${after.name}」不是「${parent.name}」的直接孩子`); continue }
  hoistPlans.push({ ...h, node, parent, after })
}

// 校验 DROP_STUB
const dropPlans = []
for (const d of DROP_STUB) {
  const node = resolve(d.ref)
  const to = resolve(d.to)
  if (!node || !to) continue
  if ((node.children ?? []).length) { problems.push(`DROP_STUB「${d.name}」还有孩子`); continue }
  const text = cardText(pool[node.nodeRef]).trim()
  if (text && !d.placeholder) problems.push(`DROP_STUB「${d.name}」正文非空`)
  if (d.placeholder && !/声明不在本次导入范围/.test(text)) problems.push(`DROP_STUB「${d.name}」不是占位说明`)
  dropPlans.push({ ...d, node, to })
}

// 校验 COLLAPSE
const collapseGroup = resolve(COLLAPSE.groupRef)
if (collapseGroup) {
  if (cardText(pool[collapseGroup.nodeRef]).trim()) problems.push(`COLLAPSE 分组「${collapseGroup.name}」正文非空`)
  for (const ref of COLLAPSE.emptyChildren) {
    const n = byRef.get(ref)
    if (!n) { problems.push(`COLLAPSE 空孩子缺失 ${ref}`); continue }
    if ((n.children ?? []).length) problems.push(`COLLAPSE 孩子「${n.name}」还有子树`)
    if (cardText(pool[ref]).trim()) problems.push(`COLLAPSE 孩子「${n.name}」正文非空`)
  }
  const keep = byRef.get(COLLAPSE.keepRef)
  if (!keep) problems.push('COLLAPSE 保留节点缺失')
  else if (parentOf.get(keep) !== collapseGroup) problems.push(`「${keep.name}」不是「${collapseGroup.name}」的孩子`)
}

// 校验 GENERIC_GROUP
const genericGroup = resolve(GENERIC_GROUP.ref)
const genericTo = resolve(GENERIC_GROUP.to)
if (genericGroup && genericTo && parentOf.get(genericGroup) !== genericTo) {
  problems.push(`通用类型不是「${genericTo.name}」的直接孩子`)
}

// 校验 RENAME
const renamePlans = []
for (const r of RENAME) {
  const node = byRef.get(r.ref)
  if (!node) { problems.push(`RENAME 找不到 ${r.ref}`); continue }
  if (node.name !== r.from) problems.push(`RENAME「${r.from}」实际是「${node.name}」`)
  renamePlans.push({ ...r, node })
}

// 校验 DEGARBLE（逐字符串判断：root 与每个 tab 单独算，避免长 tab 稀释乱码根）
const degarblePlans = []
for (const d of DEGARBLE) {
  const node = byRef.get(d.ref)
  if (!node) { problems.push(`DEGARBLE 找不到 ${d.ref}`); continue }
  const p = pool[d.ref]
  if (!p) { problems.push(`pool 缺 ${d.ref}`); continue }
  const limit = d.minRatio ?? 0.3
  const bad = []
  if (typeof p.card?.rootContent === 'string') {
    const r = gapRatio(p.card.rootContent)
    if (r > limit) bad.push({ kind: 'root', ratio: r })
  }
  for (const t of p.card?.tabs ?? []) {
    if (typeof t.content !== 'string') continue
    const r = gapRatio(t.content)
    if (r > limit) bad.push({ kind: 'tab', label: t.label, ratio: r })
  }
  if (!bad.length) { problems.push(`DEGARBLE「${node.name}」没有空格比 > ${limit} 的字符串`); continue }
  degarblePlans.push({ ...d, node, bad })
}

// 删除集合与重挂表
const survivorOfRef = new Map()
for (const p of foldPlans) survivorOfRef.set(p.src.nodeRef, p.dst.nodeRef)
for (const p of dropPlans) survivorOfRef.set(p.node.nodeRef, p.to.nodeRef)
for (const ref of COLLAPSE.emptyChildren) survivorOfRef.set(ref, COLLAPSE.keepRef)
if (collapseGroup) survivorOfRef.set(COLLAPSE.groupRef, COLLAPSE.keepRef)
if (genericGroup) survivorOfRef.set(genericGroup.nodeRef, genericTo?.nodeRef)
for (const r of renamePlans) survivorOfRef.delete(r.ref)
const deletedRefs = new Set([...survivorOfRef.keys()].filter(Boolean))

const questionHits = questions.filter((q) => q.relatedNodeId && deletedRefs.has(q.relatedNodeId))
for (const q of questionHits) {
  if (!survivorOfRef.get(q.relatedNodeId)) problems.push(`问题 ${q.id} 引用的被删节点没有存活目标`)
}

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

const beforeCount = count(java)
const beforePool = Object.keys(pool).length
const beforeBlocks = blocks.blocks.length
const beforeEdges = edges.length
console.log('✅ 预检通过')
console.log(`   FOLD ${foldPlans.length} / HOIST ${hoistPlans.length} / DROP_STUB ${dropPlans.length} / COLLAPSE ${COLLAPSE.emptyChildren.length + 1} / 通用类型 1`)
console.log(`   RENAME ${renamePlans.length} / DEGARBLE ${degarblePlans.length}`)
console.log(`   删除节点 ${deletedRefs.size}；问题重挂 ${questionHits.length}`)
console.log(`   树节点 ${beforeCount} → ${beforeCount - deletedRefs.size}`)
for (const d of degarblePlans) console.log(`     乱码 ${d.node.name}：${d.bad.map((b) => `${b.kind === 'root' ? 'root' : b.label} ${b.ratio.toFixed(2)}`).join('、')}`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 备份 + 落盘
// ══════════════════════════════════════════════════════════════════════
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupDir = path.join('/tmp', `kos-java-concepts-backup-${stamp}`)
fs.mkdirSync(backupDir, { recursive: true })
for (const f of FILES) fs.copyFileSync(path.join(DATA, f), path.join(backupDir, f))
console.log(`\n备份：${backupDir}`)

const detach = (parent, node) => {
  const kids = parent.children ?? []
  const i = kids.indexOf(node)
  if (i < 0) throw new Error(`「${node.name}」不是「${parent.name}」的直接子节点`)
  kids.splice(i, 1)
  parentOf.delete(node)
}
const attachAt = (parent, index, node) => {
  parent.children = parent.children ?? []
  parent.children.splice(index, 0, node)
  parentOf.set(node, parent)
}

// 1) FOLD（正文按当前状态现取，保证链式折叠不丢内容）
for (const p of foldPlans) {
  const parent = parentOf.get(p.src)
  if (!parent) throw new Error(`「${p.src.name}」已不在树里`)
  const idx = parent.children.indexOf(p.src)
  const text = cardText(pool[p.src.nodeRef])
  addTab(pool, p.dst, p.label ?? `子主题：${p.src.name}`, text, `fold:${p.src.id}`)
  const kids = [...(p.src.children ?? [])]
  p.src.children = []
  parent.children.splice(idx, 1)
  parentOf.delete(p.src)
  if (p.childrenTo === 'dst') {
    for (const kid of kids) {
      if (parentOf.get(kid) === p.src) parentOf.delete(kid)
      p.dst.children = p.dst.children ?? []
      p.dst.children.push(kid)
      parentOf.set(kid, p.dst)
    }
  } else {
    kids.forEach((kid, i) => attachAt(parent, idx + i, kid))
  }
}

// 2) HOIST
for (const h of hoistPlans) {
  const oldParent = parentOf.get(h.node)
  if (!oldParent) throw new Error(`「${h.node.name}」没有父节点`)
  detach(oldParent, h.node)
  const at = h.parent.children.indexOf(h.after)
  if (at < 0) throw new Error(`锚点「${h.after.name}」不在「${h.parent.name}」下`)
  attachAt(h.parent, at + 1, h.node)
}

// 3) 通用类型剩余孩子 → 平台与生态（接在 Math 后面）
const platform = resolve('KEEP:平台与生态')
const mathNode = hoistPlans.find((h) => h.node.name === 'Math')?.node
if (genericGroup && platform) {
  const leftovers = [...(genericGroup.children ?? [])]
  const anchor = mathNode ?? resolve('KEEP:Object')
  let at = platform.children.indexOf(anchor) + 1
  for (const kid of leftovers) {
    detach(genericGroup, kid)
    attachAt(platform, at++, kid)
  }
}

// 4) 通用类型分组：正文进数据类型 tab，删分组
if (genericGroup) {
  addTab(pool, genericTo, GENERIC_GROUP.label, cardText(pool[genericGroup.nodeRef]), `fold:${genericGroup.id}`)
  const parent = parentOf.get(genericGroup)
  if (parent) detach(parent, genericGroup)
}

// 5) DROP_STUB
for (const p of dropPlans) {
  const parent = parentOf.get(p.node)
  if (!parent) throw new Error(`DROP_STUB「${p.name}」已不在树里`)
  detach(parent, p.node)
}

// 6) COLLAPSE：删 4 个空孩子，内部类提升到声明的位置，删声明
if (collapseGroup) {
  for (const ref of COLLAPSE.emptyChildren) {
    const n = byRef.get(ref)
    const parent = parentOf.get(n)
    if (parent) detach(parent, n)
  }
  const keep = byRef.get(COLLAPSE.keepRef)
  const parent = parentOf.get(collapseGroup)
  if (parent) {
    const idx = parent.children.indexOf(collapseGroup)
    detach(collapseGroup, keep)
    parent.children.splice(idx, 1, keep)
    parentOf.set(keep, parent)
    parentOf.delete(collapseGroup)
  }
}

// 7) 命名
for (const r of renamePlans) {
  r.node.name = r.to
  const p = pool[r.ref]
  if (p) {
    p.label = r.to
    if (p.card) p.card.title = r.to
  }
  for (const b of blocks.blocks) if (b.nodeId === r.ref) b.label = r.to
}

// 8) 乱码修复
let degarbled = 0
for (const d of degarblePlans) {
  const p = pool[d.ref]
  let touched = false
  const fix = (s) => {
    let out = degarbleText(s)
    for (const [from, to] of d.replace) out = out.split(from).join(to)
    return out
  }
  if (typeof p.card?.rootContent === 'string') {
    const next = fix(p.card.rootContent)
    if (next !== p.card.rootContent) { p.card.rootContent = next; touched = true }
  }
  for (const t of p.card?.tabs ?? []) {
    if (typeof t.content !== 'string') continue
    const next = fix(t.content)
    if (next !== t.content) { t.content = next; touched = true }
  }
  if (touched) degarbled += 1
}

// 9) 重挂问题
let reanchored = 0
for (const q of questions) {
  if (!q.relatedNodeId) continue
  const to = survivorOfRef.get(q.relatedNodeId)
  if (!to) continue
  q.relatedNodeId = to
  q.updatedAt = Date.now()
  reanchored += 1
}

// 10) 清理 pool / blocks / edges
const deletedBlockIds = new Set(blocks.blocks.filter((b) => deletedRefs.has(b.nodeId)).map((b) => b.id))
for (const r of deletedRefs) delete pool[r]
blocks.blocks = blocks.blocks.filter((b) => !deletedRefs.has(b.nodeId))
blocks.connections = blocks.connections.filter(
  (c) => !deletedBlockIds.has(c.sourceBlockId) && !deletedBlockIds.has(c.targetBlockId),
)

const remapped = []
for (const e of edges) {
  const source = survivorOfRef.get(e.source) ?? e.source
  const target = survivorOfRef.get(e.target) ?? e.target
  if (source === target) continue // 合并后自环
  remapped.push(source === e.source && target === e.target ? e : { ...e, source, target })
}
const seenEdge = new Set()
const deduped = []
for (const e of remapped) {
  const key = `${e.source}|${e.target}|${e.type}|${e.label ?? ''}`
  if (seenEdge.has(key)) continue
  seenEdge.add(key)
  deduped.push(e)
}
edges.length = 0
edges.push(...deduped)

// 只检查本次动过的 ref；其它域（Go 等）的历史悬空引用不归这一刀管
const danglingQuestions = questions.filter((q) => q.relatedNodeId && deletedRefs.has(q.relatedNodeId))
if (danglingQuestions.length) {
  console.error('❌ 问题库仍引用本次删除的节点：')
  for (const q of danglingQuestions) console.error(`  - ${q.id} ${q.relatedNodeId}`)
  process.exit(1)
}

// 11) 写盘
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
  if (afterCount !== beforeCount - deletedRefs.size) post.push(`树节点 ${afterCount} ≠ 预期 ${beforeCount - deletedRefs.size}`)

  const refs2 = new Set()
  walk(java2, (n) => refs2.add(n.nodeRef))
  for (const r of deletedRefs) {
    if (refs2.has(r)) post.push(`被删 ref 仍在树里：${r}`)
    if (pool2[r]) post.push(`pool 仍含已删 ${r}`)
    if (blocks2.blocks.some((b) => b.nodeId === r)) post.push(`blocks 仍含已删 ${r}`)
    if (edges2.some((e) => e.source === r || e.target === r)) post.push(`edges 仍含已删 ${r}`)
    if (questions2.some((q) => q.relatedNodeId === r)) post.push(`questions 仍引用已删 ${r}`)
  }

  // FOLD：tab 在厚卡上
  for (const p of foldPlans) {
    const tabs = pool2[p.dst.nodeRef]?.card?.tabs ?? []
    const label = p.label ?? `子主题：${p.src.name}`
    if (!tabs.some((t) => t.label === label)) post.push(`${p.dst.name} 缺 tab「${label}」`)
  }
  // HOIST
  for (const h of hoistPlans) {
    const parent = findById(java2, h.parent.id)
    if (!(parent?.children ?? []).some((c) => c.nodeRef === h.node.nodeRef)) post.push(`HOIST 后「${h.node.name}」不在「${h.parent.name}」下`)
  }
  // COLLAPSE：内部类升到 Java类 下，声明已消失
  {
    const javaClass = java2.children.find((c) => c.name === '数据类型')
      ?.children.find((c) => c.name === '引用类型')
      ?.children.find((c) => c.name === 'Java类')
    if (!javaClass) post.push('找不到 数据类型/引用类型/Java类')
    else {
      if (!(javaClass.children ?? []).some((c) => c.name === '内部类')) post.push('内部类未提升到 Java类 下')
      if ((javaClass.children ?? []).some((c) => c.name === '声明')) post.push('Java类 下仍有「声明」')
    }
  }
  // RENAME
  for (const r of renamePlans) {
    const node = findById(java2, byRef.get(r.ref)?.id)
    if (!node) { post.push(`RENAME 后找不到 ${r.to}`); continue }
    if (node.name !== r.to) post.push(`节点名仍是「${node.name}」≠「${r.to}」`)
    if (pool2[r.ref]?.label !== r.to) post.push(`pool.label 仍是「${pool2[r.ref]?.label}」`)
    const bl = blocks2.blocks.find((b) => b.nodeId === r.ref)
    if (bl && bl.label !== r.to) post.push(`block.label 仍是「${bl.label}」`)
  }
  // DEGARBLE
  for (const d of degarblePlans) {
    const p2 = pool2[d.ref]
    const limit = d.minRatio ?? 0.3
    if (typeof p2.card?.rootContent === 'string' && gapRatio(p2.card.rootContent) > limit) post.push(`「${d.node.name}」root 仍有乱码`)
    for (const t of p2.card?.tabs ?? []) if (typeof t.content === 'string' && gapRatio(t.content) > limit) post.push(`「${d.node.name}」tab「${t.label}」仍有乱码`)
  }
  // 同名消歧
  const names = new Map()
  walk(java2, (n) => { if (!names.has(n.name)) names.set(n.name, 0); names.set(n.name, names.get(n.name) + 1) })
  for (const nm of ['字面量', '访问修饰符', 'volatile', '方法', 'Number', 'java.lang.String', 'java.lang.Enum', 'BlockingQueue', 'SynchronousQueue', 'RUNNING（运行中）', '静态内部类', '成员内部类', '声明', '通用类型', '卸载']) {
    const c = names.get(nm) ?? 0
    if (c > 1) post.push(`同名仍未消歧：「${nm}」×${c}`)
  }
}

if (post.length) {
  console.error('❌ 落盘后复核失败：')
  for (const p of post.slice(0, 40)) console.error('  - ' + p)
  process.exit(1)
}
console.log('\n✅ 落盘完成，复核通过')
console.log(`   树节点：${beforeCount} → ${count(java2)}`)
console.log(`   池：${beforePool} → ${Object.keys(pool2).length}；block：${beforeBlocks} → ${blocks2.blocks.length}；edge：${beforeEdges} → ${edges2.length}`)
console.log(`   问题重挂 ${reanchored}；乱码修复 ${degarbled} 张卡`)
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
