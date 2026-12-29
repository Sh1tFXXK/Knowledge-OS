import assert from 'node:assert/strict';
import test from 'node:test';
import { fitCameraToPoints3D, projectPoint3D } from '../src/knowledge/galaxy3d.ts';

const camera = {
  yaw: 0.52,
  pitch: 0.72,
  zoom: 0.5,
  panX: 0,
  panY: 0,
  fov: 880,
};

const points = [
  { x: -620, y: -360, z: -280 },
  { x: 680, y: -300, z: 160 },
  { x: -500, y: 420, z: 320 },
  { x: 540, y: 380, z: -140 },
  { x: 0, y: 0, z: 0 },
];

test('相机拟合：点云完整落在安全区内，且按安全区中心居中', () => {
  const width = 1600;
  const height = 900;
  const insets = { left: 214, right: 42, top: 24, bottom: 72 };
  const fitted = fitCameraToPoints3D(points, camera, width, height, insets, 0.2, 3.2);
  assert.ok(fitted);

  const projected = points.map((p) => projectPoint3D(p, fitted, width, height));
  assert.ok(projected.every((p) => p.visible));
  const minX = Math.min(...projected.map((p) => p.sx));
  const maxX = Math.max(...projected.map((p) => p.sx));
  const minY = Math.min(...projected.map((p) => p.sy));
  const maxY = Math.max(...projected.map((p) => p.sy));
  const targetW = width - insets.left - insets.right;
  const targetH = height - insets.top - insets.bottom;

  assert.ok(minX >= insets.left - 0.5, `left ${minX} < ${insets.left}`);
  assert.ok(maxX <= width - insets.right + 0.5, `right ${maxX} > ${width - insets.right}`);
  assert.ok(minY >= insets.top - 0.5, `top ${minY} < ${insets.top}`);
  assert.ok(maxY <= height - insets.bottom + 0.5, `bottom ${maxY} > ${height - insets.bottom}`);
  assert.ok(maxX - minX <= targetW + 0.5);
  assert.ok(maxY - minY <= targetH + 0.5);
  assert.ok(Math.abs((minX + maxX) / 2 - (insets.left + targetW / 2)) < 1.5);
  assert.ok(Math.abs((minY + maxY) / 2 - (insets.top + targetH / 2)) < 1.5);
});

test('相机拟合：左右面板同时让出后，星图完整落在两侧面板之间', () => {
  const width = 1600;
  const height = 900;
  const insets = { left: 214, right: 382, top: 24, bottom: 72 };
  const fitted = fitCameraToPoints3D(points, camera, width, height, insets, 0.2, 3.2);
  assert.ok(fitted);

  const projected = points.map((p) => projectPoint3D(p, fitted, width, height));
  const minX = Math.min(...projected.map((p) => p.sx));
  const maxX = Math.max(...projected.map((p) => p.sx));
  const minY = Math.min(...projected.map((p) => p.sy));
  const maxY = Math.max(...projected.map((p) => p.sy));

  assert.ok(minX >= insets.left - 0.5, `left ${minX} < ${insets.left}`);
  assert.ok(maxX <= width - insets.right + 0.5, `right ${maxX} > ${width - insets.right}`);
  assert.ok(minY >= insets.top - 0.5, `top ${minY} < ${insets.top}`);
  assert.ok(maxY <= height - insets.bottom + 0.5, `bottom ${maxY} > ${height - insets.bottom}`);
  const safeCenterX = insets.left + (width - insets.left - insets.right) / 2;
  assert.ok(Math.abs((minX + maxX) / 2 - safeCenterX) < 1.5);
});

test('相机拟合：让出左侧导航后取景中心随安全区平移，不会回到旧容器中心', () => {
  const width = 1200;
  const height = 760;
  const wide = fitCameraToPoints3D(
    points,
    camera,
    width,
    height,
    { left: 20, right: 20, top: 20, bottom: 60 },
    0.2,
    3.2,
  );
  const docked = fitCameraToPoints3D(
    points,
    camera,
    width,
    height,
    { left: 210, right: 20, top: 20, bottom: 60 },
    0.2,
    3.2,
  );
  assert.ok(wide && docked);
  assert.ok(docked.zoom <= wide.zoom + 1e-6);

  const projected = points.map((p) => projectPoint3D(p, docked, width, height));
  const minX = Math.min(...projected.map((p) => p.sx));
  const maxX = Math.max(...projected.map((p) => p.sx));
  assert.ok(Math.abs((minX + maxX) / 2 - (210 + (width - 230) / 2)) < 1.5);
});
