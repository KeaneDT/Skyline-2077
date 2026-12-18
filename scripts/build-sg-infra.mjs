import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const COUNTRY_URL =
  'https://raw.githubusercontent.com/yinshanyang/singapore/master/maps/0-country.geojson';
const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const SG_BBOX = [103.59, 1.15, 104.1, 1.478];
const MAGIC_SG3D = 0x53473344;

const M_PER_DEG_LON = 111320;
const M_PER_DEG_LAT = 110574;

const LANDMARK_EXCLUSIONS = [
  [103.86025, 1.28269, 58],  // MBS Tower 1
  [103.86067, 1.28366, 58],  // MBS Tower 2
  [103.86101, 1.28457, 60],  // MBS Tower 3
  [103.85923, 1.28614, 66],  // ArtScience Museum
  [103.86313, 1.28941, 90],  // Singapore Flyer
  [103.86475, 1.28460, 100], // Flower Dome
  [103.86600, 1.28390, 80],  // Cloud Forest
  [103.86394, 1.28195, 128], // Supertree Grove
  [103.87434, 1.30449, 170], // National Stadium
  [103.98967, 1.36022, 95],  // Jewel Changi Airport
  [103.82396, 1.25518, 44],  // USS Far Far Away Castle
  [103.82312, 1.25322, 56],  // USS Ancient Egypt / Revenge of the Mummy
  [103.82349, 1.25420, 29],  // USS Jurassic Park Discovery Center
  [103.82254, 1.25387, 24],  // USS Battlestar Galactica Station
  [103.82165, 1.25575, 18],  // USS Universal Globe Fountain Plaza
  [103.87030, 1.28040, 130], // Marina Barrage Visitor Centre & Green Roof
  [103.87220, 1.28130, 115], // Marina Barrage Crest Gates
  [103.87425, 1.30071, 88],  // Singapore Indoor Stadium
  [103.80318, 1.28233, 175], // The Interlace complex
];

function lon2tile(lon, zoom) {
  return Math.floor(((lon + 180) / 360) * 2 ** zoom);
}

function lat2tile(lat, zoom) {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      2 ** zoom,
  );
}

function round5(n) {
  return Math.round(n * 100000) / 100000;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function distMeters(a, b) {
  const dx = (b[0] - a[0]) * M_PER_DEG_LON;
  const dy = (b[1] - a[1]) * M_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

function subdivideLine(coords, maxStepM = 32) {
  if (coords.length < 2) return coords;
  const out = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const len = distMeters(a, b);
    if (len > maxStepM) {
      const steps = Math.ceil(len / maxStepM);
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    out.push(b);
  }
  return out;
}

function cleanPolyline(pts) {
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || distMeters(last, p) > 0.35) {
      out.push(p);
    }
  }
  return out;
}

function nodeKey(lon, lat) {
  return `${Math.round(lon / 0.00004)},${Math.round(lat / 0.00004)}`;
}

function stitchSegments(rawList) {
  const used = new Uint8Array(rawList.length);
  const adj = new Map();

  const addAdj = (k, idx, isStart) => {
    let arr = adj.get(k);
    if (!arr) {
      arr = [];
      adj.set(k, arr);
    }
    arr.push({ idx, isStart });
  };

  for (let i = 0; i < rawList.length; i++) {
    const s = rawList[i];
    const kStart = nodeKey(s.pts[0][0], s.pts[0][1]);
    const kEnd = nodeKey(
      s.pts[s.pts.length - 1][0],
      s.pts[s.pts.length - 1][1],
    );
    addAdj(kStart, i, true);
    addAdj(kEnd, i, false);
  }

  const stitched = [];

  for (let i = 0; i < rawList.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const base = rawList[i];
    let chain = [...base.pts];
    let maxTargetZ = base.targetZ;
    let widthSum = base.width;
    let count = 1;

    while (true) {
      const tip = chain[chain.length - 1];
      const prev = chain[chain.length - 2];
      const dirX = (tip[0] - prev[0]) * M_PER_DEG_LON;
      const dirY = (tip[1] - prev[1]) * M_PER_DEG_LAT;
      const dirLen = Math.hypot(dirX, dirY) || 1;
      const k = nodeKey(tip[0], tip[1]);
      const candidates = adj.get(k) ?? [];

      let best = null;
      let bestDot = 0.35;

      for (const cand of candidates) {
        if (used[cand.idx]) continue;
        const other = rawList[cand.idx];
        if (other.kind !== base.kind) continue;
        if (Math.abs(other.width - base.width) > 1.8) continue;

        const pts = cand.isStart ? other.pts : [...other.pts].reverse();
        const nextPt = pts[1] ?? pts[0];
        const nx = (nextPt[0] - tip[0]) * M_PER_DEG_LON;
        const ny = (nextPt[1] - tip[1]) * M_PER_DEG_LAT;
        const nLen = Math.hypot(nx, ny) || 1;
        const dot = (dirX * nx + dirY * ny) / (dirLen * nLen);
        if (dot > bestDot) {
          bestDot = dot;
          best = { idx: cand.idx, pts, other };
        }
      }

      if (!best) break;
      used[best.idx] = 1;
      chain = chain.concat(best.pts.slice(1));
      maxTargetZ = Math.max(maxTargetZ, best.other.targetZ);
      widthSum += best.other.width;
      count++;
    }

    while (true) {
      const tip = chain[0];
      const next = chain[1];
      const dirX = (tip[0] - next[0]) * M_PER_DEG_LON;
      const dirY = (tip[1] - next[1]) * M_PER_DEG_LAT;
      const dirLen = Math.hypot(dirX, dirY) || 1;
      const k = nodeKey(tip[0], tip[1]);
      const candidates = adj.get(k) ?? [];

      let best = null;
      let bestDot = 0.35;

      for (const cand of candidates) {
        if (used[cand.idx]) continue;
        const other = rawList[cand.idx];
        if (other.kind !== base.kind) continue;
        if (Math.abs(other.width - base.width) > 1.8) continue;

        const pts = cand.isStart ? [...other.pts].reverse() : other.pts;
        const prevPt = pts[pts.length - 2] ?? pts[pts.length - 1];
        const nx = (prevPt[0] - tip[0]) * M_PER_DEG_LON;
        const ny = (prevPt[1] - tip[1]) * M_PER_DEG_LAT;
        const nLen = Math.hypot(nx, ny) || 1;
        const dot = (dirX * nx + dirY * ny) / (dirLen * nLen);
        if (dot > bestDot) {
          bestDot = dot;
          best = { idx: cand.idx, pts, other };
        }
      }

      if (!best) break;
      used[best.idx] = 1;
      chain = best.pts.slice(0, -1).concat(chain);
      maxTargetZ = Math.max(maxTargetZ, best.other.targetZ);
      widthSum += best.other.width;
      count++;
    }

    const cleaned = cleanPolyline(chain);
    if (cleaned.length >= 2) {
      stitched.push({
        pts: subdivideLine(cleaned, 14),
        targetZ: maxTargetZ,
        width: round2(widthSum / count),
        kind: base.kind,
      });
    }
  }

  return stitched;
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function ringBbox(ring) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function ringAreaAndCentroid(ring) {
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[i + 1];
    const f = x0 * y1 - x1 * y0;
    twiceArea += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  if (Math.abs(twiceArea) < 1e-12) {
    return { area: 0, centroid: ring[0] ?? [103.82, 1.35] };
  }
  return {
    area: Math.abs(twiceArea) / 2,
    centroid: [cx / (3 * twiceArea), cy / (3 * twiceArea)],
  };
}

function buildCountryCheckers(countryGeoJson) {
  const polys = [];
  for (const feat of countryGeoJson.features) {
    const geom = feat.geometry;
    const polyList =
      geom.type === 'Polygon'
        ? [geom.coordinates]
        : geom.type === 'MultiPolygon'
          ? geom.coordinates
          : [];
    for (const rings of polyList) {
      if (!rings[0] || rings[0].length < 4) continue;
      polys.push({ rings, bbox: ringBbox(rings[0]) });
    }
  }

  const strict = (lon, lat) => {
    for (const p of polys) {
      const [minX, minY, maxX, maxY] = p.bbox;
      if (lon < minX || lon > maxX || lat < minY || lat > maxY) continue;
      if (!pointInRing(lon, lat, p.rings[0])) continue;
      let inHole = false;
      for (let h = 1; h < p.rings.length; h++) {
        if (pointInRing(lon, lat, p.rings[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
    return false;
  };

  const eps = 0.00045;
  const dilated = (lon, lat) =>
    strict(lon, lat) ||
    strict(lon + eps, lat) ||
    strict(lon - eps, lat) ||
    strict(lon, lat + eps) ||
    strict(lon, lat - eps);

  return { isStrictSolidLand: strict, isInsideSgDilated: dilated };
}

function hash2D(ix, iy) {
  const h = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}

function shrinkRing(ring, centroid, scale) {
  const [cx, cy] = centroid;
  const out = [];
  const step = ring.length > 48 ? Math.ceil(ring.length / 40) : 1;
  for (let i = 0; i < ring.length - 1; i += step) {
    const [x, y] = ring[i];
    out.push([round5(cx + (x - cx) * scale), round5(cy + (y - cy) * scale)]);
  }
  if (out.length >= 3) {
    out.push([out[0][0], out[0][1]]);
  }
  return out;
}

async function mapConcurrent(items, limit, fn) {
  const results = [];
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return results;
}

async function loadBuildingCollisionSet(binPath) {
  const cellDeg = 0.00022; // ~24m cells
  const occupied = new Set();
  const markCell = (lon, lat) => {
    occupied.add(`${Math.floor(lon / cellDeg)},${Math.floor(lat / cellDeg)}`);
  };

  const buf = await readFile(binPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const header = new Uint32Array(ab, 0, 4);
  if (header[0] !== MAGIC_SG3D) {
    throw new Error('Invalid sg-buildings.bin header while building collision grid');
  }
  const polygonCount = header[2];
  const totalVertexCount = header[3];
  const headerBytes = 16;
  const startIndicesBytes = (polygonCount + 1) * 4;
  const heightsBytes = polygonCount * 2;
  const basesBytes = polygonCount * 2;
  const coordsOffset = (headerBytes + startIndicesBytes + heightsBytes + basesBytes + 3) & ~3;

  const startIndices = new Uint32Array(ab, headerBytes, polygonCount + 1);
  const coords = new Float32Array(ab, coordsOffset, totalVertexCount * 2);

  for (let p = 0; p < polygonCount; p++) {
    const v0 = startIndices[p];
    const v1 = startIndices[p + 1];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let v = v0; v < v1; v++) {
      const x = coords[v * 2];
      const y = coords[v * 2 + 1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const pad = 0.0001; // ~11m building clearance buffer
    const gx0 = Math.floor((minX - pad) / cellDeg);
    const gx1 = Math.floor((maxX + pad) / cellDeg);
    const gy0 = Math.floor((minY - pad) / cellDeg);
    const gy1 = Math.floor((maxY + pad) / cellDeg);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        occupied.add(`${gx},${gy}`);
      }
    }
  }

  for (const [cx, cy, radM] of LANDMARK_EXCLUSIONS) {
    const rDeg = radM / 111000;
    const gx0 = Math.floor((cx - rDeg) / cellDeg);
    const gx1 = Math.floor((cx + rDeg) / cellDeg);
    const gy0 = Math.floor((cy - rDeg) / cellDeg);
    const gy1 = Math.floor((cy + rDeg) / cellDeg);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const px = (gx + 0.5) * cellDeg;
        const py = (gy + 0.5) * cellDeg;
        if (Math.hypot((px - cx) * M_PER_DEG_LON, (py - cy) * M_PER_DEG_LAT) <= radM) {
          markCell(px, py);
        }
      }
    }
  }

  return { occupied, cellDeg };
}

function buildSpatialPolyLookup(polys, cellDeg = 0.01) {
  const grid = new Map();
  for (const poly of polys) {
    const [bx0, by0, bx1, by1] = poly.bbox;
    const gx0 = Math.floor(bx0 / cellDeg);
    const gx1 = Math.floor(bx1 / cellDeg);
    const gy0 = Math.floor(by0 / cellDeg);
    const gy1 = Math.floor(by1 / cellDeg);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const key = `${gx},${gy}`;
        let arr = grid.get(key);
        if (!arr) {
          arr = [];
          grid.set(key, arr);
        }
        arr.push(poly);
      }
    }
  }

  return (lon, lat) => {
    const bucket = grid.get(`${Math.floor(lon / cellDeg)},${Math.floor(lat / cellDeg)}`);
    if (!bucket) return null;
    for (const p of bucket) {
      const [bx0, by0, bx1, by1] = p.bbox;
      if (lon < bx0 || lon > bx1 || lat < by0 || lat > by1) continue;
      if (!pointInRing(lon, lat, p.outer)) continue;
      let inHole = false;
      for (const h of p.holes) {
        if (pointInRing(lon, lat, h)) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return p;
    }
    return null;
  };
}

// --- EXACT DUAL-LATTICE COMPOUND POLYHEX BOUNDARY UNION & MITER INSET ---
const HEX_VERTEX_OFFSETS = [
  [2, 0],
  [1, 1],
  [-1, 1],
  [-2, 0],
  [-1, -1],
  [1, -1],
];

function getHexNeighbors(col, row) {
  const parity = ((col % 2) + 2) % 2;
  // Neighbours in offset coordinates (matches dual Y = 2*row + parity)
  return parity === 0
    ? [
        [col + 1, row],
        [col, row + 1],
        [col - 1, row],
        [col - 1, row - 1],
        [col, row - 1],
        [col + 1, row - 1],
      ]
    : [
        [col + 1, row + 1],
        [col, row + 1],
        [col - 1, row + 1],
        [col - 1, row],
        [col, row - 1],
        [col + 1, row],
      ];
}

function buildCompoundPolyhexRing(cells, lon0, lat0, rDegLon, rDegLat, insetM = 2.4) {
  const edgeMap = new Map(); // directed key `${x0},${y0}->${x1},${y1}` -> { v0, v1 }

  for (const [col, row] of cells) {
    const parity = ((col % 2) + 2) % 2;
    const cx = 3 * col;
    const cy = 2 * row + parity;

    for (let k = 0; k < 6; k++) {
      const o0 = HEX_VERTEX_OFFSETS[k];
      const o1 = HEX_VERTEX_OFFSETS[(k + 1) % 6];
      const x0 = cx + o0[0];
      const y0 = cy + o0[1];
      const x1 = cx + o1[0];
      const y1 = cy + o1[1];

      const revKey = `${x1},${y1}->${x0},${y0}`;
      if (edgeMap.has(revKey)) {
        edgeMap.delete(revKey);
      } else {
        edgeMap.set(`${x0},${y0}->${x1},${y1}`, { x0, y0, x1, y1 });
      }
    }
  }

  if (edgeMap.size < 3) return null;

  // Build adjacency by start vertex (must be strictly degree 1 out on outer loop)
  const nextByStart = new Map();
  let startEdge = null;
  for (const e of edgeMap.values()) {
    const sk = `${e.x0},${e.y0}`;
    if (nextByStart.has(sk)) return null; // Pinch vertex — fallback to simple ring
    nextByStart.set(sk, e);
    if (!startEdge) startEdge = e;
  }

  const loop = [];
  let cur = startEdge;
  const maxSteps = edgeMap.size + 2;
  while (cur && loop.length < maxSteps) {
    loop.push([cur.x0, cur.y0]);
    cur = nextByStart.get(`${cur.x1},${cur.y1}`);
    if (cur === startEdge) break;
  }

  if (cur !== startEdge || loop.length !== edgeMap.size) return null;

  const halfScaleLon = 0.5 * rDegLon;
  const halfScaleLat = (Math.sqrt(3) / 2) * rDegLat;
  const metersPts = loop.map(([ix, iy]) => [
    ix * halfScaleLon * M_PER_DEG_LON,
    iy * halfScaleLat * M_PER_DEG_LAT,
  ]);

  // Uniform inward miter inset along CCW boundary vertices
  const n = metersPts.length;
  const insetLonLat = [];
  for (let i = 0; i < n; i++) {
    const prev = metersPts[(i - 1 + n) % n];
    const curr = metersPts[i];
    const next = metersPts[(i + 1) % n];

    let dx1 = curr[0] - prev[0];
    let dy1 = curr[1] - prev[1];
    const l1 = Math.hypot(dx1, dy1) || 1;
    dx1 /= l1;
    dy1 /= l1;

    let dx2 = next[0] - curr[0];
    let dy2 = next[1] - curr[1];
    const l2 = Math.hypot(dx2, dy2) || 1;
    dx2 /= l2;
    dy2 /= l2;

    // Collinear midpoint vertex (shared edge collinear continuation)
    const cross = dx1 * dy2 - dy1 * dx2;
    if (Math.abs(cross) < 0.02) {
      const nInX = -dy1;
      const nInY = dx1;
      const px = curr[0] + nInX * insetM;
      const py = curr[1] + nInY * insetM;
      insetLonLat.push([round5(lon0 + px / M_PER_DEG_LON), round5(lat0 + py / M_PER_DEG_LAT)]);
      continue;
    }

    const n1x = -dy1;
    const n1y = dx1;
    const n2x = -dy2;
    const n2y = dx2;
    let bx = n1x + n2x;
    let by = n1y + n2y;
    const bLen = Math.hypot(bx, by) || 1;
    bx /= bLen;
    by /= bLen;

    const proj = bx * n1x + by * n1y;
    const scale = Math.min(2.0, insetM / Math.max(0.4, Math.abs(proj)));
    const sign = proj >= 0 ? 1 : -1;
    const px = curr[0] + bx * scale * sign;
    const py = curr[1] + by * scale * sign;

    insetLonLat.push([round5(lon0 + px / M_PER_DEG_LON), round5(lat0 + py / M_PER_DEG_LAT)]);
  }

  insetLonLat.push([insetLonLat[0][0], insetLonLat[0][1]]);
  return insetLonLat;
}

async function main() {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const dataDir = resolve(__dirname, '../public/data');
  await mkdir(dataDir, { recursive: true });

  console.log('1/4 Loading building exclusions, SG land mask & TileJSON...');
  const [collision, countryRes, tjRes] = await Promise.all([
    loadBuildingCollisionSet(resolve(dataDir, 'sg-buildings.bin')),
    fetch(COUNTRY_URL),
    fetch(TILEJSON_URL),
  ]);
  if (!countryRes.ok) throw new Error(`Country fetch failed (${countryRes.status})`);
  if (!tjRes.ok) throw new Error(`TileJSON fetch failed (${tjRes.status})`);

  const [rawCountry, tj] = await Promise.all([countryRes.json(), tjRes.json()]);
  const { isStrictSolidLand, isInsideSgDilated } = buildCountryCheckers(rawCountry);
  const tileUrlTemplate = tj.tiles[0];

  const { occupied, cellDeg } = collision;
  const markRoadSample = (lon, lat) => {
    const gx = Math.floor(lon / cellDeg);
    const gy = Math.floor(lat / cellDeg);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        occupied.add(`${gx + dx},${gy + dy}`);
      }
    }
  };

  // Spatial ground road vertex grid (~14m cell) so bridge ramps always detect ground intersections
  const gndCellDeg = 0.00013;
  const groundRoadPts = new Map();
  const addGroundPt = (lon, lat) => {
    const k = `${Math.floor(lon / gndCellDeg)},${Math.floor(lat / gndCellDeg)}`;
    let arr = groundRoadPts.get(k);
    if (!arr) {
      arr = [];
      groundRoadPts.set(k, arr);
    }
    arr.push([lon, lat]);
  };
  const nearGroundRoad = (lon, lat, maxM = 14) => {
    const gx = Math.floor(lon / gndCellDeg);
    const gy = Math.floor(lat / gndCellDeg);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const arr = groundRoadPts.get(`${gx + dx},${gy + dy}`);
        if (!arr) continue;
        for (const pt of arr) {
          if (distMeters([lon, lat], pt) <= maxM) return true;
        }
      }
    }
    return false;
  };

  const [minLon, minLat, maxLon, maxLat] = SG_BBOX;

  // --- PASS A: Z13 NATURE + WATER POLYGONS ---
  const coords13 = [];
  for (let x = lon2tile(minLon, 13); x <= lon2tile(maxLon, 13); x++) {
    for (let y = lat2tile(maxLat, 13); y <= lat2tile(minLat, 13); y++) {
      coords13.push({ x, y });
    }
  }

  console.log(`2/4 Extracting nature, strict water & SG-only road labels across ${coords13.length} z13 tiles...`);
  const naturePolys = [];
  const waterPolys = [];
  const roadLabelFeatures = [];

  await mapConcurrent(coords13, 10, async ({ x, y }) => {
    const url = tileUrlTemplate
      .replace('{z}', '13')
      .replace('{x}', String(x))
      .replace('{y}', String(y));
    const res = await fetch(url);
    if (!res.ok) {
      if (res.status === 404 || res.status === 204) return;
      throw new Error(`Tile 13/${x}/${y} HTTP ${res.status}`);
    }
    let buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return;
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);

    const vt = new VectorTile(new PbfReader(new Uint8Array(buf)));

    const extractPolyLayer = (layerObj, targetArr, mode) => {
      if (!layerObj) return;
      for (let i = 0; i < layerObj.length; i++) {
        const feat = layerObj.feature(i);
        const cls = String(feat.properties?.class ?? '');
        if (mode === 'landcover' && cls !== 'wood' && cls !== 'grass') continue;

        const gj = feat.toGeoJSON(x, y, 13);
        const polys =
          gj.geometry.type === 'Polygon'
            ? [gj.geometry.coordinates]
            : gj.geometry.type === 'MultiPolygon'
              ? gj.geometry.coordinates
              : [];

        for (const rings of polys) {
          const outer = rings[0];
          if (!outer || outer.length < 4) continue;
          const { area, centroid } = ringAreaAndCentroid(outer);
          if (area < 0.0000006) continue;
          if (!isInsideSgDilated(centroid[0], centroid[1])) continue;
          targetArr.push({
            outer,
            holes: rings.slice(1),
            bbox: ringBbox(outer),
            area,
            centroid,
            isForest: mode === 'park' || cls === 'wood' ? 1 : 0,
          });
        }
      }
    };

    extractPolyLayer(vt.layers.landcover, naturePolys, 'landcover');
    extractPolyLayer(vt.layers.park, naturePolys, 'park');
    extractPolyLayer(vt.layers.water, waterPolys, 'water');

    const tn = vt.layers.transportation_name;
    if (tn) {
      for (let i = 0; i < tn.length; i++) {
        const feat = tn.feature(i);
        const props = feat.properties ?? {};
        const cls = String(props.class ?? '');
        if (!['motorway', 'trunk', 'primary'].includes(cls)) continue;
        const name = String(props['name:en'] || props.name || props.ref || '').trim();
        if (!name) continue;

        const gj = feat.toGeoJSON(x, y, 13);
        const lines =
          gj.geometry?.type === 'LineString'
            ? [gj.geometry.coordinates]
            : gj.geometry?.type === 'MultiLineString'
              ? gj.geometry.coordinates
              : [];

        for (const rawLine of lines) {
          if (rawLine.length < 2) continue;
          let lenM = 0;
          for (let k = 1; k < rawLine.length; k++) {
            lenM += distMeters(rawLine[k - 1], rawLine[k]);
          }
          if (lenM < 65) continue;
          const mid = rawLine[Math.floor(rawLine.length / 2)];
          if (!isInsideSgDilated(mid[0], mid[1])) continue;
          roadLabelFeatures.push({
            type: 'Feature',
            properties: {
              name: name.toUpperCase(),
              class: cls,
            },
            geometry: {
              type: 'LineString',
              coordinates: rawLine.map(([lon, lat]) => [round5(lon), round5(lat)]),
            },
          });
        }
      }
    }
  });

  // --- PASS B: Z14 EXACT BRIDGES, GROUND ROADS & ROAD MASK ---
  const coords14 = [];
  for (let x = lon2tile(minLon, 14); x <= lon2tile(maxLon, 14); x++) {
    for (let y = lat2tile(maxLat, 14); y <= lat2tile(minLat, 14); y++) {
      coords14.push({ x, y });
    }
  }

  console.log(`3/4 Extracting z14 bridges, ground-road vertices & street collision across ${coords14.length} tiles...`);
  const rawBridgeFragments = [];
  const flowCandidates = [];

  await mapConcurrent(coords14, 12, async ({ x, y }) => {
    const url = tileUrlTemplate
      .replace('{z}', '14')
      .replace('{x}', String(x))
      .replace('{y}', String(y));
    const res = await fetch(url);
    if (!res.ok) {
      if (res.status === 404 || res.status === 204) return;
      throw new Error(`Tile 14/${x}/${y} HTTP ${res.status}`);
    }
    let buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return;
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);

    const vt = new VectorTile(new PbfReader(new Uint8Array(buf)));
    const tr = vt.layers.transportation;
    if (!tr) return;

    for (let i = 0; i < tr.length; i++) {
      const feat = tr.feature(i);
      const props = feat.properties;
      const cls = String(props.class ?? '');
      if (cls.endsWith('_construction')) continue;

      const brunnel = String(props.brunnel ?? '');
      const layerNum = Number(props.layer ?? 0);
      const isRamp = props.ramp === 1 || props.ramp === true;

      if (brunnel === 'tunnel') continue;

      // Exact 1:1 parity with MapLibre bridge exclusion
      const isBridgeRoad =
        brunnel === 'bridge' &&
        ['motorway', 'trunk', 'primary', 'secondary'].includes(cls);
      const isGroundDrivable =
        brunnel !== 'bridge' &&
        ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(cls);
      const isRoadForMask = [
        'motorway',
        'trunk',
        'primary',
        'secondary',
        'tertiary',
        'minor',
        'rail',
        'transit',
      ].includes(cls);

      const gj = feat.toGeoJSON(x, y, 14);
      const lines =
        gj.geometry.type === 'LineString'
          ? [gj.geometry.coordinates]
          : gj.geometry.type === 'MultiLineString'
            ? gj.geometry.coordinates
            : [];

      for (const rawLine of lines) {
        if (rawLine.length < 2) continue;
        const mid = rawLine[Math.floor(rawLine.length / 2)];
        if (!isInsideSgDilated(mid[0], mid[1])) continue;

        if (isRoadForMask) {
          for (let s = 1; s < rawLine.length; s++) {
            const a = rawLine[s - 1];
            const b = rawLine[s];
            const len = distMeters(a, b);
            const steps = Math.max(1, Math.ceil(len / 16));
            for (let k = 0; k <= steps; k++) {
              const t = k / steps;
              markRoadSample(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
            }
          }
        }

        if (isGroundDrivable) {
          for (let s = 1; s < rawLine.length; s++) {
            const a = rawLine[s - 1];
            const b = rawLine[s];
            const segLen = distMeters(a, b);
            const steps = Math.max(1, Math.ceil(segLen / 12));
            for (let k = 0; k <= steps; k++) {
              const t = k / steps;
              addGroundPt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
            }
          }
        }

        if ((cls === 'motorway' || cls === 'trunk') && !isRamp) {
          let lenM = 0;
          for (let k = 1; k < rawLine.length; k++) {
            lenM += distMeters(rawLine[k - 1], rawLine[k]);
          }
          if (lenM > 220) {
            const zBase = brunnel === 'bridge' ? 9.5 : 0.4;
            flowCandidates.push({
              p: rawLine.map(([lon, lat]) => [round5(lon), round5(lat), zBase]),
              len: lenM,
            });
          }
        }

        if (!isBridgeRoad) continue;

        const tier = Math.max(1, Math.min(3, Math.round(layerNum) || 1));
        const targetZ = 9.5 + (tier - 1) * 5.2;

        // Exact meter-to-pixel parity with MapLibre surface roads
        const width = isRamp
          ? 6.0
          : cls === 'motorway'
            ? 9.6
            : cls === 'trunk'
              ? 8.6
              : cls === 'primary'
                ? 7.4
                : 6.2;

        rawBridgeFragments.push({
          pts: rawLine,
          targetZ,
          width,
          kind: 'road',
        });
      }
    }
  });

  // --- DEDUPLICATE TILE-BUFFER BRIDGE FRAGMENTS & STITCH ZERO-GAP SPANS ---
  const seenBridgeFrags = new Set();
  const uniqueBridgeFragments = [];
  for (const frag of rawBridgeFragments) {
    const pts = frag.pts;
    if (pts.length < 2) continue;
    const a = pts[0];
    const m = pts[Math.floor(pts.length / 2)];
    const z = pts[pts.length - 1];
    const pA = `${Math.round(a[0] * 25000)},${Math.round(a[1] * 25000)}`;
    const pM = `${Math.round(m[0] * 25000)},${Math.round(m[1] * 25000)}`;
    const pZ = `${Math.round(z[0] * 25000)},${Math.round(z[1] * 25000)}`;
    const endPair = pA <= pZ ? `${pA}|${pZ}` : `${pZ}|${pA}`;
    const fKey = `${endPair}|${pM}|${Math.round(frag.width * 10)}|${Math.round(frag.targetZ * 10)}`;
    if (seenBridgeFrags.has(fKey)) continue;
    seenBridgeFrags.add(fKey);
    uniqueBridgeFragments.push(frag);
  }

  const stitchedBridges = stitchSegments(uniqueBridgeFragments);

  // Compute span lengths, drop any remaining overlapping tile-seam duplicates, and mark elevated vs flush
  const rawPreBridges = [];
  for (const b of stitchedBridges) {
    const pts = b.pts;
    const cumDist = new Float64Array(pts.length);
    let totalLen = 0;
    for (let i = 1; i < pts.length; i++) {
      totalLen += distMeters(pts[i - 1], pts[i]);
      cumDist[i] = totalLen;
    }
    if (totalLen < 2) continue;
    rawPreBridges.push({
      pts,
      cumDist,
      totalLen,
      targetZ: b.targetZ,
      width: b.width,
      kind: b.kind,
      isElevated: totalLen >= 38,
    });
  }

  // Filter overlapping stitched duplicates (drop if start/mid/end or >=70% of points sit within 2.5m of kept bridge)
  rawPreBridges.sort((a, b) => b.totalLen - a.totalLen);
  const preBridges = [];
  for (const cand of rawPreBridges) {
    const cs = cand.pts[0];
    const cm = cand.pts[Math.floor(cand.pts.length / 2)];
    const ce = cand.pts[cand.pts.length - 1];
    let isDupe = false;
    for (const kept of preBridges) {
      if (Math.abs(kept.width - cand.width) > 1.5) continue;
      if (Math.abs(kept.totalLen - cand.totalLen) <= 24) {
        const ks = kept.pts[0];
        const km = kept.pts[Math.floor(kept.pts.length / 2)];
        const ke = kept.pts[kept.pts.length - 1];
        const sameDir =
          distMeters(cs, ks) < 5.0 && distMeters(cm, km) < 5.0 && distMeters(ce, ke) < 5.0;
        const revDir =
          distMeters(cs, ke) < 5.0 && distMeters(cm, km) < 5.0 && distMeters(ce, ks) < 5.0;
        if (sameDir || revDir) {
          isDupe = true;
          break;
        }
      }
    }
    if (!isDupe) preBridges.push(cand);
  }

  const segClosestPt = (px, py, ax, ay, az, bx, by, bz) => {
    const dx = (bx - ax) * M_PER_DEG_LON;
    const dy = (by - ay) * M_PER_DEG_LAT;
    const len2 = dx * dx + dy * dy;
    let t = 0;
    if (len2 > 1e-6) {
      t = ((px - ax) * M_PER_DEG_LON * dx + (py - ay) * M_PER_DEG_LAT * dy) / len2;
      t = Math.max(0, Math.min(1, t));
    }
    const cx = ax + (bx - ax) * t;
    const cy = ay + (by - ay) * t;
    const cz = az + (bz - az) * t;
    const dist = Math.hypot((px - cx) * M_PER_DEG_LON, (py - cy) * M_PER_DEG_LAT);
    return { dist, cx, cy, z: cz, t };
  };

  const evalBridgeProfile = (b, zStart, zEnd) => {
    const { pts, cumDist, totalLen } = b;
    if (!b.isElevated) {
      return pts.map(([lon, lat], i) => {
        const u = totalLen > 0 ? cumDist[i] / totalLen : 0.5;
        const baseZ = zStart + (zEnd - zStart) * u;
        const crown = Math.sin(u * Math.PI) * (zStart < 1 && zEnd < 1 ? 1.1 : 0.12);
        return [round5(lon), round5(lat), round2(Math.max(0.14, baseZ + crown))];
      });
    }

    const effZ =
      totalLen < 130
        ? Math.max(zStart, zEnd, Math.min(b.targetZ, (zStart + zEnd) * 0.5 + totalLen * 0.055))
        : Math.max(b.targetZ, zStart, zEnd);
    const rampLen = Math.min(130, totalLen * 0.48);

    if (
      (totalLen < 75 && Math.abs(zStart - zEnd) > 1.5) ||
      Math.abs(zStart - zEnd) / Math.max(1, totalLen) > 0.14
    ) {
      return pts.map(([lon, lat], i) => {
        const u = totalLen > 0 ? cumDist[i] / totalLen : 0.5;
        const ease = 0.8 * u + 0.2 * (0.5 - 0.5 * Math.cos(Math.PI * u));
        return [round5(lon), round5(lat), round2(Math.max(0.14, zStart + (zEnd - zStart) * ease))];
      });
    }

    return pts.map(([lon, lat], i) => {
      const dStart = cumDist[i];
      const dEnd = totalLen - dStart;
      const inStartRamp = rampLen > 4 && dStart < rampLen;
      const inEndRamp = rampLen > 4 && dEnd < rampLen;

      let z = effZ;
      if (inStartRamp && inEndRamp) {
        const u = totalLen > 0 ? dStart / totalLen : 0.5;
        const zS = zStart + (effZ - zStart) * (0.5 - 0.5 * Math.cos(Math.PI * (dStart / rampLen)));
        const zE = zEnd + (effZ - zEnd) * (0.5 - 0.5 * Math.cos(Math.PI * (dEnd / rampLen)));
        z = zS * (1 - u) + zE * u;
      } else if (inStartRamp) {
        const ease = 0.5 - 0.5 * Math.cos(Math.PI * (dStart / rampLen));
        z = zStart + (effZ - zStart) * ease;
      } else if (inEndRamp) {
        const ease = 0.5 - 0.5 * Math.cos(Math.PI * (dEnd / rampLen));
        z = zEnd + (effZ - zEnd) * ease;
      }
      return [round5(lon), round5(lat), round2(Math.max(0.14, z))];
    });
  };

  // Pass 0: initial 3D elevation profile for every bridge
  const endStates = preBridges.map((b) => {
    const p0 = b.pts[0];
    const p1 = b.pts[b.pts.length - 1];
    const zStart = nearGroundRoad(p0[0], p0[1], 12) ? 0.14 : b.isElevated ? b.targetZ : 0.14;
    const zEnd = nearGroundRoad(p1[0], p1[1], 12) ? 0.14 : b.isElevated ? b.targetZ : 0.14;
    return {
      zStart,
      zEnd,
      sAttached: false,
      eAttached: false,
      sMergedInterior: false,
      eMergedInterior: false,
      sHit: null,
      eHit: null,
    };
  });
  let currentPts3d = preBridges.map((b, i) =>
    evalBridgeProfile(b, endStates[i].zStart, endStates[i].zEnd),
  );

  // Passes 1..10: Gauss-Seidel segment-level convergence (zero 2-cycle oscillation!)
  const segCellDeg = 0.0004;
  const buildSegGrid = (ptsList) => {
    const grid = new Map();
    for (let bIdx = 0; bIdx < ptsList.length; bIdx++) {
      const pts = ptsList[bIdx];
      for (let sIdx = 0; sIdx < pts.length - 1; sIdx++) {
        const a = pts[sIdx];
        const c = pts[sIdx + 1];
        const gx0 = Math.floor(Math.min(a[0], c[0]) / segCellDeg);
        const gx1 = Math.floor(Math.max(a[0], c[0]) / segCellDeg);
        const gy0 = Math.floor(Math.min(a[1], c[1]) / segCellDeg);
        const gy1 = Math.floor(Math.max(a[1], c[1]) / segCellDeg);
        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gy = gy0; gy <= gy1; gy++) {
            const k = `${gx},${gy}`;
            let arr = grid.get(k);
            if (!arr) {
              arr = [];
              grid.set(k, arr);
            }
            arr.push({ bIdx, sIdx });
          }
        }
      }
    }
    return grid;
  };

  const findClosestBridgeSeg = (grid, ptsList, lon, lat, selfIdx, maxM = 12) => {
    const gx = Math.floor(lon / segCellDeg);
    const gy = Math.floor(lat / segCellDeg);
    let best = null;
    const seen = new Set();

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const arr = grid.get(`${gx + dx},${gy + dy}`);
        if (!arr) continue;
        for (const item of arr) {
          if (item.bIdx === selfIdx) continue;
          const uid = item.bIdx * 10000 + item.sIdx;
          if (seen.has(uid)) continue;
          seen.add(uid);

          const oPts = ptsList[item.bIdx];
          const a = oPts[item.sIdx];
          const c = oPts[item.sIdx + 1];
          const res = segClosestPt(lon, lat, a[0], a[1], a[2], c[0], c[1], c[2]);
          if (res.dist <= maxM) {
            const other = preBridges[item.bIdx];
            const arcAlong =
              other.cumDist[item.sIdx] +
              res.t * (other.cumDist[item.sIdx + 1] - other.cumDist[item.sIdx]);
            const isInterior = arcAlong > 3.5 && other.totalLen - arcAlong > 3.5;
            // Tie-break junctions within 1.5m by longest mainline bridge (so ramps lock onto mainline, not 8m stubs!)
            const better =
              !best ||
              (res.dist <= 1.5 && best.dist <= 1.5
                ? other.totalLen > best.otherLen
                : res.dist < best.dist);
            if (better) {
              best = {
                bIdx: item.bIdx,
                dist: res.dist,
                cx: res.cx,
                cy: res.cy,
                z: res.z,
                t: res.t,
                isInterior,
                otherW: other.width,
                otherElevated: other.isElevated,
                otherLen: other.totalLen,
              };
            }
          }
        }
      }
    }
    return best;
  };

  const segGrid = buildSegGrid(currentPts3d);
  for (let pass = 0; pass < 10; pass++) {
    for (let bIdx = 0; bIdx < preBridges.length; bIdx++) {
      const b = preBridges[bIdx];
      const st = endStates[bIdx];

      const resolveEndpoint = (ep, curEndZ) => {
        const hit = findClosestBridgeSeg(segGrid, currentPts3d, ep[0], ep[1], bIdx, 12);
        const onGround = nearGroundRoad(ep[0], ep[1], 12);

        if (hit && hit.dist <= 3.5) {
          let targetZ = hit.z;
          if (!hit.isInterior) {
            // Damped average guarantees zero 2-cycle oscillation across tip-to-tip joins!
            targetZ = onGround && (!b.isElevated || !hit.otherElevated)
              ? Math.min(curEndZ, hit.z)
              : 0.5 * (curEndZ + hit.z);
          }
          return {
            z: targetZ,
            attachedElevated: targetZ > 0.5,
            mergedIntoInterior: targetZ > 0.5 && hit.isInterior && hit.otherW >= b.width - 0.5,
            hit,
          };
        }

        if (onGround) {
          return { z: 0.14, attachedElevated: false, mergedIntoInterior: false, hit: null };
        }

        if (hit && hit.dist <= 10.0) {
          return {
            z: hit.z,
            attachedElevated: hit.z > 0.5,
            mergedIntoInterior: hit.z > 0.5 && hit.otherW >= b.width - 0.5,
            hit,
          };
        }

        return { z: 0.14, attachedElevated: false, mergedIntoInterior: false, hit: null };
      };

      const sRes = resolveEndpoint(b.pts[0], st.zStart);
      const eRes = resolveEndpoint(b.pts[b.pts.length - 1], st.zEnd);

      st.zStart = sRes.z;
      st.sAttached = sRes.attachedElevated;
      st.sMergedInterior = sRes.mergedIntoInterior;
      st.sHit = sRes.hit;

      st.zEnd = eRes.z;
      st.eAttached = eRes.attachedElevated;
      st.eMergedInterior = eRes.mergedIntoInterior;
      st.eHit = eRes.hit;

      // Update immediately (Gauss-Seidel) so downstream neighbors see converged Z right away
      currentPts3d[bIdx] = evalBridgeProfile(b, st.zStart, st.zEnd);
    }
  }

  // Final post-convergence seam polish & pier emission
  const bridges = [];
  const pylons = [];
  const plinths = [];
  const pierCaps = [];

  for (let bIdx = 0; bIdx < preBridges.length; bIdx++) {
    const b = preBridges[bIdx];
    const st = endStates[bIdx];
    const { cumDist, totalLen } = b;
    const pts3d = currentPts3d[bIdx].map(([lon, lat, z]) => [lon, lat, z]);

    let ms = false;
    let me = false;

    if (st.sMergedInterior && st.sHit) {
      const hit = st.sHit;
      if (hit.dist > 0.15 && hit.dist <= 6.0) {
        pts3d[0][0] = round5(hit.cx);
        pts3d[0][1] = round5(hit.cy);
      }
      pts3d[0][2] = round2(Math.max(0.14, hit.z - 0.08));
      ms = true;
    }
    if (st.eMergedInterior && st.eHit) {
      const hit = st.eHit;
      const last = pts3d.length - 1;
      if (hit.dist > 0.15 && hit.dist <= 6.0) {
        pts3d[last][0] = round5(hit.cx);
        pts3d[last][1] = round5(hit.cy);
      }
      pts3d[last][2] = round2(Math.max(0.14, hit.z - 0.08));
      me = true;
    }

    const outBridge = { p: pts3d, w: b.width, k: b.kind };
    if (ms) outBridge.ms = 1;
    if (me) outBridge.me = 1;
    bridges.push(outBridge);

    if (b.isElevated && totalLen > 48) {
      let accum = 0;
      const startClear = st.sAttached ? 22 : 28;
      const endClear = st.eAttached ? 22 : 24;
      let nextMark = Math.max(32, startClear);

      for (let s = 1; s < pts3d.length; s++) {
        const a = pts3d[s - 1];
        const c = pts3d[s];
        const dxM = (c[0] - a[0]) * M_PER_DEG_LON;
        const dyM = (c[1] - a[1]) * M_PER_DEG_LAT;
        const segLen = Math.hypot(dxM, dyM);
        if (segLen < 0.5) continue;
        const tx = dxM / segLen;
        const ty = dyM / segLen;
        const nx = -ty;
        const ny = tx;

        while (accum + segLen >= nextMark && nextMark <= totalLen - endClear) {
          const t = (nextMark - accum) / segLen;
          const cx = a[0] + (c[0] - a[0]) * t;
          const cy = a[1] + (c[1] - a[1]) * t;
          const localZ = a[2] + (c[2] - a[2]) * t;

          if (localZ >= 6.0) {
            const pierTop = round2(localZ - 1.85);
            const capTop = round2(localZ - 1.8);
            const capBot = round2(Math.max(1.6, localZ - 3.1));

            if (b.width >= 8.4) {
              const legOffM = b.width * 0.34;
              const capOffM = b.width * 0.44;
              const dLonLeg = (nx * legOffM) / M_PER_DEG_LON;
              const dLatLeg = (ny * legOffM) / M_PER_DEG_LAT;
              const dLonCap = (nx * capOffM) / M_PER_DEG_LON;
              const dLatCap = (ny * capOffM) / M_PER_DEG_LAT;

              const lx = round5(cx + dLonLeg);
              const ly = round5(cy + dLatLeg);
              const rx = round5(cx - dLonLeg);
              const ry = round5(cy - dLatLeg);

              pylons.push([lx, ly, pierTop]);
              pylons.push([rx, ry, pierTop]);
              plinths.push([lx, ly]);
              plinths.push([rx, ry]);

              pierCaps.push({
                a: [round5(cx + dLonCap), round5(cy + dLatCap)],
                b: [round5(cx - dLonCap), round5(cy - dLatCap)],
                dir: [round2(tx), round2(ty)],
                zBot: capBot,
                zTop: capTop,
                thick: 2.1,
              });
            } else {
              const capOffM = b.width * 0.38;
              const dLonCap = (nx * capOffM) / M_PER_DEG_LON;
              const dLatCap = (ny * capOffM) / M_PER_DEG_LAT;
              const px = round5(cx);
              const py = round5(cy);

              pylons.push([px, py, pierTop]);
              plinths.push([px, py]);
              pierCaps.push({
                a: [round5(cx + dLonCap), round5(cy + dLatCap)],
                b: [round5(cx - dLonCap), round5(cy - dLatCap)],
                dir: [round2(tx), round2(ty)],
                zBot: capBot,
                zTop: capTop,
                thick: 1.9,
              });
            }
          }
          nextMark += 65;
        }
        accum += segLen;
      }
    }
  }

  flowCandidates.sort((a, b) => b.len - a.len);
  const flowRoutes = flowCandidates.slice(0, 200).map(({ p }) => ({ p }));

  // --- BUILD UNIFIED INTERLOCKING SOLID-LAND COMPOUND POLYHEX GREENERY ---
  const findNatureAt = buildSpatialPolyLookup(naturePolys, 0.01);
  const findWaterAt = buildSpatialPolyLookup(waterPolys, 0.01);

  const isOccupied = (lon, lat) =>
    occupied.has(`${Math.floor(lon / cellDeg)},${Math.floor(lat / cellDeg)}`);

  const waterMarginLon = 14 / M_PER_DEG_LON;
  const waterMarginLat = 14 / M_PER_DEG_LAT;
  const isWaterBuffered = (lon, lat) =>
    findWaterAt(lon, lat) !== null ||
    findWaterAt(lon + waterMarginLon, lat) !== null ||
    findWaterAt(lon - waterMarginLon, lat) !== null ||
    findWaterAt(lon, lat + waterMarginLat) !== null ||
    findWaterAt(lon, lat - waterMarginLat) !== null;

  const isSolidGreenPoint = (lon, lat) => {
    if (!isStrictSolidLand(lon, lat)) return null;
    if (isOccupied(lon, lat)) return null;
    if (isWaterBuffered(lon, lat)) return null;
    return findNatureAt(lon, lat);
  };

  const rMeters = 48;
  const rDegLon = rMeters / M_PER_DEG_LON;
  const rDegLat = rMeters / M_PER_DEG_LAT;
  const dxHex = 1.5 * rDegLon;
  const dyHex = Math.sqrt(3) * rDegLat;
  const colCount = Math.ceil((maxLon - minLon) / dxHex) + 1;
  const rowCount = Math.ceil((maxLat - minLat) / dyHex) + 1;

  const validCells = new Map(); // `${col},${row}` -> { col, row, cx, cy, isForest }

  for (let col = 0; col <= colCount; col++) {
    const parity = ((col % 2) + 2) % 2;
    const cx = minLon + col * dxHex;
    for (let row = 0; row <= rowCount; row++) {
      const cy = minLat + (row + parity * 0.5) * dyHex;
      const centerHit = isSolidGreenPoint(cx, cy);
      if (!centerHit) continue;

      let clean = true;
      for (let k = 0; k < 6; k++) {
        const ang = (Math.PI / 3) * k;
        const vx = cx + Math.cos(ang) * rDegLon;
        const vy = cy + Math.sin(ang) * rDegLat;
        if (!isSolidGreenPoint(vx, vy)) {
          clean = false;
          break;
        }
        const mx = (cx + vx) * 0.5;
        const my = (cy + vy) * 0.5;
        if (isOccupied(mx, my) || findWaterAt(mx, my) !== null) {
          clean = false;
          break;
        }
      }
      if (!clean) continue;

      validCells.set(`${col},${row}`, {
        col,
        row,
        cx,
        cy,
        isForest: centerHit.isForest,
      });
    }
  }

  // Prune isolated degree-0 orphan hexes so zero lone dots clutter the city
  for (const [key, cell] of [...validCells.entries()]) {
    const nbrs = getHexNeighbors(cell.col, cell.row);
    const hasNbr = nbrs.some(([nc, nr]) => validCells.has(`${nc},${nr}`));
    if (!hasNbr) {
      validCells.delete(key);
    }
  }

  // Greedily partition connected honeycomb into interlocking 7-Hex, 3-Hex, 2-Hex & 1-Hex units
  const assigned = new Set();
  const bioHexes = [];
  const shapeCounts = { rosette7: 0, triad3: 0, pair2: 0, single1: 0 };

  const cellKey = (c, r) => `${c},${r}`;
  const sortedCells = [...validCells.values()].sort(
    (a, b) => b.isForest - a.isForest || a.col - b.col || a.row - b.row,
  );

  const emitPolyhex = (groupCoords, isForest, tier, elev) => {
    const ring = buildCompoundPolyhexRing(
      groupCoords,
      minLon,
      minLat,
      rDegLon,
      rDegLat,
      2.4,
    );
    if (ring) {
      bioHexes.push({ r: ring, f: isForest, t: tier, e: elev });
      return true;
    }
    return false;
  };

  // Pass 1: 7-Hex Rosettes (forest reserves only)
  for (const c of sortedCells) {
    if (!c.isForest) continue;
    const ck = cellKey(c.col, c.row);
    if (assigned.has(ck)) continue;
    const nbrs = getHexNeighbors(c.col, c.row);
    const allReady = nbrs.every(([nc, nr]) => {
      const nk = cellKey(nc, nr);
      const ncCell = validCells.get(nk);
      return ncCell && ncCell.isForest && !assigned.has(nk);
    });
    if (!allReady) continue;

    const group = [[c.col, c.row], ...nbrs];
    const hRand = hash2D(c.col * 7 + 3, c.row * 11 + 5);
    if (emitPolyhex(group, 1, 0, round2(1.45 + hRand * 0.75))) {
      for (const [gc, gr] of group) assigned.add(cellKey(gc, gr));
      shapeCounts.rosette7++;
    }
  }

  // Pass 2: 3-Hex Triads
  for (const c of sortedCells) {
    const ck = cellKey(c.col, c.row);
    if (assigned.has(ck)) continue;
    const nbrs = getHexNeighbors(c.col, c.row);
    let formed = false;
    for (let k = 0; k < 6 && !formed; k++) {
      const n1 = nbrs[k];
      const n2 = nbrs[(k + 1) % 6];
      const k1 = cellKey(n1[0], n1[1]);
      const k2 = cellKey(n2[0], n2[1]);
      if (
        validCells.has(k1) &&
        validCells.has(k2) &&
        !assigned.has(k1) &&
        !assigned.has(k2)
      ) {
        const forestFlag =
          c.isForest && validCells.get(k1).isForest && validCells.get(k2).isForest
            ? 1
            : 0;
        const hRand = hash2D(c.col * 13 + k, c.row * 17);
        const group = [[c.col, c.row], n1, n2];
        if (emitPolyhex(group, forestFlag, 1, round2(0.85 + hRand * 0.45))) {
          for (const [gc, gr] of group) assigned.add(cellKey(gc, gr));
          shapeCounts.triad3++;
          formed = true;
        }
      }
    }
  }

  // Pass 3: 2-Hex Pairs
  for (const c of sortedCells) {
    const ck = cellKey(c.col, c.row);
    if (assigned.has(ck)) continue;
    const nbrs = getHexNeighbors(c.col, c.row);
    for (const [nc, nr] of nbrs) {
      const nk = cellKey(nc, nr);
      if (validCells.has(nk) && !assigned.has(nk)) {
        const forestFlag = c.isForest && validCells.get(nk).isForest ? 1 : 0;
        const hRand = hash2D(c.col * 19, c.row * 23);
        const group = [[c.col, c.row], [nc, nr]];
        if (emitPolyhex(group, forestFlag, 1, round2(0.6 + hRand * 0.3))) {
          assigned.add(ck);
          assigned.add(nk);
          shapeCounts.pair2++;
          break;
        }
      }
    }
  }

  // Pass 4: Remaining connected 1-Hex fillers so mosaic stays 100% interlocking
  for (const c of sortedCells) {
    const ck = cellKey(c.col, c.row);
    if (assigned.has(ck)) continue;
    const hRand = hash2D(c.col * 29, c.row * 31);
    if (emitPolyhex([[c.col, c.row]], c.isForest, 2, round2(0.38 + hRand * 0.25))) {
      assigned.add(ck);
      shapeCounts.single1++;
    }
  }

  const topoDots = [];
  const dotStep = 0.00165;
  for (let lon = minLon; lon <= maxLon; lon += dotStep) {
    for (let lat = minLat; lat <= maxLat; lat += dotStep) {
      const hit = isSolidGreenPoint(lon, lat);
      if (!hit) continue;
      topoDots.push([round5(lon), round5(lat), hit.isForest]);
    }
  }

  const topoContours = [];
  for (const poly of naturePolys) {
    const scales = poly.area > 0.000025 ? [0.88, 0.66, 0.44] : [0.82];
    for (const sc of scales) {
      const ring = shrinkRing(poly.outer, poly.centroid, sc);
      if (ring.length >= 4) topoContours.push(ring);
    }
  }

  const hwJson = JSON.stringify({
    bridges,
    pylons,
    plinths,
    pierCaps,
    flowRoutes,
  });
  const natJson = JSON.stringify({
    topoDots,
    topoContours,
    bioHexes,
  });

  const roadLabelsStr = JSON.stringify({
    type: 'FeatureCollection',
    features: roadLabelFeatures,
  });

  await writeFile(resolve(dataDir, 'sg-highways-3d.json'), hwJson, 'utf8');
  await writeFile(resolve(dataDir, 'sg-nature.json'), natJson, 'utf8');
  await writeFile(resolve(dataDir, 'sg-road-labels.geojson'), roadLabelsStr, 'utf8');

  console.log(
    `4/4 Done! sg-highways-3d.json (${(hwJson.length / 1024).toFixed(
      1,
    )} KB: ${bridges.length} bridges, ${pylons.length} piers) | sg-nature.json (${(
      natJson.length / 1024
    ).toFixed(1)} KB: bioHexes=${bioHexes.length}) | sg-road-labels.geojson (${
      roadLabelFeatures.length
    } labels, ${(roadLabelsStr.length / 1024).toFixed(1)} KB).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
