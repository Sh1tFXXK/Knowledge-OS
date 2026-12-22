/**
 * 把 java 节点正文里的重复问答段收回问题库（用户 2026-12-08 追问：
 * 「问题，你为什么不放在问题库里面？然后渲染在问题卡里面」）。
 *
 * 背景：上一轮把正文里的问句标题改成了陈述式，但正文仍保留问答内容；
 * 而 questions.json 里大多数问题已存在且带答案，正文属于重复。
 *
 * 本脚本：
 *   1. 补充 3 条问题库里缺失的问题（Stream / NIO / 队列与栈）。
 *   2. 从 4 个节点正文里删掉与问题库重复的问答段：
 *        异常体系、内存模型、高并发架构、JVM 参数调优。
 *   3. 删除 JVM 参数调优里与旧根正文重复的 tab「调优工具」。
 *
 * 用法：
 *   node scripts/apply-move-java-questions-to-library.mjs           # 预检
 *   node scripts/apply-move-java-questions-to-library.mjs --apply   # 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'

const FILES = ['questions.json', 'node-pool.json']

const NOW = Date.now()

const STREAM_ANSWER = [
  'Stream（流）是一个来自数据源的元素队列并支持聚合操作。',
  '',
  '- 元素是特定类型的对象，形成一个队列。Java 中的 Stream 并不会存储元素，而是按需计算。',
  '- **数据源**：流的来源，可以是集合、数组、I/O channel、生成器等。',
  '- **聚合操作**：类似 SQL 语句的操作，比如 filter、map、reduce、find、match、sorted 等。',
  '',
  '和以前的 Collection 操作不同，Stream 操作还有两个基础特征：',
  '',
  '- **Pipelining**：中间操作都会返回流对象本身，多个操作可以串联成一个管道，从而支持延迟执行和短路。',
  '- **内部迭代**：Stream 通过访问者模式在内部完成迭代，不需要像 Iterator / for-each 那样显式外部迭代。',
].join('\n')

const NIO_ANSWER = [
  'NIO（New IO）为除 boolean 外的原始类型提供缓存支持的数据容器，可用于非阻塞式的高伸缩性网络。',
  '',
  '特性：I/O 多路复用 + 非阻塞式 I/O。',
  '',
  '适用场景：服务器需要支持超大量长时间连接，比如 10000 个以上连接，且每个客户端不会频繁发送太多数据。典型例子是中心服务器收集全国门店收银机的交易信息，只需少量线程按需维护大量长期连接。',
  '',
  'Jetty、Mina、Netty、ZooKeeper 等都基于 NIO 实现。',
].join('\n')

const STACK_QUEUE_ANSWER = [
  '队列和栈都是用来预存储数据的。',
  '',
  '- 操作名称不同：队列的插入称为入队，删除称为出队；栈的插入称为进栈，删除称为出栈。',
  '- 可操作方式不同：队列在队尾入队、队头出队，两边都可操作；栈的进栈和出栈都在栈顶进行，无法直接操作栈底。',
  '- 操作规则不同：队列先进先出（FIFO），新成员加入队尾，离开的是队头；栈后进先出（LIFO），删除的总是当前栈顶元素。',
].join('\n')

const ADD_QUESTIONS = [
  {
    id: 'q_java_stream_what',
    text: '什么是 Stream？',
    answer: STREAM_ANSWER,
    relatedNodeId: 'k_vault_javajava8stream_rcy19a',
    kind: 'recall',
    difficulty: 'basic',
  },
  {
    id: 'q_java_nio_what',
    text: 'NIO是什么？适用于何种场景？',
    answer: NIO_ANSWER,
    relatedNodeId: 'k_nio_overview',
    kind: 'recall',
    difficulty: 'basic',
  },
  {
    id: 'q_java_stack_queue_diff',
    text: '队列和栈是什么？有什么区别？',
    answer: STACK_QUEUE_ANSWER,
    relatedNodeId: 'k_1782794616728_i5obct',
    kind: 'comparison',
    difficulty: 'basic',
  },
]

// 正文里与问题库重复的问答段：from → to 之间整段删除
const REMOVE_SECTIONS = [
  {
    ref: 'k_1786353277269_msn0ma92h', field: 'tab:jimi-21',
    from: '## Java异常常见面试题', to: '## Java异常处理最佳实践',
    note: '异常体系：11 道面试题已在问题库',
  },
  {
    ref: 'k_1784367508652_7bajap', field: 'tab:jimi-64',
    from: '## 2. volatile 的原子性', to: '## 4.volatile的原理和实现机制',
    note: '内存模型：volatile 原子性/有序性两问已在问题库',
  },
  {
    ref: 'k_1786353277269_msn0ma9gv', field: 'rootContent',
    from: '## 多用户并发访问的应对', to: '## Java阻塞队列ArrayBlockingQueue和LinkedBlockingQueue实现原理分析',
    note: '高并发架构：多用户并发问答已在问题库',
  },
  {
    ref: 'k_jvm_tuning', field: 'rootContent',
    segments: [
      { from: null, to: '## JVM 调优工具', action: 'keep' },
      { from: '## JVM 调优工具', to: '## JVM内存模型，GC机制和原理；', action: 'drop' },
      { from: '## JVM内存模型，GC机制和原理；', to: '## JVM 类加载器的种类与成因', action: 'keep' },
      { from: '## JVM 类加载器的种类与成因', to: '# JVM虚拟机内存划分、类加载器、垃圾收集算法、垃圾收集器、class 文件结构是如何解析的；', action: 'drop' },
      { from: '# JVM虚拟机内存划分、类加载器、垃圾收集算法、垃圾收集器、class 文件结构是如何解析的；', to: null, action: 'keep' },
    ],
    note: 'JVM 参数调优：调优工具/参数/类加载器/双亲委派/调优方法五段已在问题库',
  },
]

const REMOVE_TABS = [
  { ref: 'k_jvm_tuning', tabId: 'jimi-26', label: '调优工具' },
]

// ══════════════════════════════════════════════════════════════════════
const rd = (f) => fs.readFileSync(path.join(DATA, f), 'utf8')
const rdJson = (f) => JSON.parse(rd(f))
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex')
const clone = (x) => JSON.parse(JSON.stringify(x))
const hasTrailingNewline = (s) => s.endsWith('\n')
const norm = (s) => String(s).replace(/\s+/g, '').replace(/[？?]\s*$/, '').replace(/^\d+[.、]\s*/, '')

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

const tabOf = (node, id) => (node?.card?.tabs ?? []).find((t) => t.id === id)
const fieldValue = (node, field) => field === 'rootContent' ? node?.card?.rootContent : tabOf(node, field.slice(4))?.content
const setFieldValue = (node, field, value) => {
  if (field === 'rootContent') node.card.rootContent = value
  else tabOf(node, field.slice(4)).content = value
}

function splitBySegments(text, segments) {
  let cursor = 0
  const kept = []
  for (const seg of segments) {
    const start = seg.from == null ? 0 : text.indexOf(seg.from, cursor)
    if (start < 0) throw new Error('找不到分段起点：' + seg.from)
    if (seg.from != null && start < cursor) throw new Error('分段起点早于游标：' + seg.from)
    const end = seg.to == null ? text.length : text.indexOf(seg.to, start)
    if (end < 0) throw new Error('找不到分段终点：' + seg.to)
    if (seg.action === 'keep') kept.push(text.slice(start, end))
    cursor = end
  }
  if (cursor < text.length) kept.push(text.slice(cursor))
  return kept.join('')
}

// ══════════════════════════════════════════════════════════════════════
// 预检
// ══════════════════════════════════════════════════════════════════════
const raw = Object.fromEntries(FILES.map((f) => [f, rd(f)]))
const questions = clone(JSON.parse(raw['questions.json']))
const pool = clone(JSON.parse(raw['node-pool.json']))

const problems = []
const existingIds = new Set(questions.map((q) => q.id))
const existingTexts = new Set(questions.map((q) => norm(q.text)))

for (const q of ADD_QUESTIONS) {
  if (existingIds.has(q.id)) problems.push(`问题 id 已存在：${q.id}`)
  if (existingTexts.has(norm(q.text))) problems.push(`问题文本已存在：${q.text}`)
  if (!pool[q.relatedNodeId]) problems.push(`问题关联节点缺：${q.relatedNodeId}`)
  if (!q.answer?.trim()) problems.push(`问题答案为空：${q.id}`)
}

for (const s of REMOVE_SECTIONS) {
  const node = pool[s.ref]
  if (!node) { problems.push(`pool 缺 ${s.ref}`); continue }
  const text = fieldValue(node, s.field)
  if (typeof text !== 'string') { problems.push(`${s.ref} 缺字段 ${s.field}`); continue }
  const segments = s.segments ?? [
    { from: null, to: s.from, action: 'keep' },
    { from: s.from, to: s.to, action: 'drop' },
    { from: s.to, to: null, action: 'keep' },
  ]
  try {
    const kept = splitBySegments(text, segments)
    if (!kept.trim()) problems.push(`${s.ref} 删除后正文为空`)
  } catch (err) {
    problems.push(`${s.ref}/${s.field}：${err.message}`)
  }
}

for (const r of REMOVE_TABS) {
  const node = pool[r.ref]
  if (!node) { problems.push(`pool 缺 ${r.ref}`); continue }
  const tab = tabOf(node, r.tabId)
  if (!tab) problems.push(`${r.ref} 缺 tab ${r.tabId}`)
  else if (tab.label !== r.label) problems.push(`${r.ref}/${r.tabId} label「${tab.label}」≠ 预期「${r.label}」`)
}

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

console.log('✅ 预检通过')
console.log(`   新增问题：${ADD_QUESTIONS.length} 条（Stream / NIO / 队列与栈）`)
console.log(`   删除重复问答段：${REMOVE_SECTIONS.length} 处`)
console.log(`   删除重复 tab：${REMOVE_TABS.length} 个`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 落盘
// ══════════════════════════════════════════════════════════════════════
for (const q of ADD_QUESTIONS) {
  questions.push({
    id: q.id,
    text: q.text,
    answered: true,
    answer: q.answer,
    relatedNodeId: q.relatedNodeId,
    createdAt: NOW,
    updatedAt: NOW,
    kind: q.kind,
    difficulty: q.difficulty,
  })
}

for (const s of REMOVE_SECTIONS) {
  const node = pool[s.ref]
  const text = fieldValue(node, s.field)
  const segments = s.segments ?? [
    { from: null, to: s.from, action: 'keep' },
    { from: s.from, to: s.to, action: 'drop' },
    { from: s.to, to: null, action: 'keep' },
  ]
  setFieldValue(node, s.field, splitBySegments(text, segments).trimEnd() + '\n')
}

for (const r of REMOVE_TABS) {
  const node = pool[r.ref]
  const idx = (node.card.tabs ?? []).findIndex((t) => t.id === r.tabId)
  if (idx < 0) throw new Error(`找不到 ${r.ref}/${r.tabId}`)
  node.card.tabs.splice(idx, 1)
}

writeJsonKeepFormat(path.join(DATA, 'questions.json'), questions, hasTrailingNewline(raw['questions.json']))
writeJsonKeepFormat(path.join(DATA, 'node-pool.json'), pool, hasTrailingNewline(raw['node-pool.json']))

// ══════════════════════════════════════════════════════════════════════
// 复核
// ══════════════════════════════════════════════════════════════════════
const questions2 = rdJson('questions.json')
const pool2 = rdJson('node-pool.json')
const post = []

for (const q of ADD_QUESTIONS) {
  const hit = questions2.find((x) => x.id === q.id)
  if (!hit) post.push(`问题未写入：${q.id}`)
  else {
    if (hit.text !== q.text) post.push(`${q.id} 文本不一致`)
    if (hit.relatedNodeId !== q.relatedNodeId) post.push(`${q.id} 关联节点不一致`)
    if (!hit.answer?.trim()) post.push(`${q.id} 答案为空`)
  }
}
if (questions2.filter((q) => norm(q.text) === norm(ADD_QUESTIONS[0].text)).length !== 1) post.push('Stream 问题重复')
for (const s of REMOVE_SECTIONS) {
  const node = pool2[s.ref]
  const text = String(fieldValue(node, s.field) ?? '')
  if (s.from && text.includes(s.from)) post.push(`${s.ref} 仍含被删段「${s.from}」`)
  if (s.segments?.some((seg) => seg.action === 'drop' && text.includes(seg.from))) post.push(`${s.ref} 仍含被删段`)
}
for (const r of REMOVE_TABS) {
  if (tabOf(pool2[r.ref], r.tabId)) post.push(`${r.ref} 仍含 tab ${r.tabId}`)
}

if (post.length) {
  console.error('❌ 复核失败：')
  for (const p of post) console.error('  - ' + p)
  process.exit(1)
}
console.log('✅ 落盘完成，复核通过')
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
