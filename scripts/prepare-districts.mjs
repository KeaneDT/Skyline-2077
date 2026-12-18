import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_URL =
  'https://raw.githubusercontent.com/yinshanyang/singapore/master/maps/2-planning-area.geojson';

const REGION_COLORS = {
  CENTRAL: '#ffcf56',
  EAST: '#4dff88',
  WEST: '#ff4f9a',
  NORTH: '#33d6ff',
  'NORTH-EAST': '#a86bff',
};

// Complete mapping of Singapore's 55 URA Planning Areas -> Region + Cyberpunk 2077 alias
const DISTRICT_META = {
  // CENTRAL REGION
  BISHAN: { region: 'CENTRAL', alias: 'MIDTOWN NEXUS' },
  'BUKIT MERAH': { region: 'CENTRAL', alias: 'REDHILL SPRAWL' },
  'BUKIT TIMAH': { region: 'CENTRAL', alias: 'HIGHLAND ENCLAVE' },
  'DOWNTOWN CORE': { region: 'CENTRAL', alias: 'CORPO BAY' },
  GEYLANG: { region: 'CENTRAL', alias: 'NEON MARKET' },
  KALLANG: { region: 'CENTRAL', alias: 'BASIN SECTOR' },
  'MARINA EAST': { region: 'CENTRAL', alias: 'EAST PIER' },
  'MARINA SOUTH': { region: 'CENTRAL', alias: 'BAYSIDE ARCOLOGY' },
  'MARINE PARADE': { region: 'CENTRAL', alias: 'COASTLINE RUN' },
  MUSEUM: { region: 'CENTRAL', alias: 'ARCHIVE PLAZA' },
  NEWTON: { region: 'CENTRAL', alias: 'APEX JUNCTION' },
  NOVENA: { region: 'CENTRAL', alias: 'MEDTECH WARD' },
  ORCHARD: { region: 'CENTRAL', alias: 'NEON STRIP' },
  OUTRAM: { region: 'CENTRAL', alias: 'OLD GRID' },
  QUEENSTOWN: { region: 'CENTRAL', alias: 'BIOPOLIS RIDGE' },
  'RIVER VALLEY': { region: 'CENTRAL', alias: 'CANAL DISTRICT' },
  ROCHOR: { region: 'CENTRAL', alias: 'CIRCUIT BAZAAR' },
  'SINGAPORE RIVER': { region: 'CENTRAL', alias: 'QUAY CORRIDOR' },
  'SOUTHERN ISLANDS': { region: 'CENTRAL', alias: 'SENTOSA // BLACKSITE' },
  STRAITSVIEW: { region: 'CENTRAL', alias: 'DEEPWATER DOCK' },
  'STRAITS VIEW': { region: 'CENTRAL', alias: 'DEEPWATER DOCK' },
  TANGLIN: { region: 'CENTRAL', alias: 'EMBASSY ROW' },
  'TOA PAYOH': { region: 'CENTRAL', alias: 'HERITAGE STACK' },

  // EAST REGION
  BEDOK: { region: 'EAST', alias: 'EASTERN HAB' },
  CHANGI: { region: 'EAST', alias: 'AERO NEXUS' },
  'CHANGI BAY': { region: 'EAST', alias: 'ORBITAL APPROACH' },
  'PASIR RIS': { region: 'EAST', alias: 'CORAL SHORE' },
  'PAYA LEBAR': { region: 'EAST', alias: 'AIRBASE ZERO' },
  TAMPINES: { region: 'EAST', alias: 'EASTGATE CITADEL' },

  // NORTH REGION
  'CENTRAL WATER CATCHMENT': { region: 'NORTH', alias: 'HYDRO RESERVE' },
  'LIM CHU KANG': { region: 'NORTH', alias: 'OUTLAND FARMS' },
  MANDAI: { region: 'NORTH', alias: 'BIOME DOME' },
  SEMBAWANG: { region: 'NORTH', alias: 'NORTHERN SHIPYARD' },
  SIMPANG: { region: 'NORTH', alias: 'UNZONING DELTA' },
  'SUNGEI KADUT': { region: 'NORTH', alias: 'FOUNDRY BELT' },
  WOODLANDS: { region: 'NORTH', alias: 'CAUSEWAY GATE' },
  YISHUN: { region: 'NORTH', alias: 'SECTOR 76' },

  // NORTH-EAST REGION
  'ANG MO KIO': { region: 'NORTH-EAST', alias: 'FOUNDRY RIDGE' },
  HOUGANG: { region: 'NORTH-EAST', alias: 'NEON HEARTLAND' },
  'NORTH-EASTERN ISLANDS': { region: 'NORTH-EAST', alias: 'OUTER ATOLL' },
  PUNGGOL: { region: 'NORTH-EAST', alias: 'WATERWAY GRID' },
  SELETAR: { region: 'NORTH-EAST', alias: 'SKYPORT SECTOR' },
  SENGKANG: { region: 'NORTH-EAST', alias: 'SKYLINE TOWERS' },
  SERANGOON: { region: 'NORTH-EAST', alias: 'CROSSLINK HUB' },

  // WEST REGION
  BOONLAY: { region: 'WEST', alias: 'HEAVY TECH' },
  'BOON LAY': { region: 'WEST', alias: 'HEAVY TECH' },
  'BUKIT BATOK': { region: 'WEST', alias: 'GRANITE QUARRY' },
  'BUKIT PANJANG': { region: 'WEST', alias: 'WEST RIDGE' },
  'CHOA CHU KANG': { region: 'WEST', alias: 'NORTHWEST STACK' },
  CLEMENTI: { region: 'WEST', alias: 'ACADEME NODE' },
  'JURONG EAST': { region: 'WEST', alias: 'WESTGATE INDUSTRIAL' },
  'JURONG WEST': { region: 'WEST', alias: 'MEGACORP WEST' },
  PIONEER: { region: 'WEST', alias: 'REACTOR YARDS' },
  TENGAH: { region: 'WEST', alias: 'SOLAR ARCOLOGY' },
  TUAS: { region: 'WEST', alias: 'BADLANDS PORT' },
  'WESTERN ISLANDS': { region: 'WEST', alias: 'REFINERY SPRAWL' },
  'WESTERN WATER CATCHMENT': { region: 'WEST', alias: 'RESTRICTED RANGE' },
};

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
    if (index - first > 1) {
      simplifyDPStep(points, first, index, sqTolerance, simplified);
    }
    simplified.push(points[index]);
    if (last - index > 1) {
      simplifyDPStep(points, index, last, sqTolerance, simplified);
    }
  }
}

function simplifyRing(ring, tolerance) {
  if (ring.length <= 5) return ring;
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
    return ring.slice(0, 4).map(([lon, lat]) => [
      Number(lon.toFixed(4)),
      Number(lat.toFixed(4)),
    ]);
  }
  return rounded;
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
  if (Math.abs(twiceArea) < 1e-10) {
    const mid = ring[Math.floor(ring.length / 2)] || [103.82, 1.35];
    return { area: 0, centroid: mid };
  }
  return {
    area: Math.abs(twiceArea) / 2,
    centroid: [
      Number((cx / (3 * twiceArea)).toFixed(5)),
      Number((cy / (3 * twiceArea)).toFixed(5)),
    ],
  };
}

function simplifyGeometry(geometry, tolerance) {
  if (geometry.type === 'Polygon') {
    return {
      type: 'Polygon',
      coordinates: geometry.coordinates.map((ring) => simplifyRing(ring, tolerance)),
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

function largestPolygonCentroid(geometry) {
  const rings =
    geometry.type === 'Polygon'
      ? [geometry.coordinates[0]]
      : geometry.type === 'MultiPolygon'
        ? geometry.coordinates.map((poly) => poly[0])
        : [];

  let best = { area: -1, centroid: [103.82, 1.35] };
  for (const ring of rings) {
    if (!ring || ring.length === 0) continue;
    const res = ringAreaAndCentroid(ring);
    if (res.area > best.area) {
      best = res;
    }
  }
  return best.centroid;
}

async function main() {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const outDir = resolve(__dirname, '../public/data');
  await mkdir(outDir, { recursive: true });

  console.log(`Fetching URA Planning Areas from ${SOURCE_URL}...`);
  const res = await fetch(SOURCE_URL);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching planning area GeoJSON`);
  }
  const raw = await res.json();

  const tolerance = 0.00038;
  const areaFeatures = [];
  const labelFeatures = [];
  const unmapped = [];

  for (const feature of raw.features) {
    const rawName = String(feature.properties?.name ?? 'UNKNOWN').trim().toUpperCase();
    const meta = DISTRICT_META[rawName];
    if (!meta) {
      unmapped.push(rawName);
    }
    const region = meta?.region ?? 'CENTRAL';
    const regionColor = REGION_COLORS[region] ?? '#33d6ff';
    const alias = meta?.alias ?? `${rawName} SECTOR`;

    const simplifiedGeom = simplifyGeometry(feature.geometry, tolerance);
    const centroid = largestPolygonCentroid(simplifiedGeom);

    areaFeatures.push({
      type: 'Feature',
      properties: {
        name: rawName,
        region,
        regionColor,
        alias,
      },
      geometry: simplifiedGeom,
    });

    labelFeatures.push({
      type: 'Feature',
      properties: {
        name: rawName,
        region,
        regionColor,
        alias,
      },
      geometry: {
        type: 'Point',
        coordinates: centroid,
      },
    });
  }

  if (unmapped.length > 0) {
    console.warn('Warning: unmapped planning areas:', unmapped.join(', '));
  }

  const areasOut = resolve(outDir, 'sg-planning-areas.geojson');
  const labelsOut = resolve(outDir, 'sg-district-labels.geojson');

  const areasJson = JSON.stringify({
    type: 'FeatureCollection',
    features: areaFeatures,
  });
  const labelsJson = JSON.stringify({
    type: 'FeatureCollection',
    features: labelFeatures,
  });

  await writeFile(areasOut, areasJson, 'utf8');
  await writeFile(labelsOut, labelsJson, 'utf8');

  console.log(
    `Generated ${areaFeatures.length} districts (${(areasJson.length / 1024).toFixed(1)} KB) and ${labelFeatures.length} labels (${(labelsJson.length / 1024).toFixed(1)} KB).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
