/**
 * 生成 data/python-relations.json（全量 Python 节点的概念关系投影）。
 *
 * 这是派生文件，不是真源：任何时候都能从 data/node-pool.json 重建。
 * 运行：bun scripts/build-python-relations.ts
 *
 * 为什么预生成：首屏 store 只加载 node-index.json（无正文 card），
 * 关系推导需要节点正文；在构建期按真源算一次，前端直接读产物。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { derivePythonRelations } from '../src/knowledge/pythonLibraryRelations';
import type { NodeIndexEntry } from '../src/types';

const root = join(import.meta.dir, '..');
const dataDir = join(root, 'data');
const poolPath = join(dataDir, 'node-pool.json');
const outPath = join(dataDir, 'python-relations.json');
const checkOnly = process.argv.includes('--check');

interface PoolFile {
  nodes?: Record<string, unknown>;
}

interface RawNode {
  id: string;
  label: string;
  tags?: string[];
  dimensions?: string[];
  redirect?: string;
  redirectTo?: string;
  canonicalNodeId?: string;
  status?: string;
  card?: { rootContent?: string };
}

const pool = JSON.parse(readFileSync(poolPath, 'utf8')) as PoolFile | Record<string, RawNode>;
const rawNodes = Object.values((pool as PoolFile).nodes ?? (pool as Record<string, RawNode>)) as RawNode[];

const isPython = (node: RawNode) =>
  node.id.startsWith('k_py_') || Boolean(node.dimensions?.includes('python'));
const isRedirect = (node: RawNode) =>
  Boolean(node.redirect || node.redirectTo || node.canonicalNodeId) || node.status === 'archived-redirect';

const nodes = rawNodes.filter((node) => isPython(node) && !isRedirect(node));
const relations = derivePythonRelations(nodes as unknown as NodeIndexEntry[]);

const rows = relations.map((relation) => [relation.source, relation.target, relation.label, relation.kind]);
const payload = `${JSON.stringify(rows)}\n`;

if (checkOnly) {
  const current = readFileSync(outPath, 'utf8');
  if (current !== payload) {
    console.error('✖ python-relations.json 已过期，请运行 bun scripts/build-python-relations.ts');
    process.exit(1);
  }
  console.log(`✔ python-relations.json 与真源一致（${rows.length} 条关系）`);
} else {
  writeFileSync(outPath, payload);
  const kb = (Buffer.byteLength(payload) / 1024).toFixed(1);
  const kinds = rows.reduce<Record<string, number>>((acc, row) => {
    const kind = String(row[3]);
    acc[kind] = (acc[kind] ?? 0) + 1;
    return acc;
  }, {});
  console.log(
    `✔ python-relations.json：${rows.length} 条关系（mention ${kinds.mention ?? 0} / sequence ${kinds.sequence ?? 0}）· ${kb} KB`,
  );
}
