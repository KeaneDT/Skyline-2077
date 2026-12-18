import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const COUNTRY_URL =
  'https://raw.githubusercontent.com/yinshanyang/singapore/master/maps/0-country.geojson';
const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';

// Tight Singapore territory bounds (excludes Malaysia & Indonesia)
const SG_BBOX = [103.59, 1.15, 104.1, 1.478];
const MAGIC_SG3D = 0x53473344; // 'SG3D'

// Surgical exclusion circles around iconic landmarks replaced by bespoke 3D models
const LANDMARK_EXCLUSIONS = [
  [103.86025, 1.28269, 54],  // MBS Tower 1
  [103.86067, 1.28366, 54],  // MBS Tower 2
  [103.86101, 1.28457, 56],  // MBS Tower 3
  [103.85923, 1.28614, 62],  // ArtScience Museum
  [103.86313, 1.28941, 88],  // Singapore Flyer
  [103.86475, 1.28460, 102], // Flower Dome
  [103.86600, 1.28390, 82],  // Cloud Forest
  [103.86394, 1.28195, 125], // Supertree Grove
  [103.86570, 1.28175, 48],  // East Supertree Grove
  [103.86235, 1.28170, 48],  // West Supertree Grove
  [103.87434, 1.30449, 165], // National Stadium
  [103.98967, 1.36022, 90],  // Jewel Changi Airport (preserves 81m Control Tower)
  [103.82396, 1.25518, 44],  // USS Far Far Away Castle
  [103.82312, 1.25322, 56],  // USS Ancient Egypt / Revenge of the Mummy
  [103.82349, 1.25420, 29],  // USS Jurassic Park Discovery Center
  [103.82254, 1.25387, 24],  // USS Battlestar Galactica Station
  [103.82165, 1.25575, 18],  // USS Universal Globe Fountain Plaza
  [103.87030, 1.28040, 130], // Marina Barrage Visitor Centre & Green Roof
  [103.87220, 1.28130, 115], // Marina Barrage Crest Gates
  [103.87425, 1.30071, 88],  // Singapore Indoor Stadium
  [103.81932, 1.27120, 18],  // Mount Faber Cable Car Receiving Terminal pad
];

function upgradeLandmarkBuildingHeight(lon, lat, ring, height) {
  if (height > 6) return height;
  if (lon < 103.8206 || lon > 103.8248 || lat < 1.2528 || lat > 1.2565) {
    return height;
  }
  // Transformers / Sci-Fi City
  if (lon <= 103.8218 && lat >= 1.2534 && lat <= 1.2543) return 22;
  // Hollywood / Pantages Theater
  if (lon >= 103.8218 && lon <= 103.8231 && lat >= 1.2556) return 18;
  // New York Soundstages & Streetscape
  if (lon >= 103.8210 && lon <= 103.8222 && lat >= 1.2543 && lat < 1.2556) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const spanM = Math.max((maxX - minX) * 111320, (maxY - minY) * 110574);
    return spanM > 45 ? 17 : 13;
  }
  // Minion Land / Illumination
  if (lon >= 103.8228 && lon <= 103.8237 && lat >= 1.2552) return 15;
  // WaterWorld / Lost World
  if (lon >= 103.8236 && lat >= 1.2532 && lat <= 1.2551) return 15;
  return 11;
}

function isExcludedLandmark(lon, lat, height = 0) {
  for (const [cx, cy, radM] of LANDMARK_EXCLUSIONS) {
    const dx = (lon - cx) * 111320;
    const dy = (lat - cy) * 110574;
    if (dx * dx + dy * dy <= radM * radM) return true;
  }
  // Exclude all broken h=0 OSM footprints across The Interlace complex so custom 31-bar mesh owns site cleanly
  if (lon >= 103.8015 && lon <= 103.8048 && lat >= 1.281 && lat <= 1.2837) {
    return true;
  }
  // Exclude raw OSM SkyPark / upper MBS deck (h >= 180) while keeping Shoppes podium
  if (height >= 180) {
    const dx = (lon - 103.86067) * 111320;
    const dy = (lat - 1.28366) * 110574;
    if (dx * dx + dy * dy <= 160 * 160) return true;
  }
  // Exclude Esplanade twin raw 35m cylinders ONLY while preserving intact 13m podium
  if (height >= 25) {
    for (const [ex, ey] of [
      [103.85554, 1.29021],
      [103.85519, 1.28935],
    ]) {
      const dx = (lon - ex) * 111320;
      const dy = (lat - ey) * 110574;
      if (dx * dx + dy * dy <= 58 * 58) return true;
    }
  }
  return false;
}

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

function sqSegDist(p, p1, p2) {
  let x = p1[0];
  let y = p1[1];
  let dx = p2[0] - x;
  let dy = p2[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = p2[0];
      y = p2[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p[0] - x;
  dy = p[1] - y;
  return dx * dx + dy * dy;
}

function simplifyDPStep(points, first, last, sqTolerance, simplified) {
  let maxSqDist = sqTolerance;
  let index = -1;
  for (let i = first + 1; i < last; i++) {
    const sqDist = sqSegDist(points[i], points[first], points[last]);
    if (sqDist > maxSqDist) {
      index = i;
      maxSqDist = sqDist;
    }
  }
  if (index !== -1) {
    if (index - first > 1)
      simplifyDPStep(points, first, index, sqTolerance, simplified);
    simplified.push(points[index]);
    if (last - index > 1)
      simplifyDPStep(points, index, last, sqTolerance, simplified);
  }
}

function simplifyRing(ring, tolerance) {
  if (ring.length <= 5) {
    return ring.map(([lon, lat]) => [
      Number(lon.toFixed(4)),
      Number(lat.toFixed(4)),
    ]);
  }
  const sqTolerance = tolerance * tolerance;
  const last = ring.length - 1;
  const simplified = [ring[0]];
  simplifyDPStep(ring, 0, last, sqTolerance, simplified);
  simplified.push(ring[last]);
  const rounded = simplified.map(([lon, lat]) => [
    Number(lon.toFixed(4)),
    Number(lat.toFixed(4)),
  ]);
  if (rounded.length < 4) {
    return ring
      .slice(0, 4)
      .map(([lon, lat]) => [Number(lon.toFixed(4)), Number(lat.toFixed(4))]);
  }
  const first = rounded[0];
  const tail = rounded[rounded.length - 1];
  if (first[0] !== tail[0] || first[1] !== tail[1]) {
    rounded.push([first[0], first[1]]);
  }
  return rounded;
}

function simplifyGeometry(geometry, tolerance) {
  if (geometry.type === 'Polygon') {
    return {
      type: 'Polygon',
      coordinates: geometry.coordinates.map((ring) =>
        simplifyRing(ring, tolerance),
      ),
    };
  }
  if (geometry.type === 'MultiPolygon') {
    return {
      type: 'MultiPolygon',
      coordinates: geometry.coordinates.map((poly) =>
        poly.map((ring) => simplifyRing(ring, tolerance)),
      ),
    };
  }
  return geometry;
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

function buildCountryChecker(countryGeoJson) {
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
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const [x, y] of rings[0]) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
      polys.push({ rings, bbox: [minX, minY, maxX, maxY] });
    }
  }

  const contains = (lon, lat) => {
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
  return (lon, lat) =>
    contains(lon, lat) ||
    contains(lon + eps, lat) ||
    contains(lon - eps, lat) ||
    contains(lon, lat + eps) ||
    contains(lon, lat - eps);
}

function ringCentroid(ring) {
  if (!ring || ring.length === 0) return null;
  let sx = 0;
  let sy = 0;
  const count = Math.max(1, ring.length - 1);
  for (let i = 0; i < count; i++) {
    sx += ring[i][0];
    sy += ring[i][1];
  }
  return [sx / count, sy / count];
}

function ringAreaM2(ring) {
  if (!ring || ring.length < 4) return 0;
  const latScale = 110574;
  const lonScale = 111320 * Math.cos((ring[0][1] * Math.PI) / 180);
  let area2 = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const x0 = ring[i][0] * lonScale;
    const y0 = ring[i][1] * latScale;
    const x1 = ring[i + 1][0] * lonScale;
    const y1 = ring[i + 1][1] * latScale;
    area2 += x0 * y1 - x1 * y0;
  }
  return Math.abs(area2) * 0.5;
}

function cleanAndNormalizeRing(rawRing) {
  if (!rawRing || rawRing.length < 4) return null;

  // Deduplicate consecutive identical points
  const deduped = [rawRing[0]];
  for (let i = 1; i < rawRing.length; i++) {
    const prev = deduped[deduped.length - 1];
    const cur = rawRing[i];
    if (
      Math.abs(cur[0] - prev[0]) > 1e-7 ||
      Math.abs(cur[1] - prev[1]) > 1e-7
    ) {
      deduped.push(cur);
    }
  }

  // Ensure closed ring with >= 4 vertices
  const first = deduped[0];
  const last = deduped[deduped.length - 1];
  if (
    Math.abs(first[0] - last[0]) > 1e-7 ||
    Math.abs(first[1] - last[1]) > 1e-7
  ) {
    deduped.push([first[0], first[1]]);
  }
  if (deduped.length < 4) return null;

  // Enforce counter-clockwise (CCW) winding so deck.gl normals point outward
  let signedArea2 = 0;
  for (let i = 0; i < deduped.length - 1; i++) {
    const [x0, y0] = deduped[i];
    const [x1, y1] = deduped[i + 1];
    signedArea2 += x0 * y1 - x1 * y0;
  }
  if (Math.abs(signedArea2) < 1e-13) return null;
  if (signedArea2 < 0) {
    deduped.reverse();
  }

  return deduped;
}

function extractOuterRings(geojson) {
  const holes = [];
  for (const feat of geojson.features) {
    const geom = feat.geometry;
    if (geom.type === 'Polygon' && geom.coordinates[0]?.length >= 4) {
      holes.push(geom.coordinates[0]);
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        if (poly[0]?.length >= 4) {
          holes.push(poly[0]);
        }
      }
    }
  }
  return holes;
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

async function main() {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const dataDir = resolve(__dirname, '../public/data');
  const obsoleteTilesDir = resolve(__dirname, '../public/tiles');
  await mkdir(dataDir, { recursive: true });

  console.log('1/4 Fetching Singapore national coastline...');
  const countryRes = await fetch(COUNTRY_URL);
  if (!countryRes.ok) {
    throw new Error(`Country fetch failed (${countryRes.status})`);
  }
  const rawCountry = await countryRes.json();

  const simplifiedFeatures = rawCountry.features.map((f) => ({
    type: 'Feature',
    properties: { name: 'SINGAPORE' },
    geometry: simplifyGeometry(f.geometry, 0.00018),
  }));
  const coastlineGeoJson = {
    type: 'FeatureCollection',
    features: simplifiedFeatures,
  };
  const coastlineStr = JSON.stringify(coastlineGeoJson);
  await writeFile(resolve(dataDir, 'sg-coastline.geojson'), coastlineStr, 'utf8');

  const sgHoles = extractOuterRings(coastlineGeoJson);
  const maskGeoJson = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [90, -10],
              [120, -10],
              [120, 15],
              [90, 15],
              [90, -10],
            ],
            ...sgHoles,
          ],
        },
      },
    ],
  };
  const maskStr = JSON.stringify(maskGeoJson);
  await writeFile(resolve(dataDir, 'sg-outside-mask.geojson'), maskStr, 'utf8');
  console.log(
    `    Saved coastline (${(coastlineStr.length / 1024).toFixed(1)} KB) & outside mask (${(maskStr.length / 1024).toFixed(1)} KB).`,
  );

  console.log('2/4 Fetching OpenFreeMap TileJSON & z14 Singapore buildings...');
  const tjRes = await fetch(TILEJSON_URL);
  if (!tjRes.ok) throw new Error(`TileJSON fetch failed (${tjRes.status})`);
  const tj = await tjRes.json();
  const tileUrlTemplate = tj.tiles[0];

  const [minLon, minLat, maxLon, maxLat] = SG_BBOX;
  const xMin14 = lon2tile(minLon, 14);
  const xMax14 = lon2tile(maxLon, 14);
  const yMin14 = lat2tile(maxLat, 14);
  const yMax14 = lat2tile(minLat, 14);

  const coords14 = [];
  for (let x = xMin14; x <= xMax14; x++) {
    for (let y = yMin14; y <= yMax14; y++) {
      coords14.push({ x, y });
    }
  }

  const isInsideSg = buildCountryChecker(rawCountry);
  const rawBuildings = [];
  const seenBuildings = new Set();
  let dedupedCount = 0;
  let droppedNeedleCount = 0;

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
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      buf = gunzipSync(buf);
    }

    const vt = new VectorTile(new PbfReader(new Uint8Array(buf)));
    const layer = vt.layers.building;
    if (!layer) return;

    for (let i = 0; i < layer.length; i++) {
      const feat = layer.feature(i);
      const props = feat.properties;
      if (props.hide_3d === true || props.hide_3d === 1) continue;

      const gj = feat.toGeoJSON(x, y, 14);
      const rawH =
        typeof props.render_height === 'number' && props.render_height > 0
          ? Math.round(props.render_height)
          : 12;
      const height = Math.max(4, Math.min(310, rawH));
      if (typeof props.render_min_height === 'number' && props.render_min_height >= height) {
        continue; // Skip inverted OSM min_height >= height (prevents 1m floating pancakes)
      }
      const rawB =
        typeof props.render_min_height === 'number' &&
        props.render_min_height > 0
          ? Math.round(props.render_min_height)
          : 0;
      const base = Math.max(0, Math.min(height - 1, rawB));
      if (base > 0 && height - base < 2) continue;

      const polyRings =
        gj.geometry.type === 'Polygon'
          ? [gj.geometry.coordinates[0]]
          : gj.geometry.type === 'MultiPolygon'
            ? gj.geometry.coordinates.map((p) => p[0])
            : [];

      for (const rawRing of polyRings) {
        const ring = cleanAndNormalizeRing(rawRing);
        if (!ring) continue;
        const center = ringCentroid(ring);
        if (!center || !isInsideSg(center[0], center[1])) continue;
        if (isExcludedLandmark(center[0], center[1], height)) continue;
        const areaM2 = ringAreaM2(
          ring.map(([lon, lat]) => [Math.fround(lon), Math.fround(lat)]),
        );
        const finalHeight = upgradeLandmarkBuildingHeight(center[0], center[1], ring, height);
        if (areaM2 < 12.5 && finalHeight > 30) {
          droppedNeedleCount++;
          continue;
        }
        const finalBase = Math.min(base, finalHeight - 1);
        if (finalBase > 0 && finalHeight - finalBase < 2) continue;

        const dedupeKey = `${Math.round(center[0] * 25000)},${Math.round(center[1] * 25000)},${finalHeight},${finalBase}`;
        if (seenBuildings.has(dedupeKey)) {
          dedupedCount++;
          continue;
        }
        seenBuildings.add(dedupeKey);

        rawBuildings.push({
          ring,
          height: finalHeight,
          base: finalBase,
          areaM2,
          cx: center[0],
          cy: center[1],
        });
      }
    }
  });

  // Iterative orphan sanitizer until fixed point (catches multi-tier chains of ungrounded slabs)
  let current = rawBuildings;
  let groundedCount = 0;
  let droppedSliverCount = 0;

  for (let pass = 0; pass < 6; pass++) {
    const bGrid = new Map();
    for (let i = 0; i < current.length; i++) {
      const b = current[i];
      const gk = `${Math.floor(b.cx * 2000)},${Math.floor(b.cy * 2000)}`;
      let arr = bGrid.get(gk);
      if (!arr) {
        arr = [];
        bGrid.set(gk, arr);
      }
      arr.push(i);
    }

    const next = [];
    let changed = false;
    for (let i = 0; i < current.length; i++) {
      const b = current[i];
      if (b.base === 0) {
        next.push(b);
        continue;
      }

      const gx = Math.floor(b.cx * 2000);
      const gy = Math.floor(b.cy * 2000);
      let supported = false;
      for (let dx = -1; dx <= 1 && !supported; dx++) {
        for (let dy = -1; dy <= 1 && !supported; dy++) {
          const bucket = bGrid.get(`${gx + dx},${gy + dy}`);
          if (!bucket) continue;
          for (const j of bucket) {
            if (j === i) continue;
            const o = current[j];
            if (o.base < b.base && o.height >= b.base - 6) {
              const distM = Math.hypot((o.cx - b.cx) * 111320, (o.cy - b.cy) * 110574);
              if (distM < 45) {
                supported = true;
                break;
              }
            }
          }
        }
      }

      if (supported) {
        next.push(b);
      } else if (b.base > 25 && b.height - b.base < 12) {
        droppedSliverCount++;
        changed = true;
      } else {
        next.push({ ...b, base: 0 });
        groundedCount++;
        changed = true;
      }
    }
    current = next;
    if (!changed) break;
  }

  // Suburban OSM Height-Typo Sanitizer (catches implausible supertall spikes in low-rise neighborhoods)
  let clampedSpikeCount = 0;
  const spikeGrid = new Map();
  for (let i = 0; i < current.length; i++) {
    const b = current[i];
    const gk = `${Math.floor(b.cx / 0.0018)},${Math.floor(b.cy / 0.0018)}`;
    let arr = spikeGrid.get(gk);
    if (!arr) {
      arr = [];
      spikeGrid.set(gk, arr);
    }
    arr.push(i);
  }
  for (let i = 0; i < current.length; i++) {
    const b = current[i];
    if (b.height < 120 || b.areaM2 >= 700 || b.cy <= 1.29) continue;
    const gx = Math.floor(b.cx / 0.0018);
    const gy = Math.floor(b.cy / 0.0018);
    const nbrHeights = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = spikeGrid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j === i) continue;
          const o = current[j];
          const d = Math.hypot((o.cx - b.cx) * 111320, (o.cy - b.cy) * 110574);
          if (d <= 180) nbrHeights.push(o.height);
        }
      }
    }
    if (nbrHeights.length >= 6) {
      nbrHeights.sort((a, z) => a - z);
      const medNbr = nbrHeights[Math.floor(nbrHeights.length / 2)];
      const maxNbr = nbrHeights[nbrHeights.length - 1];
      if (medNbr <= 16 && maxNbr < 60) {
        const safeH = Math.max(8, Math.round(medNbr * 2));
        console.log(
          `    [Spike Sanitizer] Clamped (${b.cx.toFixed(5)}, ${b.cy.toFixed(5)}) ${b.height}m -> ${safeH}m (area=${Math.round(b.areaM2)}m2, medNbr=${medNbr}m, maxNbr=${maxNbr}m)`,
        );
        b.height = safeH;
        b.base = Math.min(b.base, Math.max(0, safeH - 2));
        clampedSpikeCount++;
      }
    }
  }

  // Final Float32-exact + 2.5m proximity dedupe so 0 duplicate polygons reach SG3D
  const buildings = [];
  const finalSeen = new Set();
  const dedupeGrid = new Map();
  let totalVertexCount = 0;
  for (const b of current) {
    // Recompute centroid using exact Float32 stored values to prevent rounding boundary drift
    let fcx = 0;
    let fcy = 0;
    const fn = Math.max(1, b.ring.length - 1);
    for (let k = 0; k < fn; k++) {
      fcx += Math.fround(b.ring[k][0]);
      fcy += Math.fround(b.ring[k][1]);
    }
    fcx /= fn;
    fcy /= fn;

    const fKey = `${Math.round(fcx * 40000)},${Math.round(fcy * 40000)},${b.height},${b.base}`;
    if (finalSeen.has(fKey)) {
      dedupedCount++;
      continue;
    }

    const dgx = Math.floor(fcx * 20000);
    const dgy = Math.floor(fcy * 20000);
    let nearDupe = false;
    for (let dx = -1; dx <= 1 && !nearDupe; dx++) {
      for (let dy = -1; dy <= 1 && !nearDupe; dy++) {
        const bucket = dedupeGrid.get(`${dgx + dx},${dgy + dy}`);
        if (!bucket) continue;
        for (const o of bucket) {
          if (
            o.height === b.height &&
            o.base === b.base &&
            Math.hypot((o.cx - fcx) * 111320, (o.cy - fcy) * 110574) < 3.0
          ) {
            nearDupe = true;
            break;
          }
        }
      }
    }
    if (nearDupe) {
      dedupedCount++;
      continue;
    }

    finalSeen.add(fKey);
    const gk = `${dgx},${dgy}`;
    let arr = dedupeGrid.get(gk);
    if (!arr) {
      arr = [];
      dedupeGrid.set(gk, arr);
    }
    arr.push({ cx: fcx, cy: fcy, height: b.height, base: b.base });
    buildings.push(b);
    totalVertexCount += b.ring.length;
  }

  console.log(
    `    Sanitized buildings: deduped=${dedupedCount}, groundedOrphans=${groundedCount}, droppedFloatingSlivers=${droppedSliverCount}, droppedNeedles=${droppedNeedleCount}, clampedSpikes=${clampedSpikeCount}`,
  );

  const polygonCount = buildings.length;
  console.log(
    `3/4 Packing ${polygonCount.toLocaleString()} polygons (${totalVertexCount.toLocaleString()} vertices) into binary SG3D...`,
  );

  // Layout (little-endian):
  // [0..16): Uint32[4] = [MAGIC_SG3D, version=1, polygonCount, totalVertexCount]
  // startIndices: Uint32Array(polygonCount + 1)
  // heights: Uint16Array(polygonCount)
  // bases: Uint16Array(polygonCount)
  // (+ optional 2-byte pad if (heights.byteLength + bases.byteLength) % 4 !== 0)
  // coords: Float32Array(totalVertexCount * 2)
  const headerBytes = 16;
  const startIndicesBytes = (polygonCount + 1) * 4;
  const heightsBytes = polygonCount * 2;
  const basesBytes = polygonCount * 2;
  const coordsOffsetRaw = headerBytes + startIndicesBytes + heightsBytes + basesBytes;
  const coordsOffset = (coordsOffsetRaw + 3) & ~3;
  const coordsBytes = totalVertexCount * 2 * 4;
  const totalBytes = coordsOffset + coordsBytes;

  const out = new ArrayBuffer(totalBytes);
  const header = new Uint32Array(out, 0, 4);
  header[0] = MAGIC_SG3D;
  header[1] = 1;
  header[2] = polygonCount;
  header[3] = totalVertexCount;

  const startIndices = new Uint32Array(out, headerBytes, polygonCount + 1);
  const heights = new Uint16Array(out, headerBytes + startIndicesBytes, polygonCount);
  const bases = new Uint16Array(
    out,
    headerBytes + startIndicesBytes + heightsBytes,
    polygonCount,
  );
  const coords = new Float32Array(out, coordsOffset, totalVertexCount * 2);

  let vCursor = 0;
  for (let i = 0; i < polygonCount; i++) {
    const bld = buildings[i];
    startIndices[i] = vCursor;
    heights[i] = bld.height;
    bases[i] = bld.base;
    for (let j = 0; j < bld.ring.length; j++) {
      const [lon, lat] = bld.ring[j];
      coords[vCursor * 2] = lon;
      coords[vCursor * 2 + 1] = lat;
      vCursor++;
    }
  }
  startIndices[polygonCount] = vCursor;

  const binPath = resolve(dataDir, 'sg-buildings.bin');
  await writeFile(binPath, Buffer.from(out));
  await rm(obsoleteTilesDir, { recursive: true, force: true });

  console.log(
    `4/4 Done! Wrote sg-buildings.bin (${(totalBytes / (1024 * 1024)).toFixed(
      2,
    )} MB) and removed obsolete public/tiles directory.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
