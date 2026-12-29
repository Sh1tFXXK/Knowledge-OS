import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const tree = JSON.parse(
  fs.readFileSync(new URL('../data/tree-data.json', import.meta.url), 'utf8'),
);

/** 计算机科学顶级领域：固定不可变。新增知识只能挂到这些领域之下。 */
const EXPECTED_CS_TOP_LEVEL = [
  ['硬件', 'k_acm2012_hardware'],
  ['网络', 'k_acm2012_networks'],
  ['软件工程', 'k_cs_software_engineering'],
  ['信息系统', 'k_acm2012_information_systems'],
  ['以人为中心的计算', 'k_acm2012_human_centered_computing'],
  ['计算方法', 'k_cs_computing_methodologies'],
  ['应用计算', 'k_acm2012_applied_computing'],
  ['计算理论', 'school_computation_theory'],
  ['安全', 'school_security'],
  ['系统组织', 'k_acm2012_systems_organization'],
  ['社会职业议题', 'k_cs_social_professional_topics'],
  ['通用参考', 'k_cs_general_reference'],
];

test('计算机科学顶级领域固定不可变', () => {
  const cs = tree.children.find((child) => child.name === '计算机科学');
  assert.ok(cs, '缺少「计算机科学」根节点');
  assert.deepEqual(
    (cs.children ?? []).map((child) => [child.name, child.nodeRef]),
    EXPECTED_CS_TOP_LEVEL,
  );
  const byName = (name) => (cs.children ?? []).find((child) => child.name === name);
  const softwareRefs = (byName('软件工程')?.children ?? []).map((child) => child.nodeRef);
  assert.deepEqual(softwareRefs, [
    'k_acm2012_software_organization',
    'k_acm2012_software_notations',
    'k_acm2012_software_tools',
    'k_1783873300296_o38v1d',
  ]);
  const computingRefs = (byName('计算方法')?.children ?? []).map((child) => child.nodeRef);
  assert.deepEqual(computingRefs, [
    'k_acm2012_artificial_intelligence',
    'k_acm2012_graphics',
  ]);
  const systemRefs = (byName('系统组织')?.children ?? []).map((child) => child.nodeRef);
  assert.ok(
    systemRefs.includes('k_acm2012_concurrency'),
    '并发应归入系统组织下，不得作为顶级领域',
  );
});
