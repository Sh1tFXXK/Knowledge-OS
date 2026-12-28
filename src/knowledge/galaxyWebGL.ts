/**
 * Galaxy WebGL2 renderer: GPU particle / shell / bloom pipeline.
 *
 * The Galaxy view keeps camera, hit-testing and DOM label layout in React; this
 * module only receives projected screen-space geometry and draws the visual
 * scene (space nebula, cross-domain energy beams, domain shells, concept
 * stars and bridge crystals) with additive HDR blending + bloom.
 */

export interface GalaxyWebGLRenderer {
  resize(width: number, height: number, dpr: number): void;
  render(frame: GalaxyGLFrame): void;
  dispose(): void;
}

export interface GalaxyGLFrame {
  width: number;
  height: number;
  dpr: number;
  time: number;
  shiftX: number;
  shiftY: number;
  /** Stride 12: x, y, radius, phase, r, g, b, alpha, fx, kind, focus, unused */
  domains: Float32Array;
  domainCount: number;
  /** Stride 12: x, y, radius, phase, r, g, b, alpha, fx, kind, focus, unused */
  concepts: Float32Array;
  conceptCount: number;
  /** Stride 12 per vertex: x, y, u, v, rA, gA, bA, rB, gB, bB, alpha, phase */
  pairVerts: Float32Array;
  pairVertCount: number;
  /** Stride 6: x, y, r, g, b, alpha — structure lines drawn beneath concept stars. */
  edgeVerts: Float32Array;
  edgeVertCount: number;
}

const COLOR_CACHE = new Map<string, [number, number, number]>();

export function galaxyColorRgb(color: string): [number, number, number] {
  const cached = COLOR_CACHE.get(color);
  if (cached) return cached;
  let rgb: [number, number, number] = [0.85, 0.9, 1];
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    rgb = [
      parseInt(trimmed.slice(1, 3), 16) / 255,
      parseInt(trimmed.slice(3, 5), 16) / 255,
      parseInt(trimmed.slice(5, 7), 16) / 255,
    ];
  } else if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    rgb = [
      parseInt(trimmed[1] + trimmed[1], 16) / 255,
      parseInt(trimmed[2] + trimmed[2], 16) / 255,
      parseInt(trimmed[3] + trimmed[3], 16) / 255,
    ];
  }
  COLOR_CACHE.set(color, rgb);
  return rgb;
}

const FULLSCREEN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const BACKGROUND_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_shift;

float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = h21(i);
  float b = h21(i + vec2(1.0, 0.0));
  float c = h21(i + vec2(0.0, 1.0));
  float d = h21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 2; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(19.1, 7.3);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = v_uv;
  vec2 p = (uv - 0.5) * vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 q = p * 2.1 + u_shift * vec2(1.4, 1.0);
  float n1 = fbm(q * 1.25 + vec2(u_time * 0.012, -u_time * 0.008));
  float n2 = fbm(q * 2.0 + vec2(4.7, -2.1) + n1 * 0.85 + u_time * 0.006);

  vec3 col = vec3(0.004, 0.008, 0.024);
  col += vec3(0.018, 0.065, 0.155) * smoothstep(0.30, 0.92, n1);
  col += vec3(0.36, 0.12, 0.025) * smoothstep(0.52, 0.96, n2) * 0.42;
  col += vec3(0.04, 0.16, 0.28) * pow(max(n2, 0.0), 2.2) * 0.55;

  // 深空星尘：两套密度/亮度不同的星点
  vec2 sp = uv * vec2(u_res.x / max(1.0, u_res.y), 1.0) * 150.0 + u_shift * 28.0;
  vec2 cell = floor(sp);
  vec2 f = fract(sp) - 0.5;
  float h = h21(cell);
  float star = (1.0 - smoothstep(0.0, 0.060, length(f))) * step(0.986, h);
  float tw = 0.55 + 0.45 * sin(u_time * 2.2 + h * 60.0);
  col += vec3(0.58, 0.80, 1.0) * star * tw * 1.15;

  float hb = h21(cell + 7.31);
  float big = (1.0 - smoothstep(0.0, 0.030, length(f))) * step(0.9974, hb);
  col += vec3(0.9, 0.96, 1.0) * big * (0.7 + 0.5 * sin(u_time * 3.0 + hb * 40.0)) * 2.3;

  // 极暗边角压暗，中心留给星系
  col *= 0.86 + 0.14 * (1.0 - smoothstep(0.25, 1.2, length(p)));
  o = vec4(col, 1.0);
}`;

const COPY_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_tex;
void main() {
  o = vec4(texture(u_tex, v_uv).rgb, 1.0);
}`;

const INSTANCED_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_rect;   // x, y, radius, phase
layout(location = 2) in vec4 a_color;  // rgb, alpha
layout(location = 3) in vec4 a_params; // fx, kind, focus, unused
uniform vec2 u_res;
out vec2 v_local;
out vec4 v_color;
out vec4 v_params;
out float v_phase;
void main() {
  vec2 pos = a_rect.xy + a_corner * a_rect.z;
  vec2 clip = vec2(
    pos.x / max(1.0, u_res.x) * 2.0 - 1.0,
    1.0 - pos.y / max(1.0, u_res.y) * 2.0
  );
  gl_Position = vec4(clip, 0.0, 1.0);
  v_local = a_corner;
  v_color = a_color;
  v_params = a_params;
  v_phase = a_rect.w;
}`;

const DOMAIN_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in vec4 v_color;
in vec4 v_params;
in float v_phase;
out vec4 o;
uniform float u_time;
void main() {
  float r = length(v_local);
  if (r > 1.0) discard;
  float ang = atan(v_local.y, v_local.x);
  float fx = v_params.x;
  float hub = v_params.y;
  float focus = v_params.z;
  float t = u_time;
  float ph = v_phase;

  float outer = exp(-r * 3.2) * 0.34;
  float inner = exp(-r * r * 9.0) * 0.48;
  float rimD = (r - 0.68) / 0.026;
  float rim = exp(-rimD * rimD) * 0.95;
  float rim2D = (r - 0.78) / 0.016;
  float rim2 = exp(-rim2D * rim2D) * 0.38;

  float arms = pow(0.5 + 0.5 * sin(ang * 3.0 + r * 7.0 - t * (0.35 + fx * 0.5) + ph), 3.0);
  arms *= smoothstep(0.06, 0.18, r) * (1.0 - smoothstep(0.58, 0.69, r));
  float rays = pow(0.5 + 0.5 * sin(ang * 12.0 + ph * 3.0 + t * 0.22), 10.0) * exp(-r * 2.4);
  float core = exp(-r * r * 120.0) * (1.35 + fx * 1.9 + hub * 1.1);
  float flare =
    exp(-abs(v_local.y) * 90.0) * exp(-abs(v_local.x) * 4.0) +
    exp(-abs(v_local.x) * 90.0) * exp(-abs(v_local.y) * 5.0);

  vec3 color = v_color.rgb;
  vec3 col = color * (outer * 0.55 + inner * 0.75 + arms * 0.58 + rays * 0.85 + rim * 0.85 + rim2 * 0.36);
  col += vec3(1.0, 0.95, 0.85) * core * (0.55 + 0.35 * sin(t * 2.5 + ph));
  col += color * flare * (0.25 + 0.45 * fx) * (0.7 + 0.3 * sin(t * 1.7 + ph));

  col *= (0.78 + 0.72 * fx) * (1.0 + 0.85 * focus) * (0.82 + 0.38 * hub);
  col *= v_color.a;
  o = vec4(col, 1.0);
}`;

const CONCEPT_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in vec4 v_color;
in vec4 v_params;
in float v_phase;
out vec4 o;
uniform float u_time;
void main() {
  float r = length(v_local);
  if (r > 1.0) discard;
  float ang = atan(v_local.y, v_local.x);
  float kind = v_params.y; // 0 normal / 1 bridge / 2 core
  float fx = v_params.x;
  float focus = v_params.z;
  float t = u_time;
  float ph = v_phase;
  vec3 base = v_color.rgb;

  float glow = exp(-r * r * 4.5) * 0.58 + exp(-r * 4.2) * 0.24;
  float core = exp(-r * r * 85.0) * (1.55 + fx * 1.4 + focus * 0.9);
  float ringD = (r - 0.68) / 0.075;
  float ring = kind > 0.5 ? exp(-ringD * ringD) * 0.85 : 0.0;

  float arcs = 0.0;
  if (kind > 0.5) {
    float seg = 0.5 + 0.5 * sin(ang * 3.0 + t * 1.8 + ph * 5.0);
    float arcD = (r - 0.69) / 0.055;
    arcs = smoothstep(0.45, 0.9, seg) * exp(-arcD * arcD);
  }
  float sparkAmount = 0.22 + fx + kind * 0.55;
  float spark =
    sparkAmount *
    (exp(-abs(v_local.y) * 70.0) * exp(-abs(v_local.x) * 5.5) +
     exp(-abs(v_local.x) * 70.0) * exp(-abs(v_local.y) * 5.5));

  float diamond = 0.0;
  if (kind > 0.5) {
    float d = abs(v_local.x) + abs(v_local.y);
    diamond = (1.0 - smoothstep(0.15, 0.48, d)) * 0.62;
  }

  vec3 col = base * (glow + ring * 0.5 + arcs * 0.85);
  col += mix(base, vec3(1.0), 0.58) * core;
  col += vec3(1.0, 0.92, 0.65) * spark * 0.62;
  col += vec3(1.0, 0.85, 0.45) * diamond;
  col *= (1.0 + focus * 1.45) * v_color.a;
  o = vec4(col, 1.0);
}`;

const PAIR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in vec3 a_colA;
layout(location = 3) in vec3 a_colB;
layout(location = 4) in vec2 a_meta; // alpha, phase
uniform vec2 u_res;
out vec2 v_uv;
out vec3 v_colA;
out vec3 v_colB;
out vec2 v_meta;
void main() {
  gl_Position = vec4(
    a_pos.x / max(1.0, u_res.x) * 2.0 - 1.0,
    1.0 - a_pos.y / max(1.0, u_res.y) * 2.0,
    0.0,
    1.0
  );
  v_uv = a_uv;
  v_colA = a_colA;
  v_colB = a_colB;
  v_meta = a_meta;
}`;

const PAIR_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec3 v_colA;
in vec3 v_colB;
in vec2 v_meta;
out vec4 o;
uniform float u_time;
void main() {
  float across = v_uv.y * 2.0 - 1.0;
  float line = exp(-across * across * 24.0);
  float pulse = pow(0.5 + 0.5 * sin(v_uv.x * 24.0 - u_time * 4.2 + v_meta.y * 6.0), 8.0);
  float fade = smoothstep(0.0, 0.09, v_uv.x) * (1.0 - smoothstep(0.91, 1.0, v_uv.x));
  vec3 col = mix(v_colA, v_colB, v_uv.x) * (line * 0.5 + pulse * line * 0.9);
  col += vec3(1.0) * line * pulse * 0.22;
  col *= fade * v_meta.x;
  o = vec4(col, 1.0);
}`;

const EDGE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec4 a_color;
uniform vec2 u_res;
out vec4 v_color;
void main() {
  gl_Position = vec4(
    a_pos.x / max(1.0, u_res.x) * 2.0 - 1.0,
    1.0 - a_pos.y / max(1.0, u_res.y) * 2.0,
    0.0,
    1.0
  );
  v_color = a_color;
}`;

const EDGE_FS = `#version 300 es
precision highp float;
in vec4 v_color;
out vec4 o;
void main() {
  o = vec4(v_color.rgb * v_color.a, 1.0);
}`;

const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_tex;
void main() {
  vec3 c = texture(u_tex, v_uv).rgb;
  float b = max(c.r, max(c.g, c.b));
  float k = smoothstep(0.32, 0.92, b);
  o = vec4(c * k * 1.7, 1.0);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_tex;
uniform vec2 u_dir;
void main() {
  vec3 sum = texture(u_tex, v_uv).rgb * 0.227027;
  sum += texture(u_tex, v_uv + u_dir * 1.3846).rgb * 0.316216;
  sum += texture(u_tex, v_uv - u_dir * 1.3846).rgb * 0.316216;
  sum += texture(u_tex, v_uv + u_dir * 3.2308).rgb * 0.070270;
  sum += texture(u_tex, v_uv - u_dir * 3.2308).rgb * 0.070270;
  o = vec4(sum, 1.0);
}`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_scene;
uniform sampler2D u_bloom;
uniform vec2 u_res;
uniform float u_time;
void main() {
  vec2 uv = v_uv;
  vec2 d = uv - 0.5;
  float ca = dot(d, d) * 0.0065;
  vec3 col;
  col.r = texture(u_scene, uv + d * ca).r;
  col.g = texture(u_scene, uv).g;
  col.b = texture(u_scene, uv - d * ca).b;

  vec3 bloom = texture(u_bloom, uv).rgb;
  col += bloom * 1.15;
  col += bloom * vec3(1.0, 0.55, 0.2) * 0.18;

  col = 1.0 - exp(-col * 1.35);
  col = pow(col, vec3(0.84));

  float vig = 1.0 - smoothstep(0.28, 1.18, length(d * vec2(1.12, 1.0)) * 1.22);
  col *= 0.68 + 0.32 * vig;

  float grain = fract(sin(dot(uv * u_res + u_time * 7.0, vec2(12.9898, 78.233))) * 43758.5453);
  col += (grain - 0.5) * 0.012;
  o = vec4(col, 1.0);
}`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[galaxy-webgl] shader compile failed:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vsSource: string,
  fsSource: string,
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[galaxy-webgl] program link failed:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

interface RenderTarget {
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

export function createGalaxyWebGLRenderer(canvas: HTMLCanvasElement): GalaxyWebGLRenderer | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    });
  } catch {
    gl = null;
  }
  if (!gl) return null;
  const ctx = gl;

  const bgProgram = createProgram(ctx, FULLSCREEN_VS, BACKGROUND_FS);
  const copyProgram = createProgram(ctx, FULLSCREEN_VS, COPY_FS);
  const domainProgram = createProgram(ctx, INSTANCED_VS, DOMAIN_FS);
  const conceptProgram = createProgram(ctx, INSTANCED_VS, CONCEPT_FS);
  const pairProgram = createProgram(ctx, PAIR_VS, PAIR_FS);
  const edgeProgram = createProgram(ctx, EDGE_VS, EDGE_FS);
  const brightProgram = createProgram(ctx, FULLSCREEN_VS, BRIGHT_FS);
  const blurProgram = createProgram(ctx, FULLSCREEN_VS, BLUR_FS);
  const compositeProgram = createProgram(ctx, FULLSCREEN_VS, COMPOSITE_FS);
  if (
    !bgProgram || !copyProgram || !domainProgram || !conceptProgram ||
    !pairProgram || !edgeProgram || !brightProgram || !blurProgram || !compositeProgram
  ) {
    ctx.getError();
    return null;
  }

  const fullscreenVao = ctx.createVertexArray();
  const fullscreenBuffer = ctx.createBuffer();
  ctx.bindVertexArray(fullscreenVao);
  ctx.bindBuffer(ctx.ARRAY_BUFFER, fullscreenBuffer);
  ctx.bufferData(
    ctx.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    ctx.STATIC_DRAW,
  );
  ctx.enableVertexAttribArray(0);
  ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, 0, 0);
  ctx.bindVertexArray(null);

  const quadVao = ctx.createVertexArray();
  const quadBuffer = ctx.createBuffer();
  const instanceBuffer = ctx.createBuffer();
  ctx.bindVertexArray(quadVao);
  ctx.bindBuffer(ctx.ARRAY_BUFFER, quadBuffer);
  ctx.bufferData(
    ctx.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    ctx.STATIC_DRAW,
  );
  ctx.enableVertexAttribArray(0);
  ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, 0, 0);
  ctx.bindBuffer(ctx.ARRAY_BUFFER, instanceBuffer);
  const stride = 12 * 4;
  ctx.enableVertexAttribArray(1);
  ctx.vertexAttribPointer(1, 4, ctx.FLOAT, false, stride, 0);
  ctx.vertexAttribDivisor(1, 1);
  ctx.enableVertexAttribArray(2);
  ctx.vertexAttribPointer(2, 4, ctx.FLOAT, false, stride, 16);
  ctx.vertexAttribDivisor(2, 1);
  ctx.enableVertexAttribArray(3);
  ctx.vertexAttribPointer(3, 4, ctx.FLOAT, false, stride, 32);
  ctx.vertexAttribDivisor(3, 1);
  ctx.bindVertexArray(null);

  const pairVao = ctx.createVertexArray();
  const pairBuffer = ctx.createBuffer();
  ctx.bindVertexArray(pairVao);
  ctx.bindBuffer(ctx.ARRAY_BUFFER, pairBuffer);
  const pairStride = 12 * 4;
  ctx.enableVertexAttribArray(0);
  ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, pairStride, 0);
  ctx.enableVertexAttribArray(1);
  ctx.vertexAttribPointer(1, 2, ctx.FLOAT, false, pairStride, 8);
  ctx.enableVertexAttribArray(2);
  ctx.vertexAttribPointer(2, 3, ctx.FLOAT, false, pairStride, 16);
  ctx.enableVertexAttribArray(3);
  ctx.vertexAttribPointer(3, 3, ctx.FLOAT, false, pairStride, 28);
  ctx.enableVertexAttribArray(4);
  ctx.vertexAttribPointer(4, 2, ctx.FLOAT, false, pairStride, 40);
  ctx.bindVertexArray(null);

  const edgeVao = ctx.createVertexArray();
  const edgeBuffer = ctx.createBuffer();
  ctx.bindVertexArray(edgeVao);
  ctx.bindBuffer(ctx.ARRAY_BUFFER, edgeBuffer);
  const edgeStride = 6 * 4;
  ctx.enableVertexAttribArray(0);
  ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, edgeStride, 0);
  ctx.enableVertexAttribArray(1);
  ctx.vertexAttribPointer(1, 4, ctx.FLOAT, false, edgeStride, 16);
  ctx.bindVertexArray(null);

  const samplerLocations = (program: WebGLProgram, names: string[]) => {
    const result: Record<string, WebGLUniformLocation | null> = {};
    for (const name of names) result[name] = ctx.getUniformLocation(program, name);
    return result;
  };
  const bgU = samplerLocations(bgProgram, ['u_res', 'u_time', 'u_shift']);
  const copyU = samplerLocations(copyProgram, ['u_tex']);
  const domainU = samplerLocations(domainProgram, ['u_res', 'u_time']);
  const conceptU = samplerLocations(conceptProgram, ['u_res', 'u_time']);
  const pairU = samplerLocations(pairProgram, ['u_res', 'u_time']);
  const edgeU = samplerLocations(edgeProgram, ['u_res']);
  const brightU = samplerLocations(brightProgram, ['u_tex']);
  const blurU = samplerLocations(blurProgram, ['u_tex', 'u_dir']);
  const compositeU = samplerLocations(compositeProgram, ['u_scene', 'u_bloom', 'u_res', 'u_time']);

  let bgTarget: RenderTarget | null = null;
  let sceneTarget: RenderTarget | null = null;
  let bloomA: RenderTarget | null = null;
  let bloomB: RenderTarget | null = null;
  let canvasW = 0;
  let canvasH = 0;

  const disposeTarget = (target: RenderTarget | null) => {
    if (!target) return;
    ctx.deleteFramebuffer(target.framebuffer);
    ctx.deleteTexture(target.texture);
  };

  const createTarget = (
    width: number,
    height: number,
    useFloat: boolean,
  ): RenderTarget => {
    const texture = ctx.createTexture();
    const framebuffer = ctx.createFramebuffer();
    ctx.bindTexture(ctx.TEXTURE_2D, texture);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
    if (useFloat) {
      ctx.texImage2D(
        ctx.TEXTURE_2D, 0, ctx.RGBA16F, width, height, 0, ctx.RGBA, ctx.HALF_FLOAT, null,
      );
    } else {
      ctx.texImage2D(
        ctx.TEXTURE_2D, 0, ctx.RGBA8, width, height, 0, ctx.RGBA, ctx.UNSIGNED_BYTE, null,
      );
    }
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, framebuffer);
    ctx.framebufferTexture2D(
      ctx.FRAMEBUFFER, ctx.COLOR_ATTACHMENT0, ctx.TEXTURE_2D, texture, 0,
    );
    ctx.clearColor(0, 0, 0, 1);
    ctx.clear(ctx.COLOR_BUFFER_BIT);
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
    ctx.bindTexture(ctx.TEXTURE_2D, null);
    return { framebuffer, texture, width, height };
  };

  const ensureTargets = (pixelW: number, pixelH: number) => {
    if (pixelW === canvasW && pixelH === canvasH && sceneTarget) return;
    canvasW = pixelW;
    canvasH = pixelH;
    canvas.width = pixelW;
    canvas.height = pixelH;
    disposeTarget(bgTarget);
    disposeTarget(sceneTarget);
    disposeTarget(bloomA);
    disposeTarget(bloomB);
    const bgW = Math.max(1, Math.floor(pixelW / 2));
    const bgH = Math.max(1, Math.floor(pixelH / 2));
    const bloomW = Math.max(1, Math.floor(pixelW / 4));
    const bloomH = Math.max(1, Math.floor(pixelH / 4));
    bgTarget = createTarget(bgW, bgH, false);
    sceneTarget = createTarget(pixelW, pixelH, false);
    bloomA = createTarget(bloomW, bloomH, false);
    bloomB = createTarget(bloomW, bloomH, false);
  };

  const drawFullscreen = (program: WebGLProgram) => {
    ctx.bindVertexArray(fullscreenVao);
    ctx.drawArrays(ctx.TRIANGLES, 0, 3);
  };

  const bindTexture = (unit: number, texture: WebGLTexture) => {
    ctx.activeTexture(ctx.TEXTURE0 + unit);
    ctx.bindTexture(ctx.TEXTURE_2D, texture);
  };

  const uploadInstances = (data: Float32Array, count: number) => {
    ctx.bindBuffer(ctx.ARRAY_BUFFER, instanceBuffer);
    ctx.bufferData(ctx.ARRAY_BUFFER, data.subarray(0, count * 12), ctx.DYNAMIC_DRAW);
  };

  const render = (frame: GalaxyGLFrame) => {
    // 限制 WebGL 内部分辨率：DOM 标签保持原分辨率，GPU 场景最多约 1MP，
    // 避免 2x/4K 屏幕上 HDR FBO + Bloom 把整页拖死。
    const MAX_GL_PIXELS = 1000000;
    const area = Math.max(1, frame.width * frame.height);
    const scale = Math.min(1, frame.dpr, Math.sqrt(MAX_GL_PIXELS / area));
    const pixelW = Math.max(1, Math.round(frame.width * scale));
    const pixelH = Math.max(1, Math.round(frame.height * scale));
    ensureTargets(pixelW, pixelH);
    if (!bgTarget || !sceneTarget || !bloomA || !bloomB) return;

    ctx.disable(ctx.DEPTH_TEST);
    ctx.disable(ctx.CULL_FACE);
    ctx.disable(ctx.BLEND);

    // 1) 程序化深空背景（半分辨率烘焙）
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, bgTarget.framebuffer);
    ctx.viewport(0, 0, bgTarget.width, bgTarget.height);
    ctx.useProgram(bgProgram);
    ctx.uniform2f(bgU.u_res, bgTarget.width, bgTarget.height);
    ctx.uniform1f(bgU.u_time, frame.time);
    ctx.uniform2f(
      bgU.u_shift,
      frame.shiftX / Math.max(1, frame.width) * 1.8,
      -frame.shiftY / Math.max(1, frame.height) * 1.8,
    );
    drawFullscreen(bgProgram);

    // 2) 场景 HDR 目标：铺背景，再叠加能量束 / 领域壳 / 概念星点
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, sceneTarget.framebuffer);
    ctx.viewport(0, 0, sceneTarget.width, sceneTarget.height);
    ctx.useProgram(copyProgram);
    bindTexture(0, bgTarget.texture);
    ctx.uniform1i(copyU.u_tex, 0);
    drawFullscreen(copyProgram);

    ctx.enable(ctx.BLEND);
    ctx.blendFunc(ctx.ONE, ctx.ONE);

    // 结构连线在领域壳与概念星点之前绘制，节点始终压在连线之上。
    if (frame.edgeVertCount > 0) {
      ctx.useProgram(edgeProgram);
      ctx.uniform2f(edgeU.u_res, frame.width, frame.height);
      ctx.bindVertexArray(edgeVao);
      ctx.bindBuffer(ctx.ARRAY_BUFFER, edgeBuffer);
      ctx.bufferData(
        ctx.ARRAY_BUFFER,
        frame.edgeVerts.subarray(0, frame.edgeVertCount * 6),
        ctx.DYNAMIC_DRAW,
      );
      ctx.drawArrays(ctx.LINES, 0, frame.edgeVertCount);
    }

    if (frame.pairVertCount > 0) {
      ctx.useProgram(pairProgram);
      ctx.uniform2f(pairU.u_res, frame.width, frame.height);
      ctx.uniform1f(pairU.u_time, frame.time);
      ctx.bindVertexArray(pairVao);
      ctx.bindBuffer(ctx.ARRAY_BUFFER, pairBuffer);
      ctx.bufferData(
        ctx.ARRAY_BUFFER,
        frame.pairVerts.subarray(0, frame.pairVertCount * 12),
        ctx.DYNAMIC_DRAW,
      );
      ctx.drawArrays(ctx.TRIANGLES, 0, frame.pairVertCount);
    }

    if (frame.domainCount > 0) {
      ctx.useProgram(domainProgram);
      ctx.uniform2f(domainU.u_res, frame.width, frame.height);
      ctx.uniform1f(domainU.u_time, frame.time);
      uploadInstances(frame.domains, frame.domainCount);
      ctx.bindVertexArray(quadVao);
      ctx.drawArraysInstanced(ctx.TRIANGLE_STRIP, 0, 4, frame.domainCount);
    }

    if (frame.conceptCount > 0) {
      ctx.useProgram(conceptProgram);
      ctx.uniform2f(conceptU.u_res, frame.width, frame.height);
      ctx.uniform1f(conceptU.u_time, frame.time);
      uploadInstances(frame.concepts, frame.conceptCount);
      ctx.bindVertexArray(quadVao);
      ctx.drawArraysInstanced(ctx.TRIANGLE_STRIP, 0, 4, frame.conceptCount);
    }

    ctx.disable(ctx.BLEND);

    // 3) Bloom：亮部提取 + 两次分离高斯
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, bloomA.framebuffer);
    ctx.viewport(0, 0, bloomA.width, bloomA.height);
    ctx.useProgram(brightProgram);
    bindTexture(0, sceneTarget.texture);
    ctx.uniform1i(brightU.u_tex, 0);
    drawFullscreen(brightProgram);

    ctx.useProgram(blurProgram);
    ctx.uniform1i(blurU.u_tex, 0);
    const blurPass = (
      src: RenderTarget,
      dst: RenderTarget,
      dx: number,
      dy: number,
    ) => {
      ctx.bindFramebuffer(ctx.FRAMEBUFFER, dst.framebuffer);
      ctx.viewport(0, 0, dst.width, dst.height);
      bindTexture(0, src.texture);
      ctx.uniform2f(blurU.u_dir, dx / dst.width, dy / dst.height);
      drawFullscreen(blurProgram);
    };
    blurPass(bloomA, bloomB, 1, 0);
    blurPass(bloomB, bloomA, 0, 1);

    // 4) 合成到屏幕：色散 + 泛光 + 色调映射 + 暗角 + 颗粒
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
    ctx.viewport(0, 0, pixelW, pixelH);
    ctx.useProgram(compositeProgram);
    bindTexture(0, sceneTarget.texture);
    bindTexture(1, bloomA.texture);
    ctx.uniform1i(compositeU.u_scene, 0);
    ctx.uniform1i(compositeU.u_bloom, 1);
    ctx.uniform2f(compositeU.u_res, pixelW, pixelH);
    ctx.uniform1f(compositeU.u_time, frame.time);
    drawFullscreen(compositeProgram);

    ctx.bindVertexArray(null);
  };

  return {
    resize(width: number, height: number, dpr: number) {
      ensureTargets(
        Math.max(1, Math.round(width * dpr)),
        Math.max(1, Math.round(height * dpr)),
      );
    },
    render,
    dispose() {
      disposeTarget(bgTarget);
      disposeTarget(sceneTarget);
      disposeTarget(bloomA);
      disposeTarget(bloomB);
      bgTarget = null;
      sceneTarget = null;
      bloomA = null;
      bloomB = null;
      ctx.deleteBuffer(fullscreenBuffer);
      ctx.deleteBuffer(quadBuffer);
      ctx.deleteBuffer(instanceBuffer);
      ctx.deleteBuffer(pairBuffer);
      ctx.deleteVertexArray(fullscreenVao);
      ctx.deleteVertexArray(quadVao);
      ctx.deleteVertexArray(pairVao);
      for (const program of [
        bgProgram, copyProgram, domainProgram, conceptProgram, pairProgram,
        brightProgram, blurProgram, compositeProgram,
      ]) {
        ctx.deleteProgram(program);
      }
      const lose = ctx.getExtension('WEBGL_lose_context');
      lose?.loseContext();
    },
  };
}
