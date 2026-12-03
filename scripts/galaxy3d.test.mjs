import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGalaxyScene3D,
  computeVisibleConceptLabels,
  hitTestGalaxy3D,
  projectPoint3D,
  zoomCameraAtPoint,
} from '../src/knowledge/galaxy3d.ts';

test('zoomCameraAtPoint 保持焦点平面上光标点屏幕坐标不变', () => {
  const cam = { yaw: 0.4, pitch: 0.3, zoom: 0.8, panX: 30, panY: -20, fov: 900 };
  const width = 1200;
  const height = 800;
  const originPoint = { x: 0, y: 0, z: 0 };
  const pOriginBefore = projectPoint3D(originPoint, cam, width, height);
  const zoomed = zoomCameraAtPoint(cam, 1.5, pOriginBefore.sx, pOriginBefore.sy, width, height);
  const pOriginAfter = projectPoint3D(originPoint, zoomed, width, height);
  assert.ok(Math.abs(pOriginAfter.sx - pOriginBefore.sx) < 1e-6);
  assert.ok(Math.abs(pOriginAfter.sy - pOriginBefore.sy) < 1e-6);
});

test('computeVisibleConceptLabels 自动避让重叠并强制保留焦点与避开领域障碍', () => {
  const visible = computeVisibleConceptLabels(
    [
      { id: 'low', sx: 200, sy: 200, w: 70, h: 22, priority: 10, forceVisible: false },
      { id: 'high', sx: 210, sy: 204, w: 70, h: 22, priority: 100, forceVisible: false },
      { id: 'under_domain', sx: 400, sy: 400, w: 70, h: 22, priority: 90, forceVisible: false },
      { id: 'focused', sx: 212, sy: 205, w: 70, h: 22, priority: 1, forceVisible: true },
    ],
    1200,
    800,
    64,
    [{ sx: 400, sy: 400, w: 120, h: 28 }],
  );
  assert.equal(visible.has('focused'), true);
  assert.equal(visible.has('high'), false);
  assert.equal(visible.has('low'), false);
  assert.equal(visible.has('under_domain'), false);
});

test('hitTestGalaxy3D 优先拾取近处星点，未命中星点时回落到领域球体', () => {
  const domains = [{ id: 'dom1', sx: 300, sy: 300, depth: 500, hitRadius: 24 }];
  const concepts = [{ id: 'c1', sx: 310, sy: 300, depth: 480, hitRadius: 12 }];
  assert.deepEqual(hitTestGalaxy3D(309, 300, domains, concepts), { kind: 'concept', id: 'c1' });
  assert.deepEqual(hitTestGalaxy3D(285, 300, domains, concepts), { kind: 'domain', id: 'dom1' });
  assert.equal(hitTestGalaxy3D(100, 100, domains, concepts), null);
});

test('buildGalaxyScene3D 用真实连线生成领域壳、支柱嵌套与全部边类型', () => {
  const mkNode = (id, label, facets, degree = 0) => ({
    id,
    label,
    color: '#38bdf8',
    facets,
    degree,
  });
  const graph = {
    facets: [
      { id: 'facet_a', label: 'A', color: '#38bdf8', members: ['a1', 'a2', 'a3', 'a4'] },
      { id: 'facet_b', label: 'B', color: '#f472b6', members: ['b1', 'b2'] },
      { id: 'facet_c', label: 'C', color: '#a78bfa', members: [] },
    ],
    nodes: [
      mkNode('a1', 'a1', ['facet_a'], 2),
      mkNode('a2', 'a2', ['facet_a'], 3),
      mkNode('a3', 'a3', ['facet_a'], 2),
      mkNode('a4', 'a4', ['facet_a'], 1),
      mkNode('b1', 'b1', ['facet_b'], 1),
      mkNode('b2', 'b2', ['facet_b'], 1),
      mkNode('x', 'bridge', ['facet_a', 'facet_b'], 2),
    ],
  };
  const mkConn = (id, sourceBlockId, targetBlockId, label = '') => ({
    id,
    sourceBlockId,
    targetBlockId,
    label,
    color: '#38bdf8',
  });
  const connections = [
    mkConn('c1', 'facet_a', 'a1'),
    mkConn('c2', 'facet_a', 'a2'),
    mkConn('c3', 'facet_b', 'b1'),
    mkConn('c4', 'facet_b', 'b2'),
    mkConn('c5', 'facet_a', 'x'),
    mkConn('c6', 'facet_b', 'x'),
    mkConn('c7', 'a2', 'a3', '嵌套'),
    mkConn('c8', 'a3', 'a4', '派生'),
    mkConn('c9', 'a1', 'b1', '跨域'),
    mkConn('c10', 'facet_a', 'facet_b', '关联'),
  ];

  const scene = buildGalaxyScene3D(graph, connections);
  assert.equal(scene.domains.length, 3);
  assert.equal(scene.concepts.length, 7);
  assert.equal(scene.concepts.filter((c) => c.isBridge).length, 1);

  const domainA = scene.domains.find((d) => d.facet.id === 'facet_a');
  assert.ok(domainA);
  assert.ok(domainA.pillarNests.length >= 1, '支柱子壳应包裹 a2 的嵌套子概念');

  for (const c of scene.concepts) {
    if (c.isBridge) continue;
    const d = scene.domainMap.get(c.facetId);
    assert.ok(d, `缺少 ${c.node.id} 的宿主领域`);
    const dist = Math.hypot(c.pos.x - d.pos.x, c.pos.y - d.pos.y, c.pos.z - d.pos.z);
    assert.ok(dist <= d.shellRadius + 0.5, `${c.node.id} 超出领域壳`);
  }

  for (let i = 0; i < scene.domains.length; i += 1) {
    for (let j = i + 1; j < scene.domains.length; j += 1) {
      const a = scene.domains[i];
      const b = scene.domains[j];
      const dist = Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y, b.pos.z - a.pos.z);
      assert.ok(dist >= a.shellRadius + b.shellRadius - 0.5, '领域壳不应互相穿插');
    }
  }

  const kinds = new Set(scene.edges.map((e) => e.kind));
  for (const kind of ['cross-node', 'bridge-domain', 'pillar-child', 'intra-node', 'domain-link']) {
    assert.ok(kinds.has(kind), `缺少 ${kind} 边`);
  }
  assert.equal(scene.edges.filter((e) => e.kind === 'bridge-domain').length, 2);
  for (const e of scene.edges) {
    if (e.kind === 'intra-node' || e.kind === 'cross-node' || e.kind === 'domain-link') {
      assert.ok(e.bundleMid, `${e.kind} 应带有 bundling 控制点`);
    }
  }
  assert.equal(scene.stars.length, 160);
});
