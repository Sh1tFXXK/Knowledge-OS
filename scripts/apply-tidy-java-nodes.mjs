/**
 * java 子树整理（用户 2026-12-08：「整理一遍 java 节点，注意正文包含问题或别的内容，
 * 标题颗粒度不对然后改」）。
 *
 * 三类修改：
 *   1. 标题：章节/笔记/教程型标题改为概念名；树名与 node-pool label 对齐。
 *   2. 正文：串入的无关长文搬到正确节点；与既有节点重复的段落裁掉；
 *            问答式章节标题改为陈述式。
 *   3. 一个纯问答卡（常用关键字速记 static/final）拆分后移除。
 *
 * 不做：JVM 参数调优等 5 万字体量问答堆的彻底拆分（需要单独批次）。
 *
 * 用法：
 *   node scripts/apply-tidy-java-nodes.mjs           # 预检
 *   node scripts/apply-tidy-java-nodes.mjs --apply   # 落盘
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const ROOT = process.cwd()
const DATA = path.join(ROOT, 'data')
const MODE = process.argv.includes('--apply') ? 'apply' : 'preflight'

const FILES = ['tree-data.json', 'node-pool.json', 'node-index.json', 'concept-blocks.json', 'knowledge-edges.json']

// ── 标题重命名（同时改 pool label 与 tree name）──────────────────────────
const RENAMES = [
  { ref: 'k_1784343357387_qbdat0', treeId: 'tree_1784343357427_ao847d', from: 'Documentation', to: 'Javadoc' },
  { ref: 'k_1784337508326_5ef70s', treeId: 'tree_1784337508360_i5nch6', from: '版本', to: 'Java 平台版本' },
  { ref: 'k_1784078681318_kv8c6o', treeId: 'tree_1784078681356_ebybkk', from: 'parvate/public/default/proteed', to: '访问修饰符可见性' },
  { ref: 'k_1786353277269_msn0ma94j', treeId: 'tree_1786353277269_msn0ma95k', from: '对象复制（深拷贝/浅拷贝）', to: '对象复制' },
  { ref: 'k_1784367662855_y91xdh', treeId: 'tree_1784367662898_k0rxcz', from: '易变字段', to: 'volatile' },
  { ref: 'k_vault_javajava_4vovhq', treeId: 'tree_vault_javajava_4vovhq', from: 'Java 异常处理（教程）', to: 'Java 异常处理示例' },
  { ref: 'k_vault_javajava_vzjv8p', treeId: 'tree_vault_javajava_vzjv8p', from: 'Java 多线程编程', to: 'Java 线程基础' },
  { ref: 'k_java_concurrent_util_executor_notes', treeId: 'tree_java_concurrent_util_executor_notes', from: 'util.concurrent 执行器（旧笔记）', to: '早期 Executor 设计' },
  { ref: 'k_1784343857067_9mwzhg', treeId: 'tree_1784343857104_vuo6ft', from: '在 Java 平台之外的使用', to: 'Android 平台' },
  { ref: 'k_1784343898675_2klf51', treeId: 'tree_1784343898772_w4ak68', from: 'Android', to: 'Android SDK' },
]

// ── 只对齐树名到 pool label（pool label 已更精确）──────────────────────
const TREE_ALIGN = [
  ['k_nio_core_group', 'tree_nio_core_group', 'NIO核心'],
  ['k_nio_selector_usage', 'tree_nio_selector_usage', 'Selector使用'],
  ['k_nio_overview', 'tree_nio_overview', '三大组件概览'],
  ['k_nio_channel_principle', 'tree_nio_channel_principle', 'Channel原理'],
  ['k_nio_buffer_principle', 'tree_nio_buffer_principle', 'Buffer原理'],
  ['k_nio_selector_principle', 'tree_nio_selector_principle', 'Selector原理'],
  ['k_io_bio_model', 'tree_io_bio_model', 'Java BIO 编程模型'],
  ['k_io_aio_model', 'tree_io_aio_model', 'Java AIO（NIO.2）'],
  ['k_byte_stream_group', 'tree_byte_stream_group', 'java.io 字节流'],
  ['k_input_stream', 'tree_input_stream', 'InputStream'],
  ['k_output_stream', 'tree_output_stream', 'OutputStream'],
  ['k_char_stream_group', 'tree_char_stream_group', 'java.io 字符流'],
  ['k_reader', 'tree_reader', 'Reader'],
  ['k_writer', 'tree_writer', 'Writer'],
  ['k_bridge_stream', 'tree_bridge_stream', '桥接流'],
  ['k_nio_file_channel', 'tree_nio_file_channel', 'FileChannel'],
  ['k_nio_socket_channel', 'tree_nio_socket_channel', 'SocketChannel'],
  ['k_nio_server_socket_channel', 'tree_nio_server_socket_channel', 'ServerSocketChannel'],
  ['k_nio_byte_buffer', 'tree_nio_byte_buffer', 'ByteBuffer'],
]

// ── 问句标题 → 陈述式（按节点、按字段）────────────────────────────────
// fields: 'rootContent' | 'tab:<id>'
const REPLACES = [
  {
    ref: 'k_1786353277269_msn0ma92h', fields: ['tab:jimi-21'],
    pairs: [
      ['## 1. Error 和 Exception 区别是什么？', '## 1. Error 与 Exception 的区别'],
      ['## 2. 运行时异常和一般异常(受检异常)区别是什么？', '## 2. 运行时异常与受检异常的区别'],
      ['## 3. JVM 是如何处理异常的？', '## 3. JVM 的异常处理方式'],
      ['## 4. throw 和 throws 的区别是什么？', '## 4. throw 与 throws 的区别'],
      ['## 5. final、finally、finalize 有什么区别？', '## 5. final、finally、finalize 的区别'],
      ['## 6. NoClassDefFoundError 和 ClassNotFoundException 区别？', '## 6. NoClassDefFoundError 与 ClassNotFoundException 的区别'],
      ['## 7. try-catch-finally 中哪个部分可以省略？', '## 7. try-catch-finally 中可省略的部分'],
      ['## 8. try-catch-finally 中，如果 catch 中 return 了， finally 还会执行吗？', '## 8. catch 中 return 后 finally 的执行'],
      ['## 10. 常见的 RuntimeException 有哪些？', '## 10. 常见的 RuntimeException'],
    ],
  },
  {
    ref: 'k_jvm_tuning', fields: ['rootContent', 'tab:jimi-26'],
    pairs: [
      ['## 说一下 JVM 调优的工具？', '## JVM 调优工具'],
      ['## 常用的 JVM 调优的参数都有哪些？', '## 常用 JVM 调优参数'],
      ['## JVM里的有几种classloader，为什么会有多种？', '## JVM 类加载器的种类与成因'],
      ['## 什么是双亲委派机制？介绍一些运作过程，双亲委派模型的好处；', '## 双亲委派机制'],
      ['## 常见的JVM调优方法有哪些？可以具体到调整哪个参数，调成什么值？', '## 常见 JVM 调优方法与参数取值'],
    ],
  },
  {
    ref: 'k_jvm_tuning', fields: ['tab:jimi-29'],
    pairs: [['## 还有一个问题是，垃圾回收动作何时执行？', '## 垃圾回收的触发时机']],
  },
  {
    ref: 'k_jvm_tuning', fields: ['tab:jimi-46'],
    pairs: [['## 如何进行JVM调优？有哪些方法？如何合理的规划一次jvm性能调优', '## JVM 调优的规划方法']],
  },
  {
    ref: 'k_jvm_tuning', fields: ['tab:jimi-47'],
    pairs: [
      ['## 如何才算稳定阶段？', '## 稳定阶段的判定'],
      ['## 如果没有FullGC的日志，有办法可以评估么？', '## 无 FullGC 日志时的评估方法'],
      ['## GC 的三种收集方法：标记清除、标记整理、复制算法的原理与特点，分别用在什么地方，如果让你优化收集方法，有什么思路？', '## GC 收集方法及优化思路'],
      ['## Minor GC 与 Full GC 分别在什么时候发生？', '## Minor GC 与 Full GC 的触发时机'],
      ['## JVM 内存分哪几个区，每个区的作用是什么?', '## JVM 内存分区及作用'],
    ],
  },
  {
    ref: 'k_1784367508652_7bajap', fields: ['tab:jimi-64'],
    pairs: [
      ['## 2.volatile保证原子性吗？', '## 2. volatile 的原子性'],
      ['## 3.volatile能保证有序性吗？', '## 3. volatile 的有序性'],
    ],
  },
  {
    ref: 'k_1786353277269_msn0ma9gv', fields: ['rootContent'],
    pairs: [
      ['## 什么是CDN？', '## CDN 概述'],
      ['## 系统的用户量有多少？多用户并发访问时如何解决？', '## 多用户并发访问的应对'],
    ],
  },
  {
    ref: 'k_vault_javajava8stream_rcy19a', fields: ['rootContent'],
    pairs: [['## 什么是 Stream？', '## Stream 概述']],
  },
  {
    ref: 'k_1784367662855_y91xdh', fields: ['tab:jimi-69'],
    pairs: [['## 如何保证内存可见性？', '## 保证内存可见性的方式']],
  },
]

// ── 分段搬移 / 裁剪 ────────────────────────────────────────────────────
// segments: [{ from, to, action, target? }]
//   from/to 为章节标记；null 表示字段开头/结尾
//   action: 'keep' | 'drop' | 'move'
//   target: { ref, headingPairs?: [[old,new],...] }
const SEGMENTS = [
  {
    // 易变字段 → volatile：正文串入 21k ThreadLocal 长文
    ref: 'k_1784367662855_y91xdh', field: 'tab:jimi-56',
    segments: [
      { from: null, to: '## ThreadLocal什么时候会出现OOM的情况？为什么？', action: 'keep' },
      {
        from: '## ThreadLocal什么时候会出现OOM的情况？为什么？',
        to: '## synchronized、volatile区别',
        action: 'move',
        target: {
          ref: 'k_java_type_c1ecc4e34ff2913c',
          headingPairs: [
            ['## ThreadLocal什么时候会出现OOM的情况？为什么？', '## ThreadLocal 的 OOM 风险'],
            ['## 1、为什么要用 ThreadLocalMap 来保存线程局部对象呢？', '## 用 ThreadLocalMap 保存线程局部对象的原因'],
            ['## 2、了解了set方法的大致原理之后，我们在研究一段程序如下：', '## set 方法原理示例'],
            ['## 3、如果在修改一下代码，修改为两个线程：', '## 两个线程的示例'],
          ],
        },
      },
      { from: '## synchronized、volatile区别', to: null, action: 'keep' },
    ],
  },
  {
    // Java泛型：正文串入序列化长文（root 与 jimi-13 同源）
    ref: 'k_1783873515654_g6ka8f', field: 'rootContent',
    alsoFields: ['tab:jimi-13'],
    segments: [
      { from: null, to: '## JAVA 序列化(创建可复用的Java 对象)', action: 'keep' },
      {
        from: '## JAVA 序列化(创建可复用的Java 对象)', to: null, action: 'move',
        target: {
          ref: 'k_1787818794698_9mccgx',
          headingPairs: [['## JAVA 序列化(创建可复用的Java 对象)', '## 序列化与反序列化']],
        },
      },
    ],
  },
  {
    // 直接内存：串入 ThreadLocal / 新生代老年代 / 堆栈问答 / 四种引用
    ref: 'k_1783155226069_2ffro6', field: 'tab:jimi-38',
    segments: [
      { from: null, to: '## threadlocal使用场景及注意事项', action: 'keep' },
      { from: '## threadlocal使用场景及注意事项', to: '## 三.ThreadLocal的应用场景', action: 'drop' },
      {
        from: '## 三.ThreadLocal的应用场景', to: '## JVM老年代和新生代的比例？', action: 'move',
        target: {
          ref: 'k_java_type_c1ecc4e34ff2913c',
          headingPairs: [['## 三.ThreadLocal的应用场景', '## ThreadLocal 的应用场景']],
        },
      },
      {
        from: '## JVM老年代和新生代的比例？', to: '## 栈是运行时的单位，而堆是存储的单位。', action: 'move',
        target: {
          ref: 'k_1782931436091_nitl7a',
          headingPairs: [['## JVM老年代和新生代的比例？', '## 新生代与老年代的内存比例']],
        },
      },
      { from: '## 栈是运行时的单位，而堆是存储的单位。', to: '## java中四种引用类型（对象的强、软、弱和虚引用）', action: 'drop' },
      {
        from: '## java中四种引用类型（对象的强、软、弱和虚引用）', to: null, action: 'move',
        target: {
          ref: 'k_1784042843935_picv84',
          headingPairs: [['## java中四种引用类型（对象的强、软、弱和虚引用）', '## 四种引用类型']],
        },
      },
    ],
  },
  {
    // 常量池：正文串入对象分配策略（root 与 jimi-33 同源）
    ref: 'k_1782809424650_c6xo8d', field: 'rootContent',
    alsoFields: ['tab:jimi-33'],
    segments: [
      { from: null, to: '## 数组多大放在 JVM 老年代（不只是设置PretenureSizeThreshold ，问通常多大，没做过一问便知）', action: 'keep' },
      {
        from: '## 数组多大放在 JVM 老年代（不只是设置PretenureSizeThreshold ，问通常多大，没做过一问便知）', to: null, action: 'move',
        target: {
          ref: 'k_1782798814309_j3jj7c',
          headingPairs: [['## 数组多大放在 JVM 老年代（不只是设置PretenureSizeThreshold ，问通常多大，没做过一问便知）', '## 大对象何时进入老年代']],
        },
      },
    ],
  },
  {
    // CAS：正文串入 NIO 问答（root 与 jimi-82 各有一份）
    ref: 'k_1786353277269_msn0ma9o13', field: 'tab:jimi-82',
    alsoFields: ['rootContent'],
    segments: [
      { from: null, to: '## NIO是什么？适用于何种场景？', action: 'keep' },
      {
        from: '## NIO是什么？适用于何种场景？', to: null, action: 'move',
        target: {
          ref: 'k_nio_overview',
          headingPairs: [['## NIO是什么？适用于何种场景？', '## NIO 的适用场景']],
        },
      },
    ],
  },
  {
    // 对象复制：尾部串入堆栈问答（与运行时数据区重复）
    ref: 'k_1786353277269_msn0ma94j', field: 'tab:jimi-23',
    segments: [
      { from: null, to: '## 说一下堆栈的区别？', action: 'keep' },
      { from: '## 说一下堆栈的区别？', to: null, action: 'drop' },
    ],
  },
  {
    // 对象复制：根正文尾部串入 Java 8/9 新特性（与「版本」节点重复）
    ref: 'k_1786353277269_msn0ma94j', field: 'rootContent',
    segments: [
      { from: null, to: '## Java9比Java8改进了什么；', action: 'keep' },
      { from: '## Java9比Java8改进了什么；', to: null, action: 'drop' },
    ],
  },
  {
    // 异常体系：尾部串入 Tomcat 问答
    ref: 'k_1786353277269_msn0ma92h', field: 'tab:jimi-21',
    segments: [
      { from: null, to: '## Tomcat是什么？', action: 'keep' },
      {
        from: '## Tomcat是什么？', to: null, action: 'move',
        target: {
          ref: 'k_1786353277269_msn0ma9ap',
          headingPairs: [
            ['## Tomcat是什么？', '## Tomcat 概述'],
            ['## tomcat 有哪几种Connector 运行模式(优化)？', '## Tomcat Connector 运行模式'],
            ['## Tomcat有几种部署方式？', '## Tomcat 部署方式'],
            ['## tomcat容器是如何创建servlet类实例？用到了什么 原理？', '## Tomcat 创建 Servlet 实例的原理'],
          ],
        },
      },
    ],
  },
  {
    // 类加载机制：尾部串入多线程基础
    ref: 'k_1782820185793_jpet7h', field: 'tab:jimi-51',
    segments: [
      { from: null, to: '## 多线程（马老师，黄老师）', action: 'keep' },
      {
        from: '## 多线程（马老师，黄老师）', to: null, action: 'move',
        target: {
          ref: 'k_vault_javajava_vzjv8p',
          headingPairs: [
            ['## 多线程（马老师，黄老师）', '## 线程基础'],
            ['## 简述线程，程序、进程的基本概念。以及他们之间关系是什么', '## 线程、程序与进程'],
            ['## 线程有哪些基本状态?', '## 线程的基本状态'],
          ],
        },
      },
    ],
  },
]

const REBUILDS = [
  {
    // 运行时数据区：根正文是整篇 JVM 文章被压成一行的坏格式；
    // 用已排好版的 jimi-28 重建根正文（去掉 GC 段），再接回总览表。
    ref: 'k_1782794616728_i5obct', field: 'rootContent',
    rebuildFrom: 'tab:jimi-28',
    rebuildSegments: [
      { from: null, to: '## 2.GC算法', action: 'keep' },
      { from: '## 2.GC算法', to: '## 3. 总结', action: 'drop' },
      { from: '## 3. 总结', to: null, action: 'keep' },
    ],
    appendMarker: '## 运行时数据区总览（补充）',
  },
]

// ── 删除重复的旧 tab（内容已并入根正文或被专门节点覆盖）────────────────
const REMOVE_TABS = [
  { ref: 'k_1782794616728_i5obct', tabId: 'jimi-28', label: '线程隔离的数据区' },
  { ref: 'k_1782794616728_i5obct', tabId: 'jimi-48', label: 'JVM 内存区域问答' },
]

// ── 纯问答卡拆分移除 ───────────────────────────────────────────────────
const CARD_REMOVE = {
  ref: 'k_vault_java_1vxm5o',
  treeId: 'tree_vault_java_1vxm5o',
  parentTreeId: 'tree_1783867183132_g5tf12',
  blockId: 'java_k_vault_java_1vxm5o',
  connectionId: 'conn_cat_java_syntax_java_k_vault_java_1vxm5o',
  edgeId: 'treebind:tree_1783867183132_g5tf12:tree_vault_java_1vxm5o',
  finalRef: 'k_1784045501009_x9izc5',
  finalText: [
    '补充：final 的常见用法',
    '',
    '- 修饰类：类不可被继承。',
    '- 修饰方法：方法不可被重写。',
    '- 修饰变量：变量不可被重新赋值；引用不可变，但引用指向的内容可变。',
    '- 修饰的方法可被 JVM 尝试内联，以提高运行效率。',
    '- 修饰的常量在编译阶段存入常量池。',
  ].join('\n'),
}

// ══════════════════════════════════════════════════════════════════════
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
const findTree = (root, id) => {
  let hit = null
  walk(root, (n, parent) => { if (n.id === id) hit = { node: n, parent } })
  return hit
}
const tabOf = (node, id) => (node?.card?.tabs ?? []).find((t) => t.id === id)
const fieldValue = (node, field) => field === 'rootContent' ? node?.card?.rootContent : tabOf(node, field.slice(4))?.content
const setFieldValue = (node, field, value) => {
  if (field === 'rootContent') node.card.rootContent = value
  else tabOf(node, field.slice(4)).content = value
}
const fieldLabel = (field) => field

// 按标记切段，返回 { kept, moved: [{target, text}] }
function splitBySegments(text, segments) {
  let cursor = 0
  const kept = []
  const moved = []
  for (const seg of segments) {
    const start = seg.from == null ? 0 : text.indexOf(seg.from, cursor)
    if (start < 0) throw new Error('找不到分段起点：' + seg.from)
    if (seg.from != null && start < cursor) throw new Error('分段起点早于游标：' + seg.from)
    const end = seg.to == null ? text.length : text.indexOf(seg.to, start)
    if (end < 0) throw new Error('找不到分段终点：' + seg.to)
    if (seg.action === 'keep') kept.push(text.slice(start, end))
    if (seg.action === 'move') moved.push({ target: seg.target, text: text.slice(start, end) })
    cursor = end
  }
  if (cursor < text.length) kept.push(text.slice(cursor))
  return { kept: kept.join(''), moved }
}

// ══════════════════════════════════════════════════════════════════════
// 预检
// ══════════════════════════════════════════════════════════════════════
const raw = Object.fromEntries(FILES.map((f) => [f, rd(f)]))
const tree = clone(JSON.parse(raw['tree-data.json']))
const pool = clone(JSON.parse(raw['node-pool.json']))
const index = clone(JSON.parse(raw['node-index.json']))
const blocks = clone(JSON.parse(raw['concept-blocks.json']))
const edges = clone(JSON.parse(raw['knowledge-edges.json']))

const problems = []

for (const r of RENAMES) {
  const hit = findTree(tree.root ?? tree, r.treeId)
  if (!hit) { problems.push(`tree 缺 ${r.treeId}`); continue }
  if (hit.node.nodeRef !== r.ref) problems.push(`${r.treeId} nodeRef ${hit.node.nodeRef} ≠ ${r.ref}`)
  if (hit.node.name !== r.from) problems.push(`${r.treeId} 树名「${hit.node.name}」≠ 预期「${r.from}」`)
  if (pool[r.ref]?.label !== r.from) problems.push(`${r.ref} label「${pool[r.ref]?.label}」≠ 预期「${r.from}」`)
  if (!r.to || r.to === r.from) problems.push(`重命名目标为空或未变：${r.ref}`)
}

for (const [ref, treeId, oldName] of TREE_ALIGN) {
  const hit = findTree(tree.root ?? tree, treeId)
  if (!hit) { problems.push(`tree 缺 ${treeId}`); continue }
  if (hit.node.nodeRef !== ref) problems.push(`${treeId} nodeRef ${hit.node.nodeRef} ≠ ${ref}`)
  if (hit.node.name !== oldName) problems.push(`${treeId} 树名「${hit.node.name}」≠ 预期「${oldName}」`)
  if (!pool[ref]?.label) problems.push(`pool 缺 ${ref}`)
  if (pool[ref]?.label === oldName) problems.push(`${ref} 的 pool label 与旧树名相同，无法对齐`)
}

for (const r of REPLACES) {
  const node = pool[r.ref]
  if (!node) { problems.push(`pool 缺 ${r.ref}`); continue }
  for (const field of r.fields) {
    const text = fieldValue(node, field)
    if (typeof text !== 'string') { problems.push(`${r.ref} 缺字段 ${fieldLabel(field)}`); continue }
    for (const [from] of r.pairs) {
      const count = text.split(from).length - 1
      if (count !== 1) problems.push(`${r.ref}/${fieldLabel(field)} 标记「${from}」出现 ${count} 次 ≠ 1`)
    }
  }
}

for (const r of REBUILDS) {
  const node = pool[r.ref]
  if (!node) { problems.push(`pool 缺 ${r.ref}`); continue }
  const source = fieldValue(node, r.rebuildFrom)
  const current = fieldValue(node, r.field)
  if (typeof source !== 'string') { problems.push(`${r.ref} 缺来源字段 ${fieldLabel(r.rebuildFrom)}`); continue }
  if (typeof current !== 'string') { problems.push(`${r.ref} 缺目标字段 ${fieldLabel(r.field)}`); continue }
  if (!current.includes(r.appendMarker)) problems.push(`${r.ref} 找不到追加标记「${r.appendMarker}」`)
  try {
    const { kept, moved } = splitBySegments(source, r.rebuildSegments)
    if (!kept.trim()) problems.push(`${r.ref} 重建后正文为空`)
    if (moved.length) problems.push(`${r.ref} 重建段不应包含 move`)
  } catch (err) {
    problems.push(`${r.ref}/${fieldLabel(r.rebuildFrom)}：${err.message}`)
  }
}

for (const r of REMOVE_TABS) {
  const node = pool[r.ref]
  if (!node) { problems.push(`pool 缺 ${r.ref}`); continue }
  const tab = tabOf(node, r.tabId)
  if (!tab) problems.push(`${r.ref} 缺 tab ${r.tabId}`)
  else if (tab.label !== r.label) problems.push(`${r.ref}/${r.tabId} label「${tab.label}」≠ 预期「${r.label}」`)
}

for (const s of SEGMENTS) {
  const node = pool[s.ref]
  if (!node) { problems.push(`pool 缺 ${s.ref}`); continue }
  const fields = [s.field, ...(s.alsoFields ?? [])]
  for (const field of fields) {
    const text = fieldValue(node, field)
    if (typeof text !== 'string') { problems.push(`${s.ref} 缺字段 ${fieldLabel(field)}`); continue }
    try {
      const { moved } = splitBySegments(text, s.segments)
      for (const m of moved) {
        if (!m.target?.ref || !pool[m.target.ref]) problems.push(`${s.ref} 搬移目标缺 ${m.target?.ref}`)
        for (const [from] of m.target?.headingPairs ?? []) {
          const count = m.text.split(from).length - 1
          if (count !== 1) problems.push(`${s.ref}→${m.target?.ref} 搬移段内标记「${from}」出现 ${count} 次 ≠ 1`)
        }
      }
    } catch (err) {
      problems.push(`${s.ref}/${fieldLabel(field)}：${err.message}`)
    }
  }
}

if (!pool[CARD_REMOVE.ref]) problems.push(`pool 缺 ${CARD_REMOVE.ref}`)
if (!findTree(tree.root ?? tree, CARD_REMOVE.treeId)) problems.push(`tree 缺 ${CARD_REMOVE.treeId}`)
if (!Object.prototype.hasOwnProperty.call(index, CARD_REMOVE.ref)) problems.push(`index 缺 ${CARD_REMOVE.ref}`)
if (!blocks.blocks.some((b) => b.id === CARD_REMOVE.blockId)) problems.push(`blocks 缺 ${CARD_REMOVE.blockId}`)
if (!blocks.connections.some((c) => c.id === CARD_REMOVE.connectionId)) problems.push(`connections 缺 ${CARD_REMOVE.connectionId}`)
if (!edges.some((e) => e.id === CARD_REMOVE.edgeId)) problems.push(`edges 缺 ${CARD_REMOVE.edgeId}`)
if (!pool[CARD_REMOVE.finalRef]) problems.push(`final 节点缺 ${CARD_REMOVE.finalRef}`)

if (problems.length) {
  console.error('❌ 预检失败：')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}

console.log('✅ 预检通过')
console.log(`   重命名：${RENAMES.length} 个（pool + tree）`)
console.log(`   树名对齐：${TREE_ALIGN.length} 个`)
console.log(`   问句标题：${REPLACES.reduce((n, r) => n + r.pairs.length, 0)} 处`)
console.log(`   分段搬移/裁剪：${SEGMENTS.length} 组`)
console.log(`   重建正文：${REBUILDS.length} 个；移除旧 tab：${REMOVE_TABS.length} 个`)
console.log(`   移除问答卡：${CARD_REMOVE.ref}（final 摘要并入 ${CARD_REMOVE.finalRef}）`)

if (MODE !== 'apply') {
  console.log('\n（预检模式，未写盘。加 --apply 落盘）')
  process.exit(0)
}

// ══════════════════════════════════════════════════════════════════════
// 落盘
// ══════════════════════════════════════════════════════════════════════
// 1) 标题
for (const r of RENAMES) {
  const hit = findTree(tree.root ?? tree, r.treeId)
  hit.node.name = r.to
  pool[r.ref].label = r.to
}
for (const [ref, treeId] of TREE_ALIGN) {
  const hit = findTree(tree.root ?? tree, treeId)
  hit.node.name = pool[ref].label
}

// 2) 问句标题
for (const r of REPLACES) {
  const node = pool[r.ref]
  for (const field of r.fields) {
    let text = fieldValue(node, field)
    for (const [from, to] of r.pairs) text = text.replace(from, to)
    setFieldValue(node, field, text)
  }
}

// 3) 分段搬移 / 裁剪
for (const s of SEGMENTS) {
  const node = pool[s.ref]
  const fields = [s.field, ...(s.alsoFields ?? [])]
  let firstMoved = null
  for (const field of fields) {
    const text = fieldValue(node, field)
    const { kept, moved } = splitBySegments(text, s.segments)
    setFieldValue(node, field, kept.trimEnd() + '\n')
    if (!firstMoved) firstMoved = moved
  }
  // 同一内容在多个字段重复时，只搬一次
  for (const m of firstMoved ?? []) {
    const target = pool[m.target.ref]
    let body = m.text.trim()
    for (const [from, to] of m.target.headingPairs ?? []) body = body.replace(from, to)
    target.card.rootContent = String(target.card.rootContent ?? '').trimEnd() + '\n\n' + body + '\n'
  }
}

// 3a) 用排好版的来源字段重建根正文
for (const r of REBUILDS) {
  const node = pool[r.ref]
  const current = String(fieldValue(node, r.field) ?? '')
  const appendAt = current.indexOf(r.appendMarker)
  if (appendAt < 0) throw new Error(`找不到追加标记 ${r.appendMarker}`)
  const appendText = current.slice(appendAt).trim()
  const { kept } = splitBySegments(String(fieldValue(node, r.rebuildFrom) ?? ''), r.rebuildSegments)
  setFieldValue(node, r.field, kept.trimEnd() + '\n\n' + appendText + '\n')
}

// 3b) 删除重复旧 tab
for (const r of REMOVE_TABS) {
  const node = pool[r.ref]
  const idx = (node.card.tabs ?? []).findIndex((t) => t.id === r.tabId)
  if (idx < 0) throw new Error(`找不到 ${r.ref}/${r.tabId}`)
  node.card.tabs.splice(idx, 1)
}

// 4) 拆分问答卡
pool[CARD_REMOVE.finalRef].card.rootContent =
  String(pool[CARD_REMOVE.finalRef].card.rootContent ?? '').trimEnd() + '\n\n' + CARD_REMOVE.finalText + '\n'
const cardHit = findTree(tree.root ?? tree, CARD_REMOVE.treeId)
const cardParent = cardHit.parent
const cardIdx = (cardParent.children ?? []).findIndex((c) => c.id === CARD_REMOVE.treeId)
if (cardIdx < 0) throw new Error('找不到 ' + CARD_REMOVE.treeId)
cardParent.children.splice(cardIdx, 1)
delete pool[CARD_REMOVE.ref]
delete index[CARD_REMOVE.ref]
blocks.blocks = blocks.blocks.filter((b) => b.id !== CARD_REMOVE.blockId)
blocks.connections = blocks.connections.filter((c) => c.id !== CARD_REMOVE.connectionId)
const remainingEdges = edges.filter((e) => e.id !== CARD_REMOVE.edgeId)
edges.length = 0
edges.push(...remainingEdges)

writeJsonKeepFormat(path.join(DATA, 'node-pool.json'), pool, hasTrailingNewline(raw['node-pool.json']))
writeJsonKeepFormat(path.join(DATA, 'tree-data.json'), tree, hasTrailingNewline(raw['tree-data.json']))
writeJsonKeepFormat(path.join(DATA, 'node-index.json'), index, hasTrailingNewline(raw['node-index.json']))
writeJsonKeepFormat(path.join(DATA, 'concept-blocks.json'), blocks, hasTrailingNewline(raw['concept-blocks.json']))
writeJsonKeepFormat(path.join(DATA, 'knowledge-edges.json'), edges, hasTrailingNewline(raw['knowledge-edges.json']))

// ══════════════════════════════════════════════════════════════════════
// 复核
// ══════════════════════════════════════════════════════════════════════
const pool2 = rdJson('node-pool.json')
const tree2 = rdJson('tree-data.json')
const index2 = rdJson('node-index.json')
const blocks2 = rdJson('concept-blocks.json')
const edges2 = rdJson('knowledge-edges.json')
const post = []

for (const r of RENAMES) {
  const hit = findTree(tree2.root ?? tree2, r.treeId)
  if (hit?.node.name !== r.to) post.push(`${r.treeId} 树名未改为 ${r.to}`)
  if (pool2[r.ref]?.label !== r.to) post.push(`${r.ref} label 未改为 ${r.to}`)
}
for (const [ref, treeId] of TREE_ALIGN) {
  const hit = findTree(tree2.root ?? tree2, treeId)
  if (hit?.node.name !== pool2[ref]?.label) post.push(`${treeId} 树名未对齐 ${pool2[ref]?.label}`)
}
for (const r of REPLACES) {
  const node = pool2[r.ref]
  for (const field of r.fields) {
    const text = String(fieldValue(node, field) ?? '')
    for (const [from] of r.pairs) if (text.includes(from)) post.push(`${r.ref}/${fieldLabel(field)} 仍含问句「${from}」`)
  }
}
for (const r of REBUILDS) {
  const text = String(fieldValue(pool2[r.ref], r.field) ?? '')
  for (const seg of r.rebuildSegments) {
    if (seg.action === 'drop' && seg.from && text.includes(seg.from)) post.push(`${r.ref} 仍含被裁段「${seg.from}」`)
  }
  if (!text.includes(r.appendMarker)) post.push(`${r.ref} 重建后缺「${r.appendMarker}」`)
  if (/ ## /.test(text)) post.push(`${r.ref} 重建后仍有行内标题`)
}
for (const r of REMOVE_TABS) {
  if (tabOf(pool2[r.ref], r.tabId)) post.push(`${r.ref} 仍含 tab ${r.tabId}`)
}
for (const s of SEGMENTS) {
  const node = pool2[s.ref]
  const fields = [s.field, ...(s.alsoFields ?? [])]
  for (const field of fields) {
    const text = String(fieldValue(node, field) ?? '')
    for (const seg of s.segments) {
      if ((seg.action === 'drop' || seg.action === 'move') && seg.from && text.includes(seg.from)) {
        post.push(`${s.ref}/${fieldLabel(field)} 仍含被${seg.action === 'drop' ? '裁' : '搬'}段「${seg.from}」`)
      }
    }
  }
  for (const seg of s.segments) {
    if (seg.action !== 'move' || !seg.target) continue
    const target = pool2[seg.target.ref]
    for (const [, to] of seg.target.headingPairs ?? []) {
      if (!String(target?.card?.rootContent ?? '').includes(to)) post.push(`${seg.target.ref} 未出现搬移标题「${to}」`)
    }
  }
}
if (pool2[CARD_REMOVE.ref]) post.push(`pool 仍含 ${CARD_REMOVE.ref}`)
if (findTree(tree2.root ?? tree2, CARD_REMOVE.treeId)) post.push(`tree 仍含 ${CARD_REMOVE.treeId}`)
if (Object.prototype.hasOwnProperty.call(index2, CARD_REMOVE.ref)) post.push(`index 仍含 ${CARD_REMOVE.ref}`)
if (blocks2.blocks.some((b) => b.id === CARD_REMOVE.blockId)) post.push(`blocks 仍含 ${CARD_REMOVE.blockId}`)
if (blocks2.connections.some((c) => c.id === CARD_REMOVE.connectionId)) post.push(`connections 仍含 ${CARD_REMOVE.connectionId}`)
if (edges2.some((e) => e.id === CARD_REMOVE.edgeId)) post.push(`edges 仍含 ${CARD_REMOVE.edgeId}`)
if (!String(pool2[CARD_REMOVE.finalRef]?.card?.rootContent ?? '').includes('补充：final 的常见用法')) post.push(`final 节点未出现摘要`)

if (post.length) {
  console.error('❌ 复核失败：')
  for (const p of post) console.error('  - ' + p)
  process.exit(1)
}
console.log('✅ 落盘完成，复核通过')
console.log(`   文件 md5：${FILES.map((f) => `${f}:${md5(rd(f)).slice(0, 8)}`).join('  ')}`)
