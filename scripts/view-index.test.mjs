import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBlockNodeIndex,
  resolveBlockNodeId,
} from '../src/knowledge/viewIndex.ts';

const block = (id, extra = {}) => ({ id, label: id, color: '#38bdf8', x: 0, y: 0, ...extra });

test('星系块 → 节点：显式 nodeId 优先于手工块别名', () => {
  assert.equal(resolveBlockNodeId(block('oop_mro')), 'k_oop_mro');
  assert.equal(resolveBlockNodeId(block('oop_class')), 'k_1782836111549_qetpvx');
  assert.equal(resolveBlockNodeId(block('oop_attribute')), 'k_1784128568399_dmfdv7');
  assert.equal(resolveBlockNodeId(block('oop_instance')), 'k_1783238676302_ggr3kg');
  assert.equal(resolveBlockNodeId(block('oop_inheritance')), 'k_1783167541244_d3d092');
  assert.equal(resolveBlockNodeId(block('oop_metaclass')), 'k_class_programming_metaclass');
  assert.equal(resolveBlockNodeId(block('oop_multi_inheritance')), 'k_oop_multi_inheritance');
  assert.equal(resolveBlockNodeId(block('oop_duck_typing')), 'k_oop_duck_typing');
  assert.equal(resolveBlockNodeId(block('oop_abc')), 'k_oop_abc');
  assert.equal(resolveBlockNodeId(block('lex_pattern')), 'k_galaxy_lex_pattern');
  assert.equal(resolveBlockNodeId(block('oop_mro', { nodeId: 'k_custom' })), 'k_custom');
  assert.equal(resolveBlockNodeId(block('not_a_known_block')), null);
});

test('节点 → 星系块：同一节点取首个块，块 → 节点包含别名', () => {
  const index = buildBlockNodeIndex([
    block('b1', { nodeId: 'n1' }),
    block('b2', { nodeId: 'n1' }),
    block('oop_mro'),
    block('plain'),
  ]);

  assert.equal(index.blockIdByNodeId.get('n1'), 'b1');
  assert.equal(index.blockIdByNodeId.get('k_oop_mro'), 'oop_mro');
  assert.equal(index.nodeIdByBlockId.get('b2'), 'n1');
  assert.equal(index.nodeIdByBlockId.get('oop_mro'), 'k_oop_mro');
  assert.equal(index.nodeIdByBlockId.has('plain'), false);
  assert.equal(index.blockIdByNodeId.size, 2);
});
