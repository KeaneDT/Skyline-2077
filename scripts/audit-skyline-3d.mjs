import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStaticLandmarks, createLandmarkAnimator } from '../src/map/landmarks.ts';
import { createChangiFlightSystem } from '../src/map/changiFlights.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(__dirname, '../public/data');
const M_PER_DEG_LON = 111320;
const M_PER_DEG_LAT = 110574;

const toMeters = (lon, lat, z = 0) => [
  (lon - 103.85) * M_PER_DEG_LON,
  (lat - 1.30) * M_PER_DEG_LAT,
  z,
];

function pointInRing2D(x, y, ring) {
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

function buildLandChecker() {
  const gj = JSON.parse(readFileSync(resolve(DATA_DIR, 'sg-coastline.geojson'), 'utf8'));
  const polys = [];
  for (const feat of gj.features) {
    const geom = feat.geometry;
    const polyList =
      geom.type === 'Polygon'
        ? [geom.coordinates]
        : geom.type === 'MultiPolygon'
          ? geom.coordinates
          : [];
    for (const rings of polyList) {
      if (!rings[0] || rings[0].length < 4) continue;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [x, y] of rings[0]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      polys.push({ rings, bbox: [minX, minY, maxX, maxY] });
    }
  }
  return (lon, lat) => {
    for (const p of polys) {
      const [minX, minY, maxX, maxY] = p.bbox;
      if (lon < minX || lon > maxX || lat < minY || lat > maxY) continue;
      if (!pointInRing2D(lon, lat, p.rings[0])) continue;
      let inHole = false;
      for (let h = 1; h < p.rings.length; h++) {
        if (pointInRing2D(lon, lat, p.rings[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
    return false;
  };
}

const dist2D = (a, b) =>
  Math.hypot((a[0] - b[0]) * M_PER_DEG_LON, (a[1] - b[1]) * M_PER_DEG_LAT);

const dist3D = (a, b) =>
  Math.hypot(
    (a[0] - b[0]) * M_PER_DEG_LON,
    (a[1] - b[1]) * M_PER_DEG_LAT,
    (a[2] ?? 0) - (b[2] ?? 0),
  );

function segClosestPt(px, py, ax, ay, az, bx, by, bz) {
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
  return { dist, z: cz, cx, cy, t };
}

function pointToSegDist3D(p, a, b) {
  const [px, py, pz] = toMeters(p[0], p[1], p[2] ?? 0);
  const [ax, ay, az] = toMeters(a[0], a[1], a[2] ?? 0);
  const [bx, by, bz] = toMeters(b[0], b[1], b[2] ?? 0);
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (len2 > 1e-6) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / len2;
    t = Math.max(0, Math.min(1, t));
  }
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t), pz - (az + abz * t));
}

const failures = [];
function assertZero(name, count, details = null) {
  if (count > 0) {
    failures.push({ name, count, details });
    console.error(`FAIL [${name}]: count=${count}`, details ? JSON.stringify(details.slice(0, 8)) : '');
  } else {
    console.log(`PASS [${name}]: 0 defects`);
  }
}

// --- CHECK 1: SG-BUILDINGS.BIN ---
function auditBuildings() {
  const buf = readFileSync(resolve(DATA_DIR, 'sg-buildings.bin'));
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = dv.getUint32(0, true);
  if (magic !== 0x53473344) throw new Error('Bad sg-buildings.bin magic');

  const polyCount = dv.getUint32(8, true);
  const vertCount = dv.getUint32(12, true);
  const headerBytes = 16;
  const startBytes = (polyCount + 1) * 4;
  const hBytes = polyCount * 2;
  const bBytes = polyCount * 2;
  const coordsOff = (headerBytes + startBytes + hBytes + bBytes + 3) & ~3;

  const starts = new Uint32Array(buf.buffer, buf.byteOffset + headerBytes, polyCount + 1);
  const heights = new Uint16Array(buf.buffer, buf.byteOffset + headerBytes + startBytes, polyCount);
  const bases = new Uint16Array(buf.buffer, buf.byteOffset + headerBytes + startBytes + hBytes, polyCount);
  const coords = new Float32Array(buf.buffer, buf.byteOffset + coordsOff, vertCount * 2);

  const seen = new Set();
  const grid = new Map();
  const polys = [];
  let dupes = 0;
  let thickness1 = 0;
  let badHeights = 0;
  let over310m = 0;
  const microNeedles = [];
  let interlaceOsmOverlap = 0;
  let mountFaberStubOverlap = 0;

  for (let i = 0; i < polyCount; i++) {
    const s = starts[i];
    const e = starts[i + 1];
    let cx = 0;
    let cy = 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const n = Math.max(1, e - s - 1);
    for (let k = s; k < s + n; k++) {
      const px = coords[k * 2];
      const py = coords[k * 2 + 1];
      cx += px;
      cy += py;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    cx /= n;
    cy /= n;
    const h = heights[i];
    const b = bases[i];

    const latScale = 110574;
    const lonScale = 111320 * Math.cos((cy * Math.PI) / 180);
    let area2 = 0;
    for (let k = s; k < e - 1; k++) {
      const x0 = coords[k * 2] * lonScale;
      const y0 = coords[k * 2 + 1] * latScale;
      const x1 = coords[(k + 1) * 2] * lonScale;
      const y1 = coords[(k + 1) * 2 + 1] * latScale;
      area2 += x0 * y1 - x1 * y0;
    }
    const areaM2 = Math.abs(area2) * 0.5;

    if (h <= 0 || b >= h) badHeights++;
    if (h > 310) over310m++;
    if (areaM2 < 12 && h > 40) microNeedles.push({ i, h, areaM2: +areaM2.toFixed(1), lon: +cx.toFixed(5), lat: +cy.toFixed(5) });
    if (b > 0 && h - b <= 1) thickness1++;

    const dk = `${Math.round(cx * 40000)},${Math.round(cy * 40000)},${h},${b}`;
    if (seen.has(dk)) dupes++;
    else seen.add(dk);

    if (cx >= 103.8015 && cx <= 103.8048 && cy >= 1.281 && cy <= 1.2837) {
      interlaceOsmOverlap++;
    }
    if (dist2D([cx, cy], [103.81932, 1.2712]) <= 18) {
      mountFaberStubOverlap++;
    }

    polys.push({ i, cx, cy, h, b, areaM2, minX, maxX, minY, maxY });
    const gk = `${Math.floor(cx * 2000)},${Math.floor(cy * 2000)}`;
    let arr = grid.get(gk);
    if (!arr) {
      arr = [];
      grid.set(gk, arr);
    }
    arr.push(i);
  }

  const orphans = [];
  for (const p of polys) {
    if (p.b <= 0) continue;
    const gx = Math.floor(p.cx * 2000);
    const gy = Math.floor(p.cy * 2000);
    let supported = false;
    for (let dx = -1; dx <= 1 && !supported; dx++) {
      for (let dy = -1; dy <= 1 && !supported; dy++) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j === p.i) continue;
          const o = polys[j];
          if (o.b < p.b && o.h >= p.b - 6 && dist2D([o.cx, o.cy], [p.cx, p.cy]) < 45) {
            supported = true;
            break;
          }
        }
      }
    }
    if (!supported) orphans.push({ i: p.i, b: p.b, h: p.h, lon: +p.cx.toFixed(5), lat: +p.cy.toFixed(5) });
  }

  const residentialHeightSpikes = [];
  for (const p of polys) {
    if (p.h < 120 || p.areaM2 >= 700 || p.cy <= 1.29) continue;
    const gx = Math.floor(p.cx * 2000);
    const gy = Math.floor(p.cy * 2000);
    const nbrHeights = [];
    for (let dx = -3; dx <= 3; dx++) {
      for (let dy = -3; dy <= 3; dy++) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j === p.i) continue;
          const o = polys[j];
          if (dist2D([o.cx, o.cy], [p.cx, p.cy]) <= 180) nbrHeights.push(o.h);
        }
      }
    }
    if (nbrHeights.length >= 6) {
      nbrHeights.sort((a, z) => a - z);
      const medNbr = nbrHeights[Math.floor(nbrHeights.length / 2)];
      const maxNbr = nbrHeights[nbrHeights.length - 1];
      if (medNbr <= 16 && maxNbr < 60) {
        residentialHeightSpikes.push({ i: p.i, h: p.h, medNbr, maxNbr, lon: +p.cx.toFixed(5), lat: +p.cy.toFixed(5) });
      }
    }
  }

  console.log(`\n=== 1. SG-BUILDINGS.BIN (${polyCount.toLocaleString()} polygons) ===`);
  assertZero('buildings.badHeights', badHeights);
  assertZero('buildings.over310m', over310m);
  assertZero('buildings.microNeedles', microNeedles.length, microNeedles);
  assertZero('buildings.residentialHeightSpikes', residentialHeightSpikes.length, residentialHeightSpikes);
  assertZero('buildings.dupes', dupes);
  assertZero('buildings.thickness1', thickness1);
  assertZero('buildings.orphanElevated', orphans.length, orphans);
  assertZero('buildings.interlaceOsmOverlap', interlaceOsmOverlap);
  assertZero('buildings.mountFaberStubOverlap', mountFaberStubOverlap);

  return (lon, lat, compMinZ) => {
    const gx = Math.floor(lon * 2000);
    const gy = Math.floor(lat * 2000);
    const pad = 0.00015;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          const p = polys[j];
          if (
            compMinZ >= p.h - 1.5 &&
            compMinZ <= p.h + 1.0 &&
            lon >= p.minX - pad &&
            lon <= p.maxX + pad &&
            lat >= p.minY - pad &&
            lat <= p.maxY + pad
          ) {
            return true;
          }
        }
      }
    }
    return false;
  };
}

// --- CHECK 2: SG-HIGHWAYS-3D.JSON ---
function auditHighways3D() {
  const hw = JSON.parse(readFileSync(resolve(DATA_DIR, 'sg-highways-3d.json'), 'utf8'));
  const bridges = hw.bridges || [];
  const pylons = hw.pylons || [];

  const segGrid = new Map();
  const cellDeg = 0.0004;
  for (let bIdx = 0; bIdx < bridges.length; bIdx++) {
    const pts = bridges[bIdx].p;
    for (let sIdx = 0; sIdx < pts.length - 1; sIdx++) {
      const a = pts[sIdx];
      const c = pts[sIdx + 1];
      for (let gx = Math.floor(Math.min(a[0], c[0]) / cellDeg); gx <= Math.floor(Math.max(a[0], c[0]) / cellDeg); gx++) {
        for (let gy = Math.floor(Math.min(a[1], c[1]) / cellDeg); gy <= Math.floor(Math.max(a[1], c[1]) / cellDeg); gy++) {
          const k = `${gx},${gy}`;
          let arr = segGrid.get(k);
          if (!arr) {
            arr = [];
            segGrid.set(k, arr);
          }
          arr.push({ bIdx, sIdx });
        }
      }
    }
  }

  let overlapDupes = 0;
  const seenBridges = new Set();
  const detached = [];
  const zMismatches = [];
  const cliffs = [];

  for (let i = 0; i < bridges.length; i++) {
    const pts = bridges[i].p;
    if (pts.length < 2) continue;

    const a = pts[0];
    const m = pts[Math.floor(pts.length / 2)];
    const z = pts[pts.length - 1];
    const pA = `${Math.round(a[0] * 25000)},${Math.round(a[1] * 25000)}`;
    const pM = `${Math.round(m[0] * 25000)},${Math.round(m[1] * 25000)}`;
    const pZ = `${Math.round(z[0] * 25000)},${Math.round(z[1] * 25000)}`;
    const endPair = pA <= pZ ? `${pA}|${pZ}` : `${pZ}|${pA}`;
    const bKey = `${endPair}|${pM}|${Math.round(bridges[i].w * 10)}`;
    if (seenBridges.has(bKey)) overlapDupes++;
    else seenBridges.add(bKey);

    let totalSpanM = 0;
    for (let s = 1; s < pts.length; s++) totalSpanM += dist2D(pts[s - 1], pts[s]);
    const maxSlope = totalSpanM < 38 ? 0.52 : 0.42;

    for (let s = 1; s < pts.length; s++) {
      const hDist = dist2D(pts[s - 1], pts[s]);
      if (hDist >= 1.5) {
        const slope = Math.abs(pts[s][2] - pts[s - 1][2]) / hDist;
        if (slope > maxSlope) {
          cliffs.push({ i, s, slope: +slope.toFixed(2), totalSpanM: Math.round(totalSpanM), zA: pts[s - 1][2], zB: pts[s][2] });
        }
      }
    }

    for (const endIdx of [0, pts.length - 1]) {
      const ep = pts[endIdx];
      if (ep[2] <= 0.35) continue;

      const gx = Math.floor(ep[0] / cellDeg);
      const gy = Math.floor(ep[1] / cellDeg);
      let best = null;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = segGrid.get(`${gx + dx},${gy + dy}`);
          if (!bucket) continue;
          for (const item of bucket) {
            if (item.bIdx === i) continue;
            const oPts = bridges[item.bIdx].p;
            const p0 = oPts[item.sIdx];
            const p1 = oPts[item.sIdx + 1];
            const r = segClosestPt(ep[0], ep[1], p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
            if (!best || r.dist < best.dist) best = r;
          }
        }
      }

      if (!best || best.dist > 10) {
        detached.push({ i, endIdx, z: ep[2], bestDist: best ? +best.dist.toFixed(1) : null, lon: ep[0], lat: ep[1] });
      } else if (Math.abs(ep[2] - best.z) > 0.25) {
        zMismatches.push({
          i,
          endIdx,
          z: ep[2],
          bestZ: +best.z.toFixed(2),
          dz: +Math.abs(ep[2] - best.z).toFixed(2),
          dist: +best.dist.toFixed(2),
          lon: ep[0],
          lat: ep[1],
        });
      }
    }
  }

  const floatingPiers = [];
  for (let pIdx = 0; pIdx < pylons.length; pIdx++) {
    const [plon, plat] = pylons[pIdx];
    const gx = Math.floor(plon / cellDeg);
    const gy = Math.floor(plat / cellDeg);
    let supported = false;
    for (let dx = -1; dx <= 1 && !supported; dx++) {
      for (let dy = -1; dy <= 1 && !supported; dy++) {
        const bucket = segGrid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const item of bucket) {
          const oPts = bridges[item.bIdx].p;
          const p0 = oPts[item.sIdx];
          const p1 = oPts[item.sIdx + 1];
          const r = segClosestPt(plon, plat, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
          if (r.dist <= 12 && r.z >= 5.0) {
            supported = true;
            break;
          }
        }
      }
    }
    if (!supported) floatingPiers.push({ pIdx, plon, plat });
  }

  console.log(`\n=== 2. SG-HIGHWAYS-3D.JSON (${bridges.length} bridges, ${pylons.length} pylons) ===`);
  assertZero('highways3d.overlapDupes', overlapDupes);
  assertZero('highways3d.detachedMidAir', detached.length, detached);
  assertZero('highways3d.badZMatch', zMismatches.length, zMismatches);
  assertZero('highways3d.verticalCliffs', cliffs.length, cliffs);
  assertZero('highways3d.floatingPiers', floatingPiers.length, floatingPiers);
}

// --- CHECK 3: LANDMARKS.TS STATIC & ANIMATOR ---
function auditLandmarks(isSeatedOnRealBuildingRoof) {
  const { quads, ribs } = buildStaticLandmarks();
  let badQuads = 0;
  const interlaceRoadClips = [];

  for (const q of quads) {
    for (const p of q.ring) {
      if (p[0] >= 103.8005 && p[0] <= 103.8055 && p[1] >= 1.2805 && p[1] <= 1.284) {
        if (p[0] < 103.8021 || p[1] > 1.2832) {
          interlaceRoadClips.push({ lon: +p[0].toFixed(5), lat: +p[1].toFixed(5), z: p[2] });
        }
      }
    }
  }

  // Build quad AABBs and sampled surface points (every <=2.5m along edges) in local meter coords
  const qMeta = quads.map((q) => {
    const r = q.ring;
    if (!Array.isArray(r) || r.length < 4) badQuads++;
    else {
      const f = r[0];
      const l = r[r.length - 1];
      if (Math.hypot((f[0] - l[0]) * M_PER_DEG_LON, (f[1] - l[1]) * M_PER_DEG_LAT, (f[2] ?? 0) - (l[2] ?? 0)) > 1e-3) {
        badQuads++;
      }
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const pts = [];
    for (let i = 0; i < r.length; i++) {
      const p = r[i];
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) badQuads++;
      const m = toMeters(p[0], p[1], p[2]);
      if (m[0] < minX) minX = m[0];
      if (m[0] > maxX) maxX = m[0];
      if (m[1] < minY) minY = m[1];
      if (m[1] > maxY) maxY = m[1];
      if (m[2] < minZ) minZ = m[2];
      if (m[2] > maxZ) maxZ = m[2];
      if (i > 0) {
        const prev = toMeters(r[i - 1][0], r[i - 1][1], r[i - 1][2]);
        const len = Math.hypot(m[0] - prev[0], m[1] - prev[1], m[2] - prev[2]);
        const steps = Math.max(1, Math.min(20, Math.ceil(len / 3.0)));
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          pts.push([
            prev[0] + (m[0] - prev[0]) * t,
            prev[1] + (m[1] - prev[1]) * t,
            prev[2] + (m[2] - prev[2]) * t,
          ]);
        }
      }
    }
    return { minX, maxX, minY, maxY, minZ, maxZ, pts, ring: r };
  });

  // 3D Connected-Component Grounding Audit via AABB overlap + surface proximity (2.5m)
  const grid = new Map();
  const cellM = 30;
  for (let i = 0; i < qMeta.length; i++) {
    const q = qMeta[i];
    for (let gx = Math.floor((q.minX - 2.5) / cellM); gx <= Math.floor((q.maxX + 2.5) / cellM); gx++) {
      for (let gy = Math.floor((q.minY - 2.5) / cellM); gy <= Math.floor((q.maxY + 2.5) / cellM); gy++) {
        const k = `${gx},${gy}`;
        let arr = grid.get(k);
        if (!arr) {
          arr = [];
          grid.set(k, arr);
        }
        arr.push(i);
      }
    }
  }

  const visited = new Uint8Array(qMeta.length);
  const floatingComponents = [];

  for (let i = 0; i < qMeta.length; i++) {
    if (visited[i]) continue;
    visited[i] = 1;
    const queue = [i];
    const comp = [i];
    let compMinZ = qMeta[i].minZ;
    let repPt = qMeta[i].ring[0];

    while (queue.length > 0) {
      const curIdx = queue.pop();
      const q = qMeta[curIdx];
      const candidates = new Set();
      for (let gx = Math.floor((q.minX - 2.5) / cellM); gx <= Math.floor((q.maxX + 2.5) / cellM); gx++) {
        for (let gy = Math.floor((q.minY - 2.5) / cellM); gy <= Math.floor((q.maxY + 2.5) / cellM); gy++) {
          const arr = grid.get(`${gx},${gy}`);
          if (arr) for (const j of arr) candidates.add(j);
        }
      }
      for (const j of candidates) {
        if (visited[j]) continue;
        const o = qMeta[j];
        if (
          o.minX > q.maxX + 2.5 || o.maxX < q.minX - 2.5 ||
          o.minY > q.maxY + 2.5 || o.maxY < q.minY - 2.5 ||
          o.minZ > q.maxZ + 2.5 || o.maxZ < q.minZ - 2.5
        ) {
          continue;
        }
        // Connect if sampled points touch within 3.0m OR boxes overlap horizontally & touch vertically (<=0.8m)
        const horizOverlap =
          o.minX <= q.maxX + 0.5 &&
          o.maxX >= q.minX - 0.5 &&
          o.minY <= q.maxY + 0.5 &&
          o.maxY >= q.minY - 0.5;
        const vertTouch = o.minZ <= q.maxZ + 0.8 && o.maxZ >= q.minZ - 0.8;
        let touch = horizOverlap && vertTouch;
        if (!touch) {
          for (const pa of q.pts) {
            for (const pb of o.pts) {
              if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) <= 3.0) {
                touch = true;
                break;
              }
            }
            if (touch) break;
          }
        }
        if (touch) {
          visited[j] = 1;
          queue.push(j);
          comp.push(j);
          if (o.minZ < compMinZ) {
            compMinZ = o.minZ;
            repPt = o.ring[0];
          }
        }
      }
    }

    // Allow elevated landmark components ONLY when physically seated atop a real building roof in sg-buildings.bin (e.g. Esplanade podium, HarbourFront T2 penthouse)
    if (compMinZ > 1.5 && !isSeatedOnRealBuildingRoof(repPt[0], repPt[1], compMinZ)) {
      floatingComponents.push({ count: comp.length, minZ: +compMinZ.toFixed(2), lon: repPt[0], lat: repPt[1] });
    }
  }

  // Open Rib Endpoint Anchoring Audit + Coplanar Z-fighting Audit
  const supertreeCenters = [
    [103.86394, 1.282, 48], [103.86352, 1.28238, 42], [103.86442, 1.28228, 40],
    [103.86375, 1.28152, 36], [103.86425, 1.28162, 38], [103.86328, 1.2819, 32],
    [103.86468, 1.28182, 34], [103.86396, 1.28258, 35], [103.86312, 1.28255, 28],
    [103.86485, 1.28248, 30], [103.86342, 1.2812, 28], [103.8645, 1.28125, 27],
    [103.86555, 1.28145, 32], [103.86592, 1.28175, 29], [103.86568, 1.28208, 27],
    [103.8624, 1.28145, 30], [103.86205, 1.28172, 28], [103.86258, 1.28192, 26],
  ];

  const floatingRibEnds = [];
  const coplanarZFight = [];

  for (let rIdx = 0; rIdx < ribs.length; rIdx++) {
    const path = ribs[rIdx].path;
    if (!path || path.length < 2) {
      floatingRibEnds.push({ rIdx, reason: 'empty' });
      continue;
    }
    const isClosed = dist3D(path[0], path[path.length - 1]) <= 0.5;

    if (!isClosed) {
      for (const endPt of [path[0], path[path.length - 1]]) {
        if ((endPt[2] ?? 0) <= 1.5) continue;
        // Check proximity to any quad segment or vertex within 2.5m (or 4.5m if OCBC skyway inside Supertree trunk)
        const em = toMeters(endPt[0], endPt[1], endPt[2]);
        let minD = Infinity;
        for (let gx = Math.floor((em[0] - 4) / cellM); gx <= Math.floor((em[0] + 4) / cellM); gx++) {
          for (let gy = Math.floor((em[1] - 4) / cellM); gy <= Math.floor((em[1] + 4) / cellM); gy++) {
            const arr = grid.get(`${gx},${gy}`);
            if (!arr) continue;
            for (const qIdx of arr) {
              const r = qMeta[qIdx].ring;
              for (let k = 1; k < r.length; k++) {
                const d = pointToSegDist3D(endPt, r[k - 1], r[k]);
                if (d < minD) minD = d;
              }
              // Check horizontal containment atop/inside solid landmark tier box
              const qm = qMeta[qIdx];
              if (
                em[0] >= qm.minX - 1 && em[0] <= qm.maxX + 1 &&
                em[1] >= qm.minY - 1 && em[1] <= qm.maxY + 1 &&
                em[2] >= qm.minZ - 1 && em[2] <= qm.maxZ + 2.5
              ) {
                minD = 0;
              }
            }
          }
        }
        // Check structural rib-to-rib join (e.g. Flyer axle onto A-frames, Coaster supports onto track loops)
        if (minD > 2.5) {
          for (let oIdx = 0; oIdx < ribs.length; oIdx++) {
            if (oIdx === rIdx) continue;
            const op = ribs[oIdx].path;
            for (let k = 1; k < op.length; k++) {
              const d = pointToSegDist3D(endPt, op[k - 1], op[k]);
              if (d < minD) minD = d;
            }
          }
        }
        const inSupertree = supertreeCenters.some(
          ([slon, slat, sh]) => dist2D(endPt, [slon, slat]) <= 4.5 && endPt[2] <= sh + 1,
        );
        if (minD > 2.5 && !inSupertree) {
          floatingRibEnds.push({ rIdx, minD: +minD.toFixed(2), pt: endPt });
        }
      }
    }

    // Check Gardens by the Bay / Indoor Stadium / Barrage ribs against exact coplanar < 0.12m overlap
    for (let k = 1; k < path.length - 1; k++) {
      const rp = path[k];
      if ((rp[2] ?? 0) <= 3.0) continue;
      const inGbtbOrIndoor =
        (rp[0] >= 103.8615 && rp[0] <= 103.8675 && rp[1] >= 1.2805 && rp[1] <= 1.2858) ||
        (dist2D(rp, [103.87425, 1.30071]) <= 80);
      if (!inGbtbOrIndoor) continue;

      const rm = toMeters(rp[0], rp[1], rp[2]);
      for (let gx = Math.floor((rm[0] - 2) / cellM); gx <= Math.floor((rm[0] + 2) / cellM); gx++) {
        for (let gy = Math.floor((rm[1] - 2) / cellM); gy <= Math.floor((rm[1] + 2) / cellM); gy++) {
          const arr = grid.get(`${gx},${gy}`);
          if (!arr) continue;
          for (const qIdx of arr) {
            for (const qpt of qMeta[qIdx].pts) {
              const d = Math.hypot(rm[0] - qpt[0], rm[1] - qpt[1], rm[2] - qpt[2]);
              if (d < 0.12) {
                coplanarZFight.push({ rIdx, k, d: +d.toFixed(3), pt: rp });
              }
            }
          }
        }
      }
    }
  }

  // Animator Audit across timestamps
  const isOnSgLand = buildLandChecker();
  const anim = createLandmarkAnimator();
  let badAnimPoints = 0;
  let cbdHighBeacons = 0;
  let badWaterStreams = 0;
  const barrageWaterOnLand = [];
  for (const t of [0, 15, 45]) {
    anim.update(t, 1.0);
    if (anim.pulses.length !== 121) badAnimPoints++;
    for (const p of anim.pulses) {
      if (!Number.isFinite(p.pos[0]) || !Number.isFinite(p.pos[1]) || !Number.isFinite(p.pos[2]) || (p.pos[0] === 0 && p.pos[1] === 0)) {
        badAnimPoints++;
      }
      if (p.pos[0] >= 103.84 && p.pos[0] <= 103.856 && p.pos[1] >= 1.275 && p.pos[1] <= 1.287 && p.pos[2] > 220) {
        cbdHighBeacons++;
      }
    }
    if (anim.waterStreams.length !== 22) badWaterStreams++;
    for (let wIdx = 0; wIdx < anim.waterStreams.length; wIdx++) {
      const ws = anim.waterStreams[wIdx];
      if (!ws.path || ws.path.length < 3) badWaterStreams++;
      if (wIdx >= 4 && ws.path) {
        for (const pt of ws.path) {
          if (isOnSgLand(pt[0], pt[1])) {
            barrageWaterOnLand.push({ wIdx, t, lon: +pt[0].toFixed(5), lat: +pt[1].toFixed(5) });
          }
        }
      }
    }
  }

  console.log(`\n=== 3. LANDMARKS.TS (${quads.length} quads, ${ribs.length} ribs, ${anim.pulses.length} pulses) ===`);
  assertZero('landmarks.badQuads', badQuads);
  assertZero('landmarks.floatingComponents', floatingComponents.length, floatingComponents);
  assertZero('landmarks.floatingRibEnds', floatingRibEnds.length, floatingRibEnds);
  assertZero('landmarks.coplanarZFight', coplanarZFight.length, coplanarZFight);
  assertZero('landmarks.badAnimPoints', badAnimPoints);
  assertZero('landmarks.cbdHighBeacons', cbdHighBeacons);
  assertZero('landmarks.badWaterStreams', badWaterStreams);
  assertZero('landmarks.barrageWaterOnLand', barrageWaterOnLand.length, barrageWaterOnLand);
  assertZero('landmarks.interlaceRoadClip', interlaceRoadClips.length, interlaceRoadClips);
}

// --- CHECK 4: SG-NATURE.JSON ---
function auditNature() {
  const nat = JSON.parse(readFileSync(resolve(DATA_DIR, 'sg-nature.json'), 'utf8'));
  const hexes = nat.bioHexes || [];
  let badRings = 0;
  let landmarkOverlap = 0;

  for (const h of hexes) {
    const r = h.r;
    if (!Array.isArray(r) || r.length < 4) {
      badRings++;
      continue;
    }
    let cx = 0;
    let cy = 0;
    for (const p of r) {
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) badRings++;
      cx += p[0];
      cy += p[1];
    }
    cx /= r.length;
    cy /= r.length;

    const inGbtb = cx > 103.8625 && cx < 103.8670 && cy > 1.2810 && cy < 1.2852;
    const inInterlace = cx >= 103.8015 && cx <= 103.8048 && cy >= 1.281 && cy <= 1.2837;
    if (inGbtb || inInterlace) landmarkOverlap++;
  }

  console.log(`\n=== 4. SG-NATURE.JSON (${hexes.length} Bio-Hex polyhexes) ===`);
  assertZero('nature.badRings', badRings);
  assertZero('nature.landmarkOverlap', landmarkOverlap);
}

// --- CHECK 5: CHANGI FLIGHTS ---
function auditChangiFlights() {
  const flights = createChangiFlightSystem();
  let badPlanes = 0;
  let badShadows = 0;
  for (const t of [0, 24, 48, 72]) {
    flights.update(t, 1.0);
    if (flights.planes.length !== 18) badPlanes++;
    if (flights.shadows.length !== 6) badShadows++;
    for (const q of flights.planes) {
      if (!q.ring || q.ring.length < 4) badPlanes++;
      for (const p of q.ring) {
        if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) badPlanes++;
      }
    }
    for (const s of flights.shadows) {
      if (!s.ring || s.ring.length < 4) badShadows++;
      for (const p of s.ring) {
        if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || (p[2] ?? 0) > 0.5) badShadows++;
      }
    }
  }
  console.log(`\n=== 5. CHANGI FLIGHTS (${flights.planes.length} quads, ${flights.shadows.length} shadows) ===`);
  assertZero('changi.badPlanes', badPlanes);
  assertZero('changi.badShadows', badShadows);
}

const isSeatedOnRealBuildingRoof = auditBuildings();
auditHighways3D();
auditLandmarks(isSeatedOnRealBuildingRoof);
auditNature();
auditChangiFlights();

console.log('\n========================================');
if (failures.length > 0) {
  console.error(`AUDIT FAILED: ${failures.length} check(s) found defects.`);
  process.exit(1);
}
console.log('AUDIT PASSED: 0 DEFECTS ACROSS ALL 5 3D PIPELINES!');
