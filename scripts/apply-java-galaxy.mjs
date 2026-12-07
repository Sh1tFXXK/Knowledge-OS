/**
 * Java 接入星系：按 java 子树章节生成管辖块（cat_java_*）与概念块（java_*），
 * 写入 data/concept-blocks.json 的 blocks / connections。
 *
 * 领域 = java 子树全部一级章节（结构化接入，不按语义活跃度设门槛）：
 * 已有 8 个领域沿用原 id/颜色/归属优先级，其余章节自动补齐，任何章节不因活跃度低被漏掉。
 *
 * 概念块挑选：每个领域取其章节全体成员（无度数门槛、无数量上限）；
 * 按内部语义度数降序摆放，活跃概念更靠近领域核心。
 * 连线：语义边两端都在精选集 → 生成 kind 未设的普通连线（紫色知识连线由
 * projectKnowledgeEdges 在运行时从 knowledge-edges.json 派生，此处只落画布手工连线）。
 *
 * 运行：node scripts/apply-java-galaxy.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const here = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(here, '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(REPO, file), 'utf8'));

const pool = read('data/node-pool.json');
const edges = read('data/knowledge-edges.json');
const tree = read('data/tree-data.json');
const blocksPath = path.join(REPO, 'data/concept-blocks.json');
const data = JSON.parse(fs.readFileSync(blocksPath, 'utf8'));

const TAXONOMY = new Set(['belongs-to', 'contains']);
const sem = edges.filter((e) => !TAXONOMY.has(e.type));

const chapterMatches = (ref) => {
  const out = [];
  const walk = (n) => {
    if (n.nodeRef === ref) out.push(n);
    (n.children ?? []).forEach(walk);
  };
  walk(tree);
  return out;
};

const membersOf = (ref) => {
  const out = new Set();
  for (const ch of chapterMatches(ref)) {
    const walk = (n) => {
      if (n.nodeRef && n.nodeRef !== ref) out.add(n.nodeRef);
      (n.children ?? []).forEach(walk);
    };
    walk(ch);
  }
  return out;
};

// ── 领域定义（顺序 = 归属优先级；颜色沿用星系调色盘）──────────────────────────
// 既有 8 领域显式声明（沿用原 id/颜色/cap）；java 子树其余一级章节由
// discoverDomains() 自动补齐 —— 结构化接入，任何章节不因活跃度低被漏掉。
// 集合框架排最前：List/Map/Collection 等核心接口同时挂在 并发编程>外部引用类型 下，
// 归属优先给更具体的集合领域，避免集合壳被并发吸干。
const JAVA_DOMAINS = [
  { ref: 'k_1785664228019_k7eq57', id: 'cat_java_collections', label: '集合框架', color: '#38bdf8', cap: Infinity, desc: 'Collection 继承树、Map 家族与迭代器协议' },
  { ref: 'k_1782846767165_l599je', id: 'cat_java_concurrency', label: '并发编程', color: '#f59e0b', cap: Infinity, desc: 'JUC、Executor 框架、线程状态与并发工具' },
  { ref: 'k_1786289209529_37qs8h', id: 'cat_java_reflection', label: '反射', color: '#a78bfa', cap: Infinity, desc: 'AnnotatedElement、Executable 与 Type 体系' },
  { ref: 'k_1782820185793_jpet7h', id: 'cat_java_classload', label: '类加载机制', color: '#34d399', cap: Infinity, desc: '加载-链接-初始化生命周期与类加载器' },
  { ref: 'k_1784531131067_9tdszo', id: 'cat_java_locks', label: '锁', color: '#ef4444', cap: Infinity, desc: '偏向锁升级、AQS 与读写锁状态机' },
  { ref: 'k_java_common_libraries', id: 'cat_java_commonlib', label: '类库', color: '#f472b6', cap: Infinity, desc: 'IO 流、字符串与常用工具类' },
  { ref: 'k_1783867183071_xrnl1e', id: 'cat_java_syntax', label: 'Java语法', color: '#facc15', cap: Infinity, desc: 'Lambda、泛型、volatile 等语言构件' },
  { ref: 'k_1782834118965_n5r1fr', id: 'cat_java_oop', label: '面向对象', color: '#fb923c', cap: Infinity, desc: '封装、继承、多态与类间关系（三大特性）',
    // 小章节并入：对象/包/序列化 作为面向对象的补充成员（不单独立域）
    extraRefs: ['k_1783238676302_ggr3kg' /* 对象 */, 'k_1784281148267_2scm9i' /* 包 */, 'k_1787818794698_9mccgx' /* 序列化 */],
  },
];

// ── 自动补齐：java 子树下其余一级章节 → 新领域（结构化，不设活跃度门槛）────────
const JAVA_SUBTREE_REF = 'k_1782746457581_30q8ao'; // 编程语言 > java
const PALETTE = ['#2dd4bf', '#c084fc', '#f97316', '#84cc16', '#e879f9', '#60a5fa', '#fbbf24', '#4ade80', '#f472b6', '#22d3ee'];

const discoverDomains = () => {
  const absorbed = new Set(JAVA_DOMAINS.flatMap((d) => d.extraRefs ?? []));
  const known = new Set([...JAVA_DOMAINS.map((d) => d.ref), ...absorbed]);
  const out = [];
  for (const ch of chapterMatches(JAVA_SUBTREE_REF)) {
    for (const child of ch.children ?? []) {
      if (!child.nodeRef || known.has(child.nodeRef)) continue;
      // 一级章节成员（含嵌套）
      const count = membersOf(child.nodeRef).size;
      if (count === 0 && !(child.children ?? []).length) continue;
      known.add(child.nodeRef);
      const slug = (child.nodeRef ?? child.id ?? child.name ?? '')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 40);
      const label = child.name ?? child.label ?? slug;
      out.push({
        ref: child.nodeRef,
        id: `cat_java_${slug || out.length}`,
        label,
        color: PALETTE[out.length % PALETTE.length],
        cap: Infinity,
        desc: `java 子树章节「${label}」（自动接入）`,
      });
    }
  }
  return out;
};

const JAVA_DOMAINS_ALL = [...JAVA_DOMAINS, ...discoverDomains()];

// ── 成员度数（内部语义边）───────────────────────────────────────────────────
// extraRefs：并入主领域的补充章节（成员随主领域走，不单独立域）
const domainRefsOf = (d) => [d.ref, ...(d.extraRefs ?? [])];
const allMembers = new Set();
for (const d of JAVA_DOMAINS_ALL) for (const ref of domainRefsOf(d)) for (const id of membersOf(ref)) allMembers.add(id);
const degree = new Map();
for (const e of sem) {
  if (allMembers.has(e.source) && allMembers.has(e.target)) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
}

// ── 挑选概念块（首个匹配领域优先，防跨章重复）────────────────────────────────
// 结构化接入：章节全体成员入选（无度数门槛、无数量上限）；
// 按内部语义度数降序排列 → 活跃概念摆得更靠近领域核心。
const domainOf = new Map();
const curatedByDomain = new Map();
for (const d of JAVA_DOMAINS_ALL) {
  const ids = domainRefsOf(d).flatMap((ref) => [...membersOf(ref)]).filter((id) => pool[id]);
  ids.sort((a, b) => (degree.get(b) ?? 0) - (degree.get(a) ?? 0) || a.localeCompare(b));
  const picked = ids.slice(0, d.cap);
  curatedByDomain.set(d.id, picked);
  for (const id of picked) if (!domainOf.has(id)) domainOf.set(id, d.id);
}

// ── 布局：按领域环形摆放（沿用 python 星系的散布风格）────────────────────────
const totalDomains = JAVA_DOMAINS_ALL.length;
const RING = 620;
let blockSeq = 0;
const newBlocks = [];
const newConnections = [];
const blockIdByNode = new Map();

for (const [di, d] of JAVA_DOMAINS_ALL.entries()) {
  const angle = (di / totalDomains) * Math.PI * 2;
  const gx = Math.round(Math.cos(angle) * RING);
  const gy = Math.round(Math.sin(angle) * RING);
  // 管辖块
  newBlocks.push({
    id: d.id,
    nodeId: d.ref,
    label: d.label,
    desc: d.desc,
    kind: 'structure',
    color: d.color,
    x: gx,
    y: gy,
    isContainer: false,
  });
  // 概念块围绕领域核心散布
  const members = curatedByDomain.get(d.id) ?? [];
  members.forEach((nodeId, mi) => {
    const node = pool[nodeId];
    if (!node) return;
    const spread = 150 + (mi % 3) * 55;
    const ma = angle + (mi / Math.max(1, members.length)) * Math.PI * 2 * 0.72;
    const id = `java_${nodeId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 42)}`;
    if (blockIdByNode.has(nodeId)) return;
    blockIdByNode.set(nodeId, id);
    blockSeq += 1;
    newBlocks.push({
      id,
      nodeId,
      label: node.label,
      desc: (node.card?.rootContent ?? '').split('\n')[0].slice(0, 80) || undefined,
      kind: 'concept',
      color: d.color,
      x: Math.round(gx + Math.cos(ma) * spread),
      y: Math.round(gy + Math.sin(ma) * spread),
      isContainer: false,
    });
    newConnections.push({
      id: `conn_${d.id}_${id}`,
      sourceBlockId: d.id,
      targetBlockId: id,
      label: d.label,
      color: d.color,
    });
  });
}

// ── 概念间语义连线（两端都在精选集）─────────────────────────────────────────
const seenPairs = new Set();
for (const e of sem) {
  const s = blockIdByNode.get(e.source);
  const t = blockIdByNode.get(e.target);
  if (!s || !t || s === t) continue;
  const key = s < t ? `${s}|${t}` : `${t}|${s}`;
  if (seenPairs.has(key)) continue;
  seenPairs.add(key);
  newConnections.push({
    id: `conn_java_sem_${e.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50)}`,
    sourceBlockId: s,
    targetBlockId: t,
    label: e.label || e.type,
    color: '#38bdf8',
  });
}

// ── 合并写入（幂等：已有同 id 块/线跳过）────────────────────────────────────
const existingBlockIds = new Set(data.blocks.map((b) => b.id));
const existingConnIds = new Set(data.connections.map((c) => c.id));
const addBlocks = newBlocks.filter((b) => !existingBlockIds.has(b.id));
const addConns = newConnections.filter((c) => !existingConnIds.has(c.id));

console.log(`新增块: ${addBlocks.length}（管辖 ${JAVA_DOMAINS_ALL.length} + 概念 ${addBlocks.length - JAVA_DOMAINS_ALL.length}）`);
console.log(`新增连线: ${addConns.length}`);
console.log(`画布前: blocks ${data.blocks.length}, connections ${data.connections.length}`);

data.blocks.push(...addBlocks);
data.connections.push(...addConns);
fs.writeFileSync(blocksPath, JSON.stringify(data, null, 2) + '\n');
console.log(`画布后: blocks ${data.blocks.length}, connections ${data.connections.length}`);
