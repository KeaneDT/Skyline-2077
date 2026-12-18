import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import {
  WEATHER_BOUNDS,
  WEATHER_GRID_H,
  WEATHER_GRID_W,
  type WeatherFrame,
} from '../services/weatherService';

// Singapore reference origin in Mercator [0..1] space and conformal scale to meters
const REF_LON = 103.82;
const REF_LAT = 1.35;
const REF_MERC_X = (REF_LON + 180) / 360;
const REF_MERC_Y = (() => {
  const rad = (REF_LAT * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
})();
const METERS_PER_MERC = 40075016.686 * Math.cos((REF_LAT * Math.PI) / 180);

function lonLatToLocalMeters(lon: number, lat: number): [number, number] {
  const rad = (lat * Math.PI) / 180;
  const mx = (lon + 180) / 360;
  const my = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
  return [(mx - REF_MERC_X) * METERS_PER_MERC, (REF_MERC_Y - my) * METERS_PER_MERC];
}

const [DOMAIN_MIN_X, DOMAIN_MIN_Y] = lonLatToLocalMeters(WEATHER_BOUNDS.minLon, WEATHER_BOUNDS.minLat);
const [DOMAIN_MAX_X, DOMAIN_MAX_Y] = lonLatToLocalMeters(WEATHER_BOUNDS.maxLon, WEATHER_BOUNDS.maxLat);

// Bake a tileable seamless 128x128 2D Cumulus Worley-FBM noise atlas once at init
// Fast hardware bilinear lookups replace thousands of per-pixel ALU/3D-texture stalls
const NOISE2D_SIZE = 128;

function hashPeriodic2D(ix: number, iy: number, period: number, salt: number): [number, number] {
  const wx = ((ix % period) + period) % period;
  const wy = ((iy % period) + period) % period;
  const h = (wx * 374761393 + wy * 668265263 + salt * 1597334677) >>> 0;
  const rx = ((h * 1664525 + 1013904223) >>> 0) / 4294967296;
  const ry = ((h * 22695477 + 1) >>> 0) / 4294967296;
  return [rx, ry];
}

function worleyPeriodic2D(u: number, v: number, period: number, salt: number): number {
  const px = u * period;
  const py = v * period;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  let minD2 = 9.0;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const [ox, oy] = hashPeriodic2D(ix + dx, iy + dy, period, salt);
      const rx = ix + dx + ox - px;
      const ry = iy + dy + oy - py;
      const d2 = rx * rx + ry * ry;
      if (d2 < minD2) minD2 = d2;
    }
  }
  return Math.max(0, Math.min(1, 1.0 - Math.sqrt(minD2) * 1.12));
}

function generateCumulusNoise2D(): Uint8Array {
  const N = NOISE2D_SIZE;
  const data = new Uint8Array(N * N * 4);
  let cursor = 0;

  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const macroPuff = worleyPeriodic2D(u, v, 5, 11);
      const midBillow = worleyPeriodic2D(u, v, 10, 29);
      const fineCurl = worleyPeriodic2D(u, v, 20, 53);
      const composite = macroPuff * 0.56 + midBillow * 0.29 + fineCurl * 0.15;

      data[cursor++] = Math.round(macroPuff * 255);
      data[cursor++] = Math.round(midBillow * 255);
      data[cursor++] = Math.round(fineCurl * 255);
      data[cursor++] = Math.round(composite * 255);
    }
  }
  return data;
}

function invertMat4F64(m: ArrayLike<number>): Float64Array | null {
  const out = new Float64Array(16);
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-18) return null;
  const invDet = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * invDet;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * invDet;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * invDet;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * invDet;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * invDet;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * invDet;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * invDet;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * invDet;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * invDet;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * invDet;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * invDet;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * invDet;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * invDet;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * invDet;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * invDet;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * invDet;
  return out;
}

// Unprojects NDC point via Mercator-unit mainMatrix into local East/North/Up meters
function unprojectToLocalMeters(
  invMat: Float64Array,
  ndcX: number,
  ndcY: number,
  ndcZ: number,
): [number, number, number] {
  const x = invMat[0] * ndcX + invMat[4] * ndcY + invMat[8] * ndcZ + invMat[12];
  const y = invMat[1] * ndcX + invMat[5] * ndcY + invMat[9] * ndcZ + invMat[13];
  const z = invMat[2] * ndcX + invMat[6] * ndcY + invMat[10] * ndcZ + invMat[14];
  const w = invMat[3] * ndcX + invMat[7] * ndcY + invMat[11] * ndcZ + invMat[15];
  const invW = Math.abs(w) > 1e-12 ? 1.0 / w : 1.0;
  const mx = x * invW;
  const my = y * invW;
  const mz = z * invW;
  return [
    (mx - REF_MERC_X) * METERS_PER_MERC,
    (REF_MERC_Y - my) * METERS_PER_MERC,
    mz * METERS_PER_MERC,
  ];
}

const FULLSCREEN_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const RAYMARCH_FS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec3 uNearBL;
uniform vec3 uNearBR;
uniform vec3 uNearTL;
uniform vec3 uNearTR;
uniform vec3 uFarBL;
uniform vec3 uFarBR;
uniform vec3 uFarTL;
uniform vec3 uFarTR;

uniform sampler2D uFieldA;
uniform sampler2D uFieldB;
uniform sampler2D uNoise2D;
uniform float uFrameMix;
uniform vec4 uDomain; // (minX, minY, invW, invH)
uniform float uTimeSec;
uniform vec2 uWindVel;
uniform float uZoomFade;

// High altitude slab well above Singapore's skyline (aligned with cyberRain CLOUD_BASE_Z = 680m)
const float Z_BASE = 680.0;
const float Z_TOP = 1280.0;
const vec3 LIGHT_DIR = normalize(vec3(-0.55, 0.42, 0.72));

vec2 evalCloud(vec3 pM) {
  vec2 uv = vec2(
    (pM.x - uDomain.x) * uDomain.z,
    (pM.y - uDomain.y) * uDomain.w
  );
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return vec2(0.0);
  }

  vec3 wf = mix(texture(uFieldA, uv).rgb, texture(uFieldB, uv).rgb, uFrameMix);
  float cov = wf.r;
  float inten = wf.g;
  // Rain-only gate: leave clear/dry skies completely unobstructed and visible!
  if (inten < 0.04 || cov < 0.06) return vec2(0.0);

  // Domain-warped non-periodic 3D cumulus flow (irrational scale + cross-rotation eliminates grid repetition)
  vec2 adv = uWindVel * (uTimeSec * 14.0);
  float hNormGlobal = clamp((pM.z - Z_BASE) / (Z_TOP - Z_BASE), 0.0, 1.0);
  vec2 pAdv = pM.xy + adv;
  vec2 nUvMacro = vec2(pAdv.x * 0.92 - pAdv.y * 0.39, pAdv.x * 0.39 + pAdv.y * 0.92) * 0.000046 + vec2(hNormGlobal * 0.14, -hNormGlobal * 0.11);
  vec4 nLow = texture(uNoise2D, nUvMacro);

  // Domain-warp mid & fine cumulus layers using macro noise + 37deg rotation so puffs never line up in grids
  vec2 warp = (nLow.rg - 0.5) * 2600.0;
  vec2 pRot = vec2((pM.x + warp.x) * 0.79 - (pM.y + warp.y) * 0.61, (pM.x + warp.x) * 0.61 + (pM.y + warp.y) * 0.79);
  vec2 nUvDetail = (pRot - adv * 0.65) * 0.000105 + vec2(-hNormGlobal * 0.28, hNormGlobal * 0.23);
  vec4 nHi  = texture(uNoise2D, nUvDetail);

  // Domain-warped outer regional fade so rain bands dissolve organically outside regional bounds
  float edgeNoise = (nLow.a - 0.5) * 0.12;
  float edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)) + edgeNoise;
  float edgeMask = smoothstep(0.0, 0.12, edge);
  if (edgeMask < 0.01) return vec2(0.0);

  // Sculpt billowing 3D cumulus storm domes strictly inside active rain cells
  float macroPuff = nLow.a * 0.58 + nHi.r * 0.42;
  float dome = pow(clamp(macroPuff, 0.0, 1.0), 1.15);
  float rainStrength = smoothstep(0.04, 0.36, inten);
  float localTop = Z_BASE + 150.0 + 430.0 * clamp(cov * 0.30 + inten * 0.70, 0.0, 1.0) * (0.48 + 0.85 * macroPuff);
  if (pM.z < Z_BASE || pM.z > localTop) return vec2(0.0);

  float h = clamp((pM.z - Z_BASE) / max(90.0, localTop - Z_BASE), 0.0, 1.0);
  float verticalProfile = smoothstep(0.0, 0.18, h) * smoothstep(1.0, 0.24, h);

  float erode = mix(0.22, 0.08, rainStrength);
  float covEroded = max(0.0, cov * edgeMask - (1.0 - macroPuff) * erode);
  float baseField = verticalProfile * covEroded * (0.68 + 0.82 * dome);
  float density = smoothstep(0.14, 0.50, baseField + (nHi.b - 0.5) * 0.16);

  return vec2(density * mix(0.70, 1.28, rainStrength), inten);
}

// Official MSS weather.gov.sg rain intensity scale:
// Light (Cyan -> Teal) -> Moderate (Dark Green -> Lime -> Yellow -> Amber) -> Heavy (Orange -> Red -> Magenta)
void stormPalette(float inten, out vec3 topCol, out vec3 baseCol) {
  vec3 cyanTop = vec3(0.32, 0.86, 0.90);
  vec3 cyanBase = vec3(0.08, 0.34, 0.40);

  vec3 tealTop = vec3(0.16, 0.64, 0.64);
  vec3 tealBase = vec3(0.05, 0.24, 0.26);

  vec3 dGreenTop = vec3(0.15, 0.60, 0.32);
  vec3 dGreenBase = vec3(0.05, 0.24, 0.13);

  vec3 bGreenTop = vec3(0.36, 0.86, 0.32);
  vec3 bGreenBase = vec3(0.10, 0.36, 0.12);

  vec3 yellowTop = vec3(0.92, 0.88, 0.26);
  vec3 yellowBase = vec3(0.38, 0.34, 0.08);

  vec3 orangeTop = vec3(0.94, 0.46, 0.14);
  vec3 orangeBase = vec3(0.42, 0.16, 0.05);

  vec3 redTop = vec3(0.84, 0.15, 0.16);
  vec3 redBase = vec3(0.36, 0.06, 0.07);

  vec3 magTop = vec3(0.84, 0.16, 0.72);
  vec3 magBase = vec3(0.36, 0.07, 0.32);

  if (inten < 0.22) {
    float k = clamp(inten / 0.22, 0.0, 1.0);
    topCol = mix(cyanTop, tealTop, k);
    baseCol = mix(cyanBase, tealBase, k);
  } else if (inten < 0.36) {
    float k = (inten - 0.22) / 0.14;
    topCol = mix(tealTop, dGreenTop, k);
    baseCol = mix(tealBase, dGreenBase, k);
  } else if (inten < 0.52) {
    float k = (inten - 0.36) / 0.16;
    topCol = mix(dGreenTop, bGreenTop, k);
    baseCol = mix(dGreenBase, bGreenBase, k);
  } else if (inten < 0.66) {
    float k = (inten - 0.52) / 0.14;
    topCol = mix(bGreenTop, yellowTop, k);
    baseCol = mix(bGreenBase, yellowBase, k);
  } else if (inten < 0.78) {
    float k = (inten - 0.66) / 0.12;
    topCol = mix(yellowTop, orangeTop, k);
    baseCol = mix(yellowBase, orangeBase, k);
  } else if (inten < 0.90) {
    float k = (inten - 0.78) / 0.12;
    topCol = mix(orangeTop, redTop, k);
    baseCol = mix(orangeBase, redBase, k);
  } else {
    float k = clamp((inten - 0.90) / 0.10, 0.0, 1.0);
    topCol = mix(redTop, magTop, k);
    baseCol = mix(redBase, magBase, k);
  }
}

void main() {
  if (uZoomFade <= 0.02) {
    fragColor = vec4(0.0);
    return;
  }

  vec3 pNear = mix(mix(uNearBL, uNearBR, vUv.x), mix(uNearTL, uNearTR, vUv.x), vUv.y);
  vec3 pFar = mix(mix(uFarBL, uFarBR, vUv.x), mix(uFarTL, uFarTR, vUv.x), vUv.y);
  vec3 rd = normalize(pFar - pNear);
  vec3 ro = pNear;

  if (abs(rd.z) < 1e-4) {
    fragColor = vec4(0.0);
    return;
  }

  float tA = (Z_BASE - ro.z) / rd.z;
  float tB = (Z_TOP - ro.z) / rd.z;
  float tEnter = max(0.0, min(tA, tB));
  float tFar = min(220000.0, max(tA, tB));
  float tExit = min(tFar, tEnter + 3200.0);
  if (tExit <= tEnter) {
    fragColor = vec4(0.0);
    return;
  }

  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  const int STEPS = 18;
  float dt = (tExit - tEnter) / float(STEPS);
  float t = tEnter + jitter * dt;

  float trans = 1.0;
  vec3 accum = vec3(0.0);

  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    vec2 di = evalCloud(p);
    float dens = di.x;

    if (dens > 0.01) {
      float inten = di.y;
      float sunOcc = evalCloud(p + LIGHT_DIR * 145.0).x;
      float shadow = exp(-sunOcc * 1.45);
      float hNorm = clamp((p.z - Z_BASE) / (Z_TOP - Z_BASE), 0.0, 1.0);
      float powder = 1.0 - exp(-dens * 2.3);

      vec3 topCol;
      vec3 baseCol;
      stormPalette(inten, topCol, baseCol);

      float lightTerm = clamp(0.28 + 0.72 * shadow * (0.45 + 0.55 * hNorm) * (0.65 + 0.35 * powder), 0.0, 1.15);
      vec3 sampleCol = mix(baseCol, topCol, lightTerm);
      sampleCol += vec3(0.04, 0.05, 0.08) * (1.0 - hNorm) * 0.35;

      // Slow, gentle localized internal lightning shimmer strictly inside severe storm cores
      float boltZone = smoothstep(0.78, 0.96, inten);
      if (boltZone > 0.01) {
        float pulse = pow(
          max(0.0, sin(uTimeSec * 0.52 + p.x * 0.00016) * sin(uTimeSec * 0.21 + p.y * 0.00014)),
          24.0
        );
        sampleCol += vec3(0.68, 0.88, 1.0) * boltZone * pulse * 0.36;
      }

      float stepAlpha = 1.0 - exp(-dens * dt * 0.0052);
      accum += trans * sampleCol * stepAlpha;
      trans *= (1.0 - stepAlpha);
      if (trans < 0.04) break;
    }
    t += dt;
  }

  // Smooth fade when zooming in AND clear completely whenever camera descends near/below Z_BASE
  float camClear = smoothstep(Z_BASE + 40.0, Z_BASE + 420.0, ro.z);
  float finalFade = uZoomFade * camClear;
  if (finalFade <= 0.01) {
    fragColor = vec4(0.0);
    return;
  }

  float alpha = clamp((1.0 - trans) * finalFade, 0.0, 0.92);
  fragColor = vec4(accum * finalFade, alpha);
}
`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uCloudTex;
void main() {
  fragColor = texture(uCloudTex, vUv);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('Failed to create shader');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || 'unknown shader error';
    gl.deleteShader(sh);
    throw new Error(`VolumetricClouds shader error: ${info}`);
  }
  return sh;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to create program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`VolumetricClouds link error: ${info}`);
  }
  return prog;
}

interface RayUniforms {
  uNearBL: WebGLUniformLocation | null;
  uNearBR: WebGLUniformLocation | null;
  uNearTL: WebGLUniformLocation | null;
  uNearTR: WebGLUniformLocation | null;
  uFarBL: WebGLUniformLocation | null;
  uFarBR: WebGLUniformLocation | null;
  uFarTL: WebGLUniformLocation | null;
  uFarTR: WebGLUniformLocation | null;
  uFieldA: WebGLUniformLocation | null;
  uFieldB: WebGLUniformLocation | null;
  uNoise2D: WebGLUniformLocation | null;
  uFrameMix: WebGLUniformLocation | null;
  uDomain: WebGLUniformLocation | null;
  uTimeSec: WebGLUniformLocation | null;
  uWindVel: WebGLUniformLocation | null;
  uZoomFade: WebGLUniformLocation | null;
}

export class VolumetricCloudsLayer implements CustomLayerInterface {
  readonly id = 'sg-volumetric-clouds';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private rayProg: WebGLProgram | null = null;
  private compProg: WebGLProgram | null = null;
  private rayU: RayUniforms | null = null;
  private compTexU: WebGLUniformLocation | null = null;

  private vao: WebGLVertexArrayObject | null = null;
  private texA: WebGLTexture | null = null;
  private texB: WebGLTexture | null = null;
  private noiseTex2D: WebGLTexture | null = null;
  private fbo: WebGLFramebuffer | null = null;
  private fboTex: WebGLTexture | null = null;
  private fboW = 0;
  private fboH = 0;

  private frameA: WeatherFrame | null = null;
  private frameB: WeatherFrame | null = null;
  private frameMix = 0;
  private uploadedA: WeatherFrame | null = null;
  private uploadedB: WeatherFrame | null = null;

  private visible = true;
  private timeSec = 0;
  private zoom = 14.3;
  private windU = 2.0;
  private windV = 1.5;

  private lastSignature = '';
  private lastRaymarchMs = 0;
  private fboScale = 0.4;
  private fboMaxW = 560;
  private fboMaxH = 340;
  private minIntervalMs = 180;

  setQuality(opts: {
    fboScale: number;
    maxW: number;
    maxH: number;
    minIntervalMs: number;
  }) {
    this.fboScale = opts.fboScale;
    this.fboMaxW = opts.maxW;
    this.fboMaxH = opts.maxH;
    this.minIntervalMs = opts.minIntervalMs;
  }

  setFrames(frameA: WeatherFrame | null, frameB: WeatherFrame | null, mix: number) {
    this.frameA = frameA;
    this.frameB = frameB ?? frameA;
    this.frameMix = Math.max(0, Math.min(1, mix));
  }

  setState(opts: {
    visible: boolean;
    timeSec: number;
    zoom: number;
    windU: number;
    windV: number;
    elevationScale: number;
  }) {
    this.visible = opts.visible;
    this.timeSec = opts.timeSec;
    this.zoom = opts.zoom;
    this.windU = opts.windU;
    this.windV = opts.windV;
  }

  onAdd(map: MapLibreMap, rawGl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    const gl = rawGl as WebGL2RenderingContext;
    if (typeof gl.createVertexArray !== 'function') return;
    this.gl = gl;

    this.rayProg = linkProgram(gl, FULLSCREEN_VS, RAYMARCH_FS);
    this.compProg = linkProgram(gl, FULLSCREEN_VS, COMPOSITE_FS);
    this.vao = gl.createVertexArray();

    this.rayU = {
      uNearBL: gl.getUniformLocation(this.rayProg, 'uNearBL'),
      uNearBR: gl.getUniformLocation(this.rayProg, 'uNearBR'),
      uNearTL: gl.getUniformLocation(this.rayProg, 'uNearTL'),
      uNearTR: gl.getUniformLocation(this.rayProg, 'uNearTR'),
      uFarBL: gl.getUniformLocation(this.rayProg, 'uFarBL'),
      uFarBR: gl.getUniformLocation(this.rayProg, 'uFarBR'),
      uFarTL: gl.getUniformLocation(this.rayProg, 'uFarTL'),
      uFarTR: gl.getUniformLocation(this.rayProg, 'uFarTR'),
      uFieldA: gl.getUniformLocation(this.rayProg, 'uFieldA'),
      uFieldB: gl.getUniformLocation(this.rayProg, 'uFieldB'),
      uNoise2D: gl.getUniformLocation(this.rayProg, 'uNoise2D'),
      uFrameMix: gl.getUniformLocation(this.rayProg, 'uFrameMix'),
      uDomain: gl.getUniformLocation(this.rayProg, 'uDomain'),
      uTimeSec: gl.getUniformLocation(this.rayProg, 'uTimeSec'),
      uWindVel: gl.getUniformLocation(this.rayProg, 'uWindVel'),
      uZoomFade: gl.getUniformLocation(this.rayProg, 'uZoomFade'),
    };
    this.compTexU = gl.getUniformLocation(this.compProg, 'uCloudTex');

    const makeFieldTex = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        WEATHER_GRID_W,
        WEATHER_GRID_H,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array(WEATHER_GRID_W * WEATHER_GRID_H * 4),
      );
      return tex;
    };

    this.texA = makeFieldTex();
    this.texB = makeFieldTex();

    const noiseData = generateCumulusNoise2D();
    this.noiseTex2D = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.noiseTex2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      NOISE2D_SIZE,
      NOISE2D_SIZE,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      noiseData,
    );
  }

  onRemove() {
    const gl = this.gl;
    if (!gl) return;
    if (this.rayProg) gl.deleteProgram(this.rayProg);
    if (this.compProg) gl.deleteProgram(this.compProg);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.texA) gl.deleteTexture(this.texA);
    if (this.texB) gl.deleteTexture(this.texB);
    if (this.noiseTex2D) gl.deleteTexture(this.noiseTex2D);
    if (this.fboTex) gl.deleteTexture(this.fboTex);
    if (this.fbo) gl.deleteFramebuffer(this.fbo);
    this.rayProg = null;
    this.compProg = null;
    this.vao = null;
    this.gl = null;
    this.map = null;
  }

  private ensureFbo(gl: WebGL2RenderingContext, fullW: number, fullH: number): boolean {
    const targetW = Math.min(
      this.fboMaxW,
      Math.max(140, Math.round(fullW * this.fboScale)),
    );
    const targetH = Math.min(
      this.fboMaxH,
      Math.max(100, Math.round(fullH * this.fboScale)),
    );
    if (this.fbo && this.fboW === targetW && this.fboH === targetH) return false;

    if (this.fboTex) gl.deleteTexture(this.fboTex);
    if (this.fbo) gl.deleteFramebuffer(this.fbo);

    this.fboW = targetW;
    this.fboH = targetH;
    this.fboTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      targetW,
      targetH,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );

    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.fboTex,
      0,
    );
    return true;
  }

  private syncFieldTextures(gl: WebGL2RenderingContext): boolean {
    let changed = false;
    if (this.frameA && this.frameA !== this.uploadedA && this.texA) {
      gl.bindTexture(gl.TEXTURE_2D, this.texA);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        WEATHER_GRID_W,
        WEATHER_GRID_H,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        this.frameA.field,
      );
      this.uploadedA = this.frameA;
      changed = true;
    }
    const fb = this.frameB ?? this.frameA;
    if (fb && fb !== this.uploadedB && this.texB) {
      gl.bindTexture(gl.TEXTURE_2D, this.texB);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        WEATHER_GRID_W,
        WEATHER_GRID_H,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        fb.field,
      );
      this.uploadedB = fb;
      changed = true;
    }
    return changed;
  }

  private computeZoomFade(): number {
    const z = this.map ? this.map.getZoom() : this.zoom;
    if (z <= 12.6) return 1.0;
    if (z >= 14.5) return 0.0;
    const t = (z - 12.6) / (14.5 - 12.6);
    const s = t * t * (3 - 2 * t);
    return 1.0 - s;
  }

  prerender(rawGl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput) {
    const zFade = this.computeZoomFade();
    if (!this.visible || !this.frameA || zFade <= 0.02) return;
    const gl = rawGl as WebGL2RenderingContext;
    if (!this.rayProg || !this.vao || !this.rayU || !this.noiseTex2D) return;

    // MUST prefer defaultProjectionData.mainMatrix (Mercator 0..1 space), NOT modelViewProjectionMatrix (pixel space)
    const matrix = options.defaultProjectionData?.mainMatrix ?? options.modelViewProjectionMatrix;
    if (!matrix) return;

    const fullW = gl.drawingBufferWidth || gl.canvas.width || 1280;
    const fullH = gl.drawingBufferHeight || gl.canvas.height || 720;
    const resized = this.ensureFbo(gl, fullW, fullH);
    const texChanged = this.syncFieldTextures(gl);

    const sig = `${matrix[0].toFixed(4)}|${matrix[5].toFixed(4)}|${matrix[6].toFixed(4)}|${matrix[10].toFixed(4)}|${matrix[12].toFixed(4)}|${matrix[13].toFixed(4)}|${this.frameMix.toFixed(3)}|${zFade.toFixed(2)}`;
    const now = performance.now();
    // Skip re-raymarching when stationary unless gentle wind step or view/frame changed
    if (
      !resized &&
      !texChanged &&
      sig === this.lastSignature &&
      now - this.lastRaymarchMs < this.minIntervalMs
    ) {
      return;
    }

    const inv = invertMat4F64(matrix);
    if (!inv) return;

    this.lastSignature = sig;
    this.lastRaymarchMs = now;

    const nearBL = unprojectToLocalMeters(inv, -1, -1, -1);
    const nearBR = unprojectToLocalMeters(inv, 1, -1, -1);
    const nearTL = unprojectToLocalMeters(inv, -1, 1, -1);
    const nearTR = unprojectToLocalMeters(inv, 1, 1, -1);
    const farBL = unprojectToLocalMeters(inv, -1, -1, 1);
    const farBR = unprojectToLocalMeters(inv, 1, -1, 1);
    const farTL = unprojectToLocalMeters(inv, -1, 1, 1);
    const farTR = unprojectToLocalMeters(inv, 1, 1, 1);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.fboW, this.fboH);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(false);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.rayProg);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texA);
    gl.uniform1i(this.rayU.uFieldA, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texB);
    gl.uniform1i(this.rayU.uFieldB, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.noiseTex2D);
    gl.uniform1i(this.rayU.uNoise2D, 2);

    gl.uniform3fv(this.rayU.uNearBL, nearBL);
    gl.uniform3fv(this.rayU.uNearBR, nearBR);
    gl.uniform3fv(this.rayU.uNearTL, nearTL);
    gl.uniform3fv(this.rayU.uNearTR, nearTR);
    gl.uniform3fv(this.rayU.uFarBL, farBL);
    gl.uniform3fv(this.rayU.uFarBR, farBR);
    gl.uniform3fv(this.rayU.uFarTL, farTL);
    gl.uniform3fv(this.rayU.uFarTR, farTR);

    gl.uniform1f(this.rayU.uFrameMix, this.frameMix);
    gl.uniform4f(
      this.rayU.uDomain,
      DOMAIN_MIN_X,
      DOMAIN_MIN_Y,
      1.0 / Math.max(1, DOMAIN_MAX_X - DOMAIN_MIN_X),
      1.0 / Math.max(1, DOMAIN_MAX_Y - DOMAIN_MIN_Y),
    );
    gl.uniform1f(this.rayU.uTimeSec, this.timeSec);
    gl.uniform2f(this.rayU.uWindVel, this.windU, this.windV);
    gl.uniform1f(this.rayU.uZoomFade, zFade);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // MapLibre restores GL state automatically via setBaseState() after prerender()
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, fullW, fullH);
  }

  render(rawGl: WebGLRenderingContext | WebGL2RenderingContext) {
    const zFade = this.computeZoomFade();
    if (!this.visible || !this.frameA || zFade <= 0.02) return;
    const gl = rawGl as WebGL2RenderingContext;
    if (!this.compProg || !this.vao || !this.fboTex) return;

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.compProg);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.uniform1i(this.compTexU, 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}
