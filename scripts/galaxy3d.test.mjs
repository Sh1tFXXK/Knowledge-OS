import assert from 'node:assert/strict';
import test from 'node:test';
import {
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
