import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const readData = (name) =>
  JSON.parse(fs.readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));

const CONJUNCTION = /[与或和及]|以及/;

// 技术术语中的「与/或/和」不是并列连接。
const ALLOWED_NAMES = new Set([
  '校验和 / checksum',
  '布尔或 or',
  '逻辑与（&&）',
  '逻辑与赋值（&&=）',
  '逻辑或（||）',
  '逻辑或赋值（||=）',
  '按位与（&）',
  '按位与赋值（&=）',
  '按位或（|）',
  '按位或赋值（|=）',
  '按位异或（^）',
  '按位异或赋值 (^=)',
]);

test('节点名不得用关联词拼接多个概念', () => {
  const nodePool = readData('node-pool.json');
  const tree = readData('tree-data.json');
  const substrate = readData('concept-blocks.json');
  const violations = [];

  const check = (where, name) => {
    if (typeof name === 'string' && CONJUNCTION.test(name) && !ALLOWED_NAMES.has(name)) {
      violations.push(`${where}: ${name}`);
    }
  };

  for (const [id, node] of Object.entries(nodePool)) {
    check(`node-pool/${id}.label`, node.label);
    check(`node-pool/${id}.card.title`, node.card?.title);
    check(`node-pool/${id}.tags[0]`, node.tags?.[0]);
  }

  const walkTree = (node) => {
    check(`tree/${node.id}.name`, node.name);
    for (const child of node.children ?? []) walkTree(child);
  };
  walkTree(tree);

  for (const block of substrate.blocks ?? []) {
    check(`block/${block.id}.label`, block.label);
  }

  assert.deepEqual(violations, [], `仍有节点名用关联词连接多个概念：\n${violations.join('\n')}`);
});
