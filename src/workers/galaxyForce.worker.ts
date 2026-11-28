/**
 * 星系力导向物理 Worker：主线程零物理计算。
 *
 * 状态全用 TypedArray（Float32Array），O(n²) 排斥带截止距离，
 * 能量收敛后自停（clearInterval + settled 消息），主线程随之静默。
 * 位置以 transferable buffer 回传，主线程零拷贝。
 */

let px: Float32Array;
let py: Float32Array;
let vx: Float32Array;
let vy: Float32Array;
let facets: number[][] = [];
let anchors: Float32Array = new Float32Array(0);
let count = 0;
let worldW = 1560;
let worldH = 1100;
let timer: ReturnType<typeof setInterval> | null = null;
let settledStreak = 0;
let ticks = 0;

function tick(): void {
  let energy = 0;
  // 1) 面引力（多面 = 多向合力）+ 中心重力 + 阻尼
  for (let i = 0; i < count; i += 1) {
    let ax = 0;
    let ay = 0;
    const fl = facets[i];
    for (let k = 0; k < fl.length; k += 1) {
      const fi = fl[k];
      ax += (anchors[fi * 2] - px[i]) * 0.0035;
      ay += (anchors[fi * 2 + 1] - py[i]) * 0.0035;
    }
    ax += (worldW / 2 - px[i]) * 0.0006;
    ay += (worldH / 2 - py[i]) * 0.0006;
    vx[i] = (vx[i] + ax) * 0.86;
    vy[i] = (vy[i] + ay) * 0.86;
  }
  // 2) 星体排斥（截止 120px，超距跳过）
  for (let i = 0; i < count; i += 1) {
    const pxi = px[i];
    const pyi = py[i];
    const vxi = vx[i];
    const vyi = vy[i];
    for (let j = i + 1; j < count; j += 1) {
      const dx = px[j] - pxi;
      const dy = py[j] - pyi;
      const d2 = dx * dx + dy * dy;
      if (d2 > 14400 || d2 === 0) continue;
      const d = Math.sqrt(d2) || 1;
      const push = (74.8 / d) * 0.4;
      const fx = (dx / d) * push;
      const fy = (dy / d) * push;
      vx[i] -= fx;
      vy[i] -= fy;
      vx[j] += fx;
      vy[j] += fy;
    }
    void vxi;
    void vyi;
  }
  // 3) 积分 + 能量统计
  for (let i = 0; i < count; i += 1) {
    px[i] = Math.max(30, Math.min(worldW - 30, px[i] + vx[i]));
    py[i] = Math.max(26, Math.min(worldH - 30, py[i] + vy[i]));
    energy += vx[i] * vx[i] + vy[i] * vy[i];
  }
  ticks += 1;
  // 4) 位置回传（transferable，零拷贝）
  const pos = new Float32Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    pos[i * 2] = px[i];
    pos[i * 2 + 1] = py[i];
  }
  (self as unknown as Worker).postMessage(
    { type: 'positions', data: pos.buffer, ticks },
    [pos.buffer],
  );
  // 5) 收敛自停
  if (energy < 0.6) settledStreak += 1;
  else settledStreak = 0;
  if (settledStreak > 40 || ticks > 1500) {
    if (timer) clearInterval(timer);
    timer = null;
    (self as unknown as Worker).postMessage({ type: 'settled', ticks });
  }
}

self.onmessage = (e: MessageEvent) => {
  const msg = e.data as {
    type: string;
    count?: number;
    px?: ArrayBuffer;
    py?: ArrayBuffer;
    facets?: number[][];
    anchors?: ArrayBuffer;
    worldW?: number;
    worldH?: number;
  };
  if (msg.type === 'init') {
    count = msg.count ?? 0;
    px = new Float32Array(msg.px!);
    py = new Float32Array(msg.py!);
    vx = new Float32Array(count);
    vy = new Float32Array(count);
    facets = msg.facets ?? [];
    anchors = new Float32Array(msg.anchors!);
    worldW = msg.worldW ?? 1560;
    worldH = msg.worldH ?? 1100;
    settledStreak = 0;
    ticks = 0;
    if (timer) clearInterval(timer);
    timer = setInterval(tick, 16);
  }
  if (msg.type === 'stop' && timer) {
    clearInterval(timer);
    timer = null;
  }
};
