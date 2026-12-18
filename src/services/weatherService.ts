export const WEATHER_BOUNDS = {
  minLon: 103.28,
  maxLon: 104.36,
  minLat: 0.99,
  maxLat: 1.71,
} as const;

export const WEATHER_GRID_W = 160;
export const WEATHER_GRID_H = 112;

// Verified weather.gov.sg 50km/v2 radar image bounds (from calculatePosition on weather-rain-area-50km)
const MSS_50KM_BOUNDS = {
  lonLeft: 103.565,
  lonRight: 104.130,
  latBottom: 1.1450,
  latTop: 1.4572,
} as const;

// Changi radar 240km image bounds (aligned via cross-correlation with 50km radar)
const MSS_240KM_BOUNDS = {
  lonLeft: 101.814,
  lonRight: 106.126,
  latBottom: -0.816,
  latTop: 3.496,
} as const;

export interface ActiveRainCell {
  lon: number;
  lat: number;
  intensity: number;
}

export interface WeatherFrame {
  timeSec: number;
  labelSgt: string;
  field: Uint8Array;
  peakRainMm: number;
  maxIntensity: number;
  rainCells: ActiveRainCell[];
}

export interface WeatherTimeline {
  frames: WeatherFrame[];
  windU: number;
  windV: number;
  windSpeedKnots: number;
  windDirDeg: number;
  airTempC: number;
  summaryForecast: string;
  radarAvailable: boolean;
  sourceLabel: string;
}

interface V1RainStationMeta {
  id: string;
  location: { latitude: number; longitude: number };
}

interface V1RainItem {
  timestamp: string;
  readings: Array<{ station_id: string; value: number }>;
}

interface V1RainfallResponse {
  metadata?: { stations?: V1RainStationMeta[] };
  items?: V1RainItem[];
}

interface V1TwoHrForecastResponse {
  items?: Array<{
    forecasts?: Array<{ area: string; forecast: string }>;
  }>;
}

interface V1ScalarResponse {
  items?: Array<{
    readings?: Array<{ value?: number }>;
  }>;
}

interface RainViewerMapsResponse {
  host?: string;
  radar?: {
    past?: Array<{ time: number; path: string }>;
  };
}

let cachedTimeline: WeatherTimeline | null = null;
let cachedAtMs = 0;
let activeFetchPromise: Promise<void> | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function formatSgtTime(timeSec: number): string {
  const sgt = new Date((timeSec + 8 * 3600) * 1000);
  const hh = String(sgt.getUTCHours()).padStart(2, '0');
  const mm = String(sgt.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} SGT`;
}

function formatMssSgtTimestamp(timeSec: number): string {
  const sgt = new Date((timeSec + 8 * 3600) * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `${sgt.getUTCFullYear()}` +
    `${p(sgt.getUTCMonth() + 1)}` +
    `${p(sgt.getUTCDate())}` +
    `${p(sgt.getUTCHours())}` +
    `${p(sgt.getUTCMinutes())}0000`
  );
}

function getTodaySgtDateStr(): string {
  const sgt = new Date(Date.now() + 8 * 3600000);
  return sgt.toISOString().slice(0, 10);
}

function resolveMssBaseUrl(): string | null {
  const proxy = (import.meta.env.VITE_LTA_PROXY_URL as string | undefined)?.trim().replace(/\/+$/, '');
  if (proxy) return `${proxy}/mss-radar`;
  if (import.meta.env.DEV) return '/mss-radar';
  return null;
}

function meanV1ReadingValue(json: V1ScalarResponse | null): number | null {
  const vals = json?.items?.[0]?.readings
    ?.map((d) => d.value)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (!vals || vals.length === 0) return null;
  let sum = 0;
  for (const v of vals) sum += v;
  return sum / vals.length;
}

// Exact decoder for weather.gov.sg 32-color dBR radar PNG palette
function decodeMssRadarRgba(r: number, g: number, b: number, a: number): number {
  if (a < 10) return 0;
  // Magenta / Violet extreme squall core
  if (r >= 160 && g < 45 && b >= 90) return 0.96;
  // Red / Deep Orange heavy squall
  if (r >= 180 && g < 110 && b < 45) {
    return 0.80 + 0.14 * clamp((110 - g) / 110, 0, 1);
  }
  // Yellow / Orange moderate-heavy
  if (r >= 220 && g >= 110 && b < 90) {
    return 0.58 + 0.20 * clamp((255 - g) / 145, 0, 1);
  }
  // Bright green light-moderate
  if (r < 140 && g >= 120 && b < 110) {
    return 0.36 + 0.20 * clamp((g - 120) / 135, 0, 1);
  }
  // Cyan / Teal light rain
  if (r < 60 && b >= 110) {
    return 0.16 + 0.18 * clamp((255 - g) / 130, 0, 1);
  }
  return 0.15;
}

// Decoder for RainViewer Universal Blue fallback PNG tiles
function decodeUniversalBlueRgba(r: number, g: number, b: number, a: number): number {
  if (a < 10) return 0;
  if (r > b + 28 && r > 145) {
    return 0.66 + 0.34 * clamp((r - g) / 145, 0, 1);
  }
  if (g > b + 18 && g > 120) {
    return 0.42 + 0.24 * clamp(r / 215, 0, 1);
  }
  return (a / 255) * (0.14 + 0.34 * clamp((255 - (r + g) * 0.32) / 200, 0, 1));
}

function loadImageToRgba(url: string, crossOrigin = false): Promise<{ w: number; h: number; data: Uint8ClampedArray } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) {
        resolve(null);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve({ w, h, data: ctx.getImageData(0, 0, w, h).data });
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function sampleMssImageBilinear(
  img: { w: number; h: number; data: Uint8ClampedArray },
  lon: number,
  lat: number,
  bounds: { lonLeft: number; lonRight: number; latBottom: number; latTop: number },
): number {
  if (
    lon < bounds.lonLeft ||
    lon > bounds.lonRight ||
    lat < bounds.latBottom ||
    lat > bounds.latTop
  ) {
    return 0;
  }
  const u = (lon - bounds.lonLeft) / (bounds.lonRight - bounds.lonLeft);
  const v = (bounds.latTop - lat) / (bounds.latTop - bounds.latBottom);
  const tx = u * (img.w - 1);
  const ty = v * (img.h - 1);
  const x0 = clamp(Math.floor(tx), 0, img.w - 1);
  const x1 = clamp(x0 + 1, 0, img.w - 1);
  const y0 = clamp(Math.floor(ty), 0, img.h - 1);
  const y1 = clamp(y0 + 1, 0, img.h - 1);
  const fx = tx - x0;
  const fy = ty - y0;

  const pxVal = (px: number, py: number) => {
    const o = (py * img.w + px) * 4;
    return decodeMssRadarRgba(img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]);
  };

  return (
    pxVal(x0, y0) * (1 - fx) * (1 - fy) +
    pxVal(x1, y0) * fx * (1 - fy) +
    pxVal(x0, y1) * (1 - fx) * fy +
    pxVal(x1, y1) * fx * fy
  );
}

async function sampleMssFrame(
  mssBaseUrl: string,
  timeSec: number,
  cache240: Map<number, Promise<{ w: number; h: number; data: Uint8ClampedArray } | null>>,
): Promise<{ cov: Float32Array; inten: Float32Array; ok: boolean }> {
  const size = WEATHER_GRID_W * WEATHER_GRID_H;
  const cov = new Float32Array(size);
  const inten = new Float32Array(size);

  const ts50 = formatMssSgtTimestamp(timeSec);
  const url50 = `${mssBaseUrl}/50km/v2/dpsri_70km_${ts50}dBR.dpsri.png`;

  // Nearest completed 15-min 240km radar frame for seamless apron beyond the 50km Singapore box
  const time15m = Math.floor(timeSec / 900) * 900;
  let p240 = cache240.get(time15m);
  if (!p240) {
    const ts240 = formatMssSgtTimestamp(time15m);
    const url240 = `${mssBaseUrl}/240km/dpsri_240km_${ts240}dBR.dpsri.png`;
    p240 = loadImageToRgba(url240, true);
    cache240.set(time15m, p240);
  }

  const [img50, img240] = await Promise.all([
    loadImageToRgba(url50, true),
    p240,
  ]);

  if (!img50 && !img240) {
    return { cov, inten, ok: false };
  }

  const lonSpan = WEATHER_BOUNDS.maxLon - WEATHER_BOUNDS.minLon;
  const latSpan = WEATHER_BOUNDS.maxLat - WEATHER_BOUNDS.minLat;

  for (let gy = 0; gy < WEATHER_GRID_H; gy++) {
    const lat = WEATHER_BOUNDS.minLat + ((gy + 0.5) / WEATHER_GRID_H) * latSpan;
    for (let gx = 0; gx < WEATHER_GRID_W; gx++) {
      const lon = WEATHER_BOUNDS.minLon + ((gx + 0.5) / WEATHER_GRID_W) * lonSpan;

      const v50 = img50 ? sampleMssImageBilinear(img50, lon, lat, MSS_50KM_BOUNDS) : 0;
      const v240 = img240 ? sampleMssImageBilinear(img240, lon, lat, MSS_240KM_BOUNDS) : 0;

      // Soft ~5km transition feather across the 50km border so rain bands never cut off abruptly
      const dLon = Math.min(lon - MSS_50KM_BOUNDS.lonLeft, MSS_50KM_BOUNDS.lonRight - lon);
      const dLat = Math.min(lat - MSS_50KM_BOUNDS.latBottom, MSS_50KM_BOUNDS.latTop - lat);
      const w50 = img50 ? smoothstep(-0.02, 0.045, Math.min(dLon, dLat)) : 0;

      const val = img240 ? v50 * w50 + v240 * (1 - w50) : v50;
      if (val >= 0.03) {
        const idx = gy * WEATHER_GRID_W + gx;
        inten[idx] = val;
        cov[idx] = clamp(0.45 + val * 0.55, 0, 1);
      }
    }
  }

  return { cov, inten, ok: true };
}

async function sampleRainViewerFrame(
  host: string,
  path: string,
): Promise<{ cov: Float32Array; inten: Float32Array; ok: boolean }> {
  const size = WEATHER_GRID_W * WEATHER_GRID_H;
  const cov = new Float32Array(size);
  const inten = new Float32Array(size);

  const [imgL, imgR] = await Promise.all([
    loadImageToRgba(`${host}${path}/256/7/100/63/2/1_1.png`, true),
    loadImageToRgba(`${host}${path}/256/7/101/63/2/1_1.png`, true),
  ]);

  if (!imgL && !imgR) return { cov, inten, ok: false };

  const lonSpan = WEATHER_BOUNDS.maxLon - WEATHER_BOUNDS.minLon;
  const latSpan = WEATHER_BOUNDS.maxLat - WEATHER_BOUNDS.minLat;

  const sampleCombinedPx = (px: number, py: number): number => {
    const cy = clamp(py, 0, 255);
    if (px < 256) {
      if (!imgL) return 0;
      const cx = clamp(px, 0, 255);
      const o = (cy * imgL.w + cx) * 4;
      return decodeUniversalBlueRgba(imgL.data[o], imgL.data[o + 1], imgL.data[o + 2], imgL.data[o + 3]);
    }
    if (!imgR) return 0;
    const cx = clamp(px - 256, 0, 255);
    const o = (cy * imgR.w + cx) * 4;
    return decodeUniversalBlueRgba(imgR.data[o], imgR.data[o + 1], imgR.data[o + 2], imgR.data[o + 3]);
  };

  for (let gy = 0; gy < WEATHER_GRID_H; gy++) {
    const lat = WEATHER_BOUNDS.minLat + ((gy + 0.5) / WEATHER_GRID_H) * latSpan;
    const latRad = (lat * Math.PI) / 180;
    const mercY = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) * 0.5 * 128;
    const ty = (mercY - 63) * 256;
    const y0 = clamp(Math.floor(ty), 0, 255);
    const y1 = clamp(y0 + 1, 0, 255);
    const fy = ty - y0;

    for (let gx = 0; gx < WEATHER_GRID_W; gx++) {
      const lon = WEATHER_BOUNDS.minLon + ((gx + 0.5) / WEATHER_GRID_W) * lonSpan;
      const mercX = ((lon + 180) / 360) * 128;
      const tx = (mercX - 100) * 256;
      const x0 = clamp(Math.floor(tx), 0, 511);
      const x1 = clamp(x0 + 1, 0, 511);
      const fx = tx - x0;

      const val =
        sampleCombinedPx(x0, y0) * (1 - fx) * (1 - fy) +
        sampleCombinedPx(x1, y0) * fx * (1 - fy) +
        sampleCombinedPx(x0, y1) * (1 - fx) * fy +
        sampleCombinedPx(x1, y1) * fx * fy;

      if (val >= 0.03) {
        const idx = gy * WEATHER_GRID_W + gx;
        inten[idx] = val;
        cov[idx] = clamp(0.45 + val * 0.55, 0, 1);
      }
    }
  }

  return { cov, inten, ok: true };
}

function splatGaussian(
  cov: Float32Array,
  inten: Float32Array,
  lon: number,
  lat: number,
  sigmaM: number,
  covStrength: number,
  rainStrength: number,
) {
  const lonSpan = WEATHER_BOUNDS.maxLon - WEATHER_BOUNDS.minLon;
  const latSpan = WEATHER_BOUNDS.maxLat - WEATHER_BOUNDS.minLat;
  const mPerDegLon = 111320 * Math.cos((lat * Math.PI) / 180);
  const mPerDegLat = 110574;

  const radLon = (sigmaM * 2.5) / mPerDegLon;
  const radLat = (sigmaM * 2.5) / mPerDegLat;
  const gx0 = clamp(Math.floor(((lon - radLon - WEATHER_BOUNDS.minLon) / lonSpan) * WEATHER_GRID_W), 0, WEATHER_GRID_W - 1);
  const gx1 = clamp(Math.ceil(((lon + radLon - WEATHER_BOUNDS.minLon) / lonSpan) * WEATHER_GRID_W), 0, WEATHER_GRID_W - 1);
  const gy0 = clamp(Math.floor(((lat - radLat - WEATHER_BOUNDS.minLat) / latSpan) * WEATHER_GRID_H), 0, WEATHER_GRID_H - 1);
  const gy1 = clamp(Math.ceil(((lat + radLat - WEATHER_BOUNDS.minLat) / latSpan) * WEATHER_GRID_H), 0, WEATHER_GRID_H - 1);
  const inv2Sig2 = 1 / (2 * sigmaM * sigmaM);

  for (let gy = gy0; gy <= gy1; gy++) {
    const cLat = WEATHER_BOUNDS.minLat + ((gy + 0.5) / WEATHER_GRID_H) * latSpan;
    const dy = (cLat - lat) * mPerDegLat;
    for (let gx = gx0; gx <= gx1; gx++) {
      const cLon = WEATHER_BOUNDS.minLon + ((gx + 0.5) / WEATHER_GRID_W) * lonSpan;
      const dx = (cLon - lon) * mPerDegLon;
      const w = Math.exp(-(dx * dx + dy * dy) * inv2Sig2);
      if (w < 0.03) continue;
      const idx = gy * WEATHER_GRID_W + gx;
      const addCov = covStrength * w;
      cov[idx] = Math.min(1, cov[idx] + addCov * (1 - cov[idx] * 0.55));
      const addInten = rainStrength * w;
      if (addInten > inten[idx]) inten[idx] = addInten;
    }
  }
}

function blurFieldSeparable(src: Float32Array, passes = 1): Float32Array {
  const weights = [0.06, 0.24, 0.4, 0.24, 0.06];
  let cur = new Float32Array(src);
  let tmp = new Float32Array(src.length);

  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < WEATHER_GRID_H; y++) {
      const row = y * WEATHER_GRID_W;
      for (let x = 0; x < WEATHER_GRID_W; x++) {
        let acc = 0;
        for (let k = -2; k <= 2; k++) {
          const sx = clamp(x + k, 0, WEATHER_GRID_W - 1);
          acc += cur[row + sx] * weights[k + 2];
        }
        tmp[row + x] = acc;
      }
    }
    for (let y = 0; y < WEATHER_GRID_H; y++) {
      const row = y * WEATHER_GRID_W;
      for (let x = 0; x < WEATHER_GRID_W; x++) {
        let acc = 0;
        for (let k = -2; k <= 2; k++) {
          const sy = clamp(y + k, 0, WEATHER_GRID_H - 1);
          acc += tmp[sy * WEATHER_GRID_W + x] * weights[k + 2];
        }
        cur[row + x] = acc;
      }
    }
  }

  return cur;
}

// Rain-only frame fusion: zero synthetic "Cloudy" sky blankets — clear skies stay completely visible!
function buildRainOnlyFrame(
  timeSec: number,
  radarCov: Float32Array | null,
  radarInten: Float32Array | null,
  stations: Map<string, V1RainStationMeta>,
  readings: V1RainItem[],
): WeatherFrame {
  const size = WEATHER_GRID_W * WEATHER_GRID_H;
  const cov = new Float32Array(size);
  const inten = new Float32Array(size);

  if (radarCov && radarInten) {
    cov.set(radarCov);
    inten.set(radarInten);
  }

  // Match closest 5-minute rainfall gauge reading within +/- 5 minutes
  let bestReading: V1RainItem | null = null;
  let bestDelta = 320;
  for (const r of readings) {
    const rSec = Math.floor(Date.parse(r.timestamp) / 1000);
    if (!Number.isFinite(rSec)) continue;
    const d = Math.abs(rSec - timeSec);
    if (d < bestDelta) {
      bestDelta = d;
      bestReading = r;
    }
  }

  let peakRainMm = 0;
  if (bestReading) {
    for (const d of bestReading.readings) {
      if (d.value > peakRainMm) peakRainMm = d.value;
      if (d.value <= 0) continue;
      const st = stations.get(d.station_id);
      if (!st) continue;
      const stInten = clamp(Math.pow(d.value / 7.0, 0.72), 0.18, 1.0);
      splatGaussian(
        cov,
        inten,
        st.location.longitude,
        st.location.latitude,
        3600,
        clamp(0.55 + stInten * 0.45, 0, 1),
        stInten,
      );
    }
  }

  // Light 1-pass smoothing preserves true MSS rain cells without blurring dry skies
  const smoothCov = blurFieldSeparable(cov, 1);
  const smoothInten = blurFieldSeparable(inten, 1);

  const field = new Uint8Array(size * 4);
  const lonSpan = WEATHER_BOUNDS.maxLon - WEATHER_BOUNDS.minLon;
  const latSpan = WEATHER_BOUNDS.maxLat - WEATHER_BOUNDS.minLat;
  const rainCandidates: ActiveRainCell[] = [];
  let maxIntensity = 0;

  for (let gy = 0; gy < WEATHER_GRID_H; gy++) {
    const v = (gy + 0.5) / WEATHER_GRID_H;
    const edgeY = Math.min(v, 1 - v);
    const fadeY = edgeY >= 0.10 ? 1 : 0.5 - 0.5 * Math.cos((edgeY / 0.10) * Math.PI);
    const lat = WEATHER_BOUNDS.minLat + v * latSpan;

    for (let gx = 0; gx < WEATHER_GRID_W; gx++) {
      const u = (gx + 0.5) / WEATHER_GRID_W;
      const edgeX = Math.min(u, 1 - u);
      const fadeX = edgeX >= 0.10 ? 1 : 0.5 - 0.5 * Math.cos((edgeX / 0.10) * Math.PI);
      const margin = fadeX * fadeY;

      const idx = gy * WEATHER_GRID_W + gx;
      const iVal = smoothInten[idx] >= 0.03 ? clamp(smoothInten[idx] * margin, 0, 1) : 0;
      const cVal = iVal > 0 ? clamp(smoothCov[idx] * margin, 0, 1) : 0;
      const tVal = iVal > 0 ? clamp(cVal * 0.35 + iVal * 0.65, 0, 1) : 0;

      if (iVal > maxIntensity) maxIntensity = iVal;

      const p = idx * 4;
      field[p] = Math.round(cVal * 255);
      field[p + 1] = Math.round(iVal * 255);
      field[p + 2] = Math.round(tVal * 255);
      field[p + 3] = 255;

      const lon = WEATHER_BOUNDS.minLon + u * lonSpan;
      if (
        iVal >= 0.06 &&
        cVal >= 0.08 &&
        lon >= 103.46 &&
        lon <= 104.22 &&
        lat >= 1.08 &&
        lat <= 1.58
      ) {
        rainCandidates.push({ lon, lat, intensity: iVal });
      }
    }
  }

  rainCandidates.sort((a, b) => b.intensity - a.intensity);

  return {
    timeSec,
    labelSgt: formatSgtTime(timeSec),
    field,
    peakRainMm: Number(peakRainMm.toFixed(1)),
    maxIntensity: Number(Math.max(maxIntensity, clamp(peakRainMm / 6.0, 0, 1)).toFixed(3)),
    rainCells: rainCandidates.slice(0, 600),
  };
}

async function fetchJsonSafe<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchWeatherTimeline(
  onUpdate: (timeline: WeatherTimeline) => void,
  forceRefresh = false,
): Promise<void> {
  if (!forceRefresh && cachedTimeline && Date.now() - cachedAtMs < 120_000) {
    onUpdate(cachedTimeline);
    return;
  }
  if (activeFetchPromise) {
    await activeFetchPromise;
    if (cachedTimeline) onUpdate(cachedTimeline);
    return;
  }

  activeFetchPromise = (async () => {
    const sgtDate = getTodaySgtDateStr();
    const mssBaseUrl = resolveMssBaseUrl();

    const [rfJson, f2Json, rvJson] = await Promise.all([
      fetchJsonSafe<V1RainfallResponse>(`https://api.data.gov.sg/v1/environment/rainfall?date=${sgtDate}`),
      fetchJsonSafe<V1TwoHrForecastResponse>('https://api.data.gov.sg/v1/environment/2-hour-weather-forecast'),
      mssBaseUrl ? Promise.resolve(null) : fetchJsonSafe<RainViewerMapsResponse>('https://api.rainviewer.com/public/weather-maps.json'),
    ]);

    await new Promise((r) => setTimeout(r, 120));
    const [wsJson, wdJson, tempJson] = await Promise.all([
      fetchJsonSafe<V1ScalarResponse>('https://api.data.gov.sg/v1/environment/wind-speed'),
      fetchJsonSafe<V1ScalarResponse>('https://api.data.gov.sg/v1/environment/wind-direction'),
      fetchJsonSafe<V1ScalarResponse>('https://api.data.gov.sg/v1/environment/air-temperature'),
    ]);

    const windKnots = meanV1ReadingValue(wsJson) ?? 7.5;
    const windDirDeg = Math.round(meanV1ReadingValue(wdJson) ?? 35);
    const airTempC = Number((meanV1ReadingValue(tempJson) ?? 28.4).toFixed(1));
    const windMs = windKnots * 0.514444;
    const flowRad = ((windDirDeg + 180) * Math.PI) / 180;
    const windU = Math.sin(flowRad) * windMs;
    const windV = Math.cos(flowRad) * windMs;

    const stations = new Map<string, V1RainStationMeta>();
    for (const st of rfJson?.metadata?.stations ?? []) {
      stations.set(st.id, st);
    }
    const readings = rfJson?.items ?? [];

    const forecastCounts = new Map<string, number>();
    for (const fc of f2Json?.items?.[0]?.forecasts ?? []) {
      forecastCounts.set(fc.forecast, (forecastCounts.get(fc.forecast) ?? 0) + 1);
    }
    let summaryForecast = 'FAIR';
    let bestCount = -1;
    for (const [label, count] of forecastCounts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        summaryForecast = label.toUpperCase();
      }
    }

    if (mssBaseUrl) {
      // Official weather.gov.sg 50km (5-min) + 240km (15-min apron) pipeline: 25 frames = 2 hours!
      // Start at latest completed 5-min publish window (T - 6 min floored to 5 min) so PNGs are ready (0 x 404).
      const latest5mSec = Math.floor((Date.now() - 360_000) / 300_000) * 300;
      const cache240 = new Map<number, Promise<{ w: number; h: number; data: Uint8ClampedArray } | null>>();
      const timestamps = Array.from({ length: 25 }, (_, idx) => latest5mSec - (24 - idx) * 300);

      // Hydrate latest LIVE frame immediately
      const liveMss = await sampleMssFrame(mssBaseUrl, latest5mSec, cache240);
      let radarOk = liveMss.ok;

      const frames: WeatherFrame[] = timestamps.map((ts, idx) =>
        idx === timestamps.length - 1
          ? buildRainOnlyFrame(
              ts,
              liveMss.ok ? liveMss.cov : null,
              liveMss.ok ? liveMss.inten : null,
              stations,
              readings,
            )
          : buildRainOnlyFrame(ts, null, null, stations, readings),
      );

      const publishMss = () => {
        cachedTimeline = {
          frames: [...frames],
          windU,
          windV,
          windSpeedKnots: Number(windKnots.toFixed(1)),
          windDirDeg,
          airTempC,
          summaryForecast,
          radarAvailable: radarOk,
          sourceLabel: 'MSS 50KM',
        };
        cachedAtMs = Date.now();
        onUpdate(cachedTimeline);
      };
      publishMss();

      // Batch-fetch the remaining 24 historical 5-min frames (4 at a time cleanly)
      const histIndices = Array.from({ length: timestamps.length - 1 }, (_, i) => i).reverse();
      for (let i = 0; i < histIndices.length; i += 4) {
        const batch = histIndices.slice(i, i + 4);
        const decoded = await Promise.all(
          batch.map(async (slotIdx) => ({
            slotIdx,
            sampled: await sampleMssFrame(mssBaseUrl, timestamps[slotIdx], cache240),
          })),
        );
        let anyUpdated = false;
        for (const item of decoded) {
          if (!item.sampled.ok) continue;
          radarOk = true;
          frames[item.slotIdx] = buildRainOnlyFrame(
            timestamps[item.slotIdx],
            item.sampled.cov,
            item.sampled.inten,
            stations,
            readings,
          );
          anyUpdated = true;
        }
        if (anyUpdated) publishMss();
        if (i + 4 < histIndices.length) {
          await new Promise((r) => setTimeout(r, 60));
        }
      }
      return;
    }

    // Fallback when deployed to static GitHub Pages without Worker proxy: RainViewer + NEA stations (rain-only)
    const pastRadar = rvJson?.radar?.past ?? [];
    const host = rvJson?.host ?? 'https://tilecache.rainviewer.com';
    const slots: Array<{ timeSec: number; radarPath: string | null }> =
      pastRadar.length > 0
        ? pastRadar.map((p) => ({ timeSec: p.time, radarPath: p.path }))
        : Array.from({ length: 13 }, (_, idx) => {
            const nowRounded = Math.floor(Date.now() / 600000) * 600;
            return { timeSec: nowRounded - (12 - idx) * 600, radarPath: null };
          });

    const latestSlot = slots[slots.length - 1];
    const liveRv = latestSlot.radarPath
      ? await sampleRainViewerFrame(host, latestSlot.radarPath)
      : { cov: new Float32Array(0), inten: new Float32Array(0), ok: false };
    let radarOk = liveRv.ok;

    const frames: WeatherFrame[] = slots.map((slot, idx) =>
      idx === slots.length - 1
        ? buildRainOnlyFrame(
            slot.timeSec,
            liveRv.ok ? liveRv.cov : null,
            liveRv.ok ? liveRv.inten : null,
            stations,
            readings,
          )
        : buildRainOnlyFrame(slot.timeSec, null, null, stations, readings),
    );

    const publishRv = () => {
      cachedTimeline = {
        frames: [...frames],
        windU,
        windV,
        windSpeedKnots: Number(windKnots.toFixed(1)),
        windDirDeg,
        airTempC,
        summaryForecast,
        radarAvailable: radarOk,
        sourceLabel: 'RAINVIEWER',
      };
      cachedAtMs = Date.now();
      onUpdate(cachedTimeline);
    };
    publishRv();

    const histIndices = Array.from({ length: Math.max(0, slots.length - 1) }, (_, i) => i).reverse();
    for (let i = 0; i < histIndices.length; i += 3) {
      const batch = histIndices.slice(i, i + 3);
      const decoded = await Promise.all(
        batch.map(async (slotIdx) => {
          const p = slots[slotIdx].radarPath;
          if (!p) return null;
          return { slotIdx, sampled: await sampleRainViewerFrame(host, p) };
        }),
      );
      let anyUpdated = false;
      for (const item of decoded) {
        if (!item || !item.sampled.ok) continue;
        radarOk = true;
        frames[item.slotIdx] = buildRainOnlyFrame(
          slots[item.slotIdx].timeSec,
          item.sampled.cov,
          item.sampled.inten,
          stations,
          readings,
        );
        anyUpdated = true;
      }
      if (anyUpdated) publishRv();
      if (i + 3 < histIndices.length) await new Promise((r) => setTimeout(r, 80));
    }
  })().finally(() => {
    activeFetchPromise = null;
  });

  await activeFetchPromise;
}
