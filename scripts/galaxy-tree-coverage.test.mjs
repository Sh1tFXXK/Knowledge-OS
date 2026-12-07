import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  buildGalaxyGraph,
  withoutMechanismBlocks,
} from '../src/knowledge/galaxy.ts';
import { resolveBlockNodeId } from '../src/knowledge/viewIndex.ts';

const readData = (name) =>
  JSON.parse(fs.readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));

test('星系投影：每个可见概念都能在目录树里定位', () => {
  const substrate = readData('concept-blocks.json');
  const tree = readData('tree-data.json');
  const nodePool = readData('node-pool.json');
  const visible = withoutMechanismBlocks(substrate.blocks, substrate.connections ?? []);
  const graph = buildGalaxyGraph(visible.blocks, visible.connections);
  const governorIds = new Set(graph.facets.map((facet) => facet.id));
  const concepts = visible.blocks.filter((block) => !governorIds.has(block.id));

  // 一次遍历建索引；按概念逐个 collectTreeReferencesByNodeRef 是 O(概念数 × 树节点数)，
  // 在完整测试套件并行跑时会顶到 5s 超时。
  const mountedRefs = new Set();
  const collectRefs = (node) => {
    if (node.nodeRef) mountedRefs.add(node.nodeRef);
    for (const child of node.children ?? []) collectRefs(child);
  };
  collectRefs(tree);

  const missing = [];
  for (const block of concepts) {
    const nodeId = resolveBlockNodeId(block);
    if (!nodeId) {
      missing.push(`${block.label}（无 nodeId）`);
      continue;
    }
    if (!nodePool[nodeId]) {
      missing.push(`${block.label}（节点池缺 ${nodeId}）`);
      continue;
    }
    if (!mountedRefs.has(nodeId)) {
      missing.push(`${block.label}（目录树未挂载 ${nodeId}）`);
    }
  }

  assert.deepEqual(missing, [], `星系概念未落到目录树：\n${missing.join('\n')}`);
});
