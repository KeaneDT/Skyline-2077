import type { MrtLineFilter } from './constants';

interface RawMrtLineFeature {
  properties: {
    name: string;
    code: Exclude<MrtLineFilter, 'ALL'>;
    color: string;
    isLrt: boolean;
  };
  geometry:
    | { type: 'LineString'; coordinates: Array<[number, number]> }
    | { type: 'MultiLineString'; coordinates: Array<Array<[number, number]>> };
}

interface PreparedTrainTrack {
  code: Exclude<MrtLineFilter, 'ALL'>;
  rgba: [number, number, number];
  points: Array<[number, number]>;
  cumDist: Float32Array;
  totalDist: number;
}

export interface MrtTrainSystem {
  count: number;
  positions: Float32Array;
  colors: Uint8Array;
  radii: Float32Array;
  update: (timeSec: number, activeFilter: MrtLineFilter) => void;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export async function loadMrtTrainSystem(
  signal?: AbortSignal,
): Promise<MrtTrainSystem> {
  const res = await fetch('./data/sg-mrt-lines.geojson', { signal });
  if (!res.ok) throw new Error(`MRT lines load failed (${res.status})`);
  const gj = (await res.json()) as { features: RawMrtLineFeature[] };

  const tracks: PreparedTrainTrack[] = [];

  for (const f of gj.features ?? []) {
    const rgb = hexToRgb(f.properties.color ?? '#5ea3c2');
    const segments =
      f.geometry.type === 'LineString'
        ? [f.geometry.coordinates]
        : f.geometry.coordinates;

    for (const pts of segments) {
      if (pts.length < 2) continue;
      const cumDist = new Float32Array(pts.length);
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        const dx = (pts[i][0] - pts[i - 1][0]) * 111320;
        const dy = (pts[i][1] - pts[i - 1][1]) * 110574;
        total += Math.hypot(dx, dy);
        cumDist[i] = total;
      }
      if (total > 1200) {
        tracks.push({
          code: f.properties.code,
          rgba: rgb,
          points: pts,
          cumDist,
          totalDist: total,
        });
      }
    }
  }

  const trains: Array<{
    trackIdx: number;
    phase: number;
    speedMps: number;
    dir: 1 | -1;
  }> = [];

  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    const trainCount = Math.max(1, Math.min(4, Math.round(t.totalDist / 9000)));
    for (let j = 0; j < trainCount; j++) {
      trains.push({
        trackIdx: i,
        phase: (j / trainCount + i * 0.13) % 1,
        speedMps: t.code === 'LRT' ? 28 : 42,
        dir: j % 2 === 0 ? 1 : -1,
      });
    }
  }

  const count = trains.length;
  const positions = new Float32Array(count * 3);
  const colors = new Uint8Array(count * 4);
  const radii = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const tr = tracks[trains[i].trackIdx];
    const [r, g, b] = tr.rgba;
    const c4 = i * 4;
    colors[c4] = Math.min(255, r + 65);
    colors[c4 + 1] = Math.min(255, g + 65);
    colors[c4 + 2] = Math.min(255, b + 65);
    colors[c4 + 3] = 240;
    radii[i] = tr.code === 'LRT' ? 35 : 52;
  }

  const update = (timeSec: number, activeFilter: MrtLineFilter) => {
    for (let i = 0; i < count; i++) {
      const a = trains[i];
      const tr = tracks[a.trackIdx];
      let p = ((a.phase + (timeSec * a.speedMps) / tr.totalDist) % 1 + 1) % 1;
      if (a.dir === -1) p = 1 - p;
      const target = p * tr.totalDist;

      let s = 0;
      const cd = tr.cumDist;
      while (s < cd.length - 2 && cd[s + 1] < target) s++;

      const d0 = cd[s];
      const d1 = cd[s + 1];
      const frac = (target - d0) / Math.max(0.001, d1 - d0);
      const p0 = tr.points[s];
      const p1 = tr.points[s + 1];

      const p3 = i * 3;
      positions[p3] = p0[0] + (p1[0] - p0[0]) * frac;
      positions[p3 + 1] = p0[1] + (p1[1] - p0[1]) * frac;
      positions[p3 + 2] = 6;

      const c4 = i * 4;
      colors[c4 + 3] =
        activeFilter === 'ALL' || tr.code === activeFilter ? 240 : 28;
    }
  };

  update(0, 'ALL');

  return {
    count,
    positions,
    colors,
    radii,
    update,
  };
}
