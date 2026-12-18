import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SG_RAIL_URL =
  'https://raw.githubusercontent.com/cheeaun/sgraildata/master/data/v1/sg-rail.geojson';

const LINE_META = [
  { match: /north south/i, code: 'NSL', color: '#e83b48', isLrt: false },
  { match: /east west/i, code: 'EWL', color: '#1db363', isLrt: false },
  { match: /north east/i, code: 'NEL', color: '#a94ee0', isLrt: false },
  { match: /circle/i, code: 'CCL', color: '#f5a31a', isLrt: false },
  { match: /downtown/i, code: 'DTL', color: '#2b7ef0', isLrt: false },
  { match: /thomson/i, code: 'TEL', color: '#c77f4a', isLrt: false },
  { match: /lrt/i, code: 'LRT', color: '#8598aa', isLrt: true },
];

const CODE_COLORS = {
  NSL: '#e83b48',
  EWL: '#1db363',
  NEL: '#a94ee0',
  CCL: '#f5a31a',
  DTL: '#2b7ef0',
  TEL: '#c77f4a',
  LRT: '#8598aa',
};

function round5(n) {
  return Math.round(n * 100000) / 100000;
}

function roundRingOrLine(coords) {
  return coords.map(([lon, lat]) => [round5(lon), round5(lat)]);
}

function mapCodePrefixToLine(codeStr) {
  const clean = codeStr.trim().toUpperCase();
  if (clean.startsWith('NS')) return 'NSL';
  if (clean.startsWith('EW') || clean.startsWith('CG')) return 'EWL';
  if (clean.startsWith('NE')) return 'NEL';
  if (clean.startsWith('CC') || clean.startsWith('CE')) return 'CCL';
  if (clean.startsWith('DT')) return 'DTL';
  if (clean.startsWith('TE')) return 'TEL';
  return 'LRT';
}

function resolveLineInfo(name) {
  for (const m of LINE_META) {
    if (m.match.test(name)) return m;
  }
  return { code: 'LRT', color: '#8598aa', isLrt: true };
}

async function main() {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const dataDir = resolve(__dirname, '../public/data');
  await mkdir(dataDir, { recursive: true });

  console.log('1/2 Fetching official Singapore MRT/LRT GeoJSON...');
  const res = await fetch(SG_RAIL_URL);
  if (!res.ok) throw new Error(`Failed to fetch sg-rail.geojson (${res.status})`);
  const raw = await res.json();

  const lineFeatures = [];
  const stationFeatures = [];

  for (const feat of raw.features ?? []) {
    const geom = feat.geometry;
    const props = feat.properties ?? {};
    if (!geom) continue;

    if (geom.type === 'LineString' || geom.type === 'MultiLineString') {
      const name = String(props.name ?? 'SG Rail Line');
      const info = resolveLineInfo(name);
      const roundedCoords =
        geom.type === 'LineString'
          ? roundRingOrLine(geom.coordinates)
          : geom.coordinates.map((line) => roundRingOrLine(line));

      lineFeatures.push({
        type: 'Feature',
        properties: {
          name,
          code: info.code,
          color: info.color,
          isLrt: info.isLrt,
        },
        geometry: {
          type: geom.type,
          coordinates: roundedCoords,
        },
      });
    } else if (geom.type === 'Point' && props.stop_type === 'station') {
      const name = String(props.name ?? '').trim();
      const rawCodes = String(props.station_codes ?? '').trim();
      const parts = rawCodes
        .split(/[-/,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const lineSet = new Set();
      for (const p of parts) {
        lineSet.add(mapCodePrefixToLine(p));
      }
      if (lineSet.size === 0) {
        lineSet.add(props.network === 'singapore-lrt' ? 'LRT' : 'NSL');
      }

      const lineCodes = [...lineSet];
      const primaryLine = lineCodes.find((c) => c !== 'LRT') ?? lineCodes[0];
      const color = CODE_COLORS[primaryLine] ?? '#8598aa';
      const formattedCodes = parts.join(' / ');
      const isLrt = props.network === 'singapore-lrt' && lineCodes.every((c) => c === 'LRT');
      const isInterchange = lineCodes.length > 1 || parts.length > 1;
      const upperName = name.toUpperCase();

      stationFeatures.push({
        type: 'Feature',
        properties: {
          name: upperName,
          codes: formattedCodes,
          lineCodes,
          lineTag: lineCodes.join(','),
          primaryLine,
          color,
          isInterchange,
          isLrt,
          label: formattedCodes ? `${upperName}\n${formattedCodes}` : upperName,
        },
        geometry: {
          type: 'Point',
          coordinates: [round5(geom.coordinates[0]), round5(geom.coordinates[1])],
        },
      });
    }
  }

  const linesStr = JSON.stringify({
    type: 'FeatureCollection',
    features: lineFeatures,
  });
  const stationsStr = JSON.stringify({
    type: 'FeatureCollection',
    features: stationFeatures,
  });

  await writeFile(resolve(dataDir, 'sg-mrt-lines.geojson'), linesStr, 'utf8');
  await writeFile(resolve(dataDir, 'sg-mrt-stations.geojson'), stationsStr, 'utf8');

  console.log(
    `2/2 Done! sg-mrt-lines.geojson (${lineFeatures.length} lines, ${(linesStr.length / 1024).toFixed(
      1,
    )} KB) | sg-mrt-stations.geojson (${stationFeatures.length} stations, ${(
      stationsStr.length / 1024
    ).toFixed(1)} KB).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
