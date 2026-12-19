import type { ActiveRainCell } from '../services/weatherService';

export interface RainStreakSegment {
  source: [number, number, number];
  target: [number, number, number];
  color: [number, number, number, number];
}

export interface CyberRainSystem {
  streaks: RainStreakSegment[];
  activeStreaks: RainStreakSegment[];
  update: (
    timeSec: number,
    elevationScale: number,
    rainCells: ActiveRainCell[],
    windU: number,
    windV: number,
  ) => void;
}

const MAX_RAIN_STREAKS = 560;
// Matches VolumetricCloudsLayer Z_BASE exactly so rain shafts emerge directly from cloud undersides
const CLOUD_BASE_Z = 680;
const M_PER_DEG_LON = 111320;
const M_PER_DEG_LAT = 110574;

function hashUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function createCyberRainSystem(): CyberRainSystem {
  const streaks: RainStreakSegment[] = Array.from({ length: MAX_RAIN_STREAKS }, () => ({
    source: [0, 0, 0],
    target: [0, 0, 0],
    color: [48, 216, 232, 0],
  }));
  const activeStreaks: RainStreakSegment[] = [];

  const update = (
    timeSec: number,
    elevationScale: number,
    rainCells: ActiveRainCell[],
    windU: number,
    windV: number,
  ) => {
    activeStreaks.length = 0;
    if (rainCells.length === 0 || elevationScale < 0.08) return;

    // Steep super-linear intensity weighting (intensity^2.6):
    // Light rain gets only sparse gentle drizzle; heavy storm cores pour dense rain shafts
    const cumWeights = new Float64Array(rainCells.length);
    let totalWeight = 0;
    for (let i = 0; i < rainCells.length; i++) {
      totalWeight += Math.pow(rainCells[i].intensity, 2.6);
      cumWeights[i] = totalWeight;
    }
    if (totalWeight < 0.015) return;

    const targetCount = Math.min(
      MAX_RAIN_STREAKS,
      Math.max(2, Math.round(totalWeight * 13)),
    );

    const slantX = windU * 5.5;
    const slantY = windV * 5.5;

    let cCursor = 0;
    for (let idx = 0; idx < targetCount; idx++) {
      const targetW = ((idx + 0.5) / targetCount) * totalWeight;
      while (cCursor < rainCells.length - 1 && cumWeights[cCursor] < targetW) {
        cCursor++;
      }
      const cell = rainCells[cCursor];
      const s = streaks[idx];

      const r1 = hashUnit(idx * 3.17 + 1.91);
      const r2 = hashUnit(idx * 5.91 + 4.37);
      const r3 = hashUnit(idx * 1.73 + 19.3);

      // Tight +/-360m jitter inside the ~750x710m radar grid cell so rain stays strictly beneath clouds
      const baseLon = cell.lon + ((r1 - 0.5) * 720) / M_PER_DEG_LON;
      const baseLat = cell.lat + ((r2 - 0.5) * 700) / M_PER_DEG_LAT;

      const speed = 1.55 + Math.pow(cell.intensity, 1.25) * 1.85 + r3 * 0.45;
      const phase = ((timeSec * speed + r3) % 1 + 1) % 1;
      const zTop = (1 - phase) * CLOUD_BASE_Z * elevationScale;
      const lenM = (46 + Math.pow(cell.intensity, 1.15) * 84) * elevationScale;
      const zBot = Math.max(0, zTop - lenM);

      const topOffLon = (slantX * (zTop / CLOUD_BASE_Z)) / M_PER_DEG_LON;
      const topOffLat = (slantY * (zTop / CLOUD_BASE_Z)) / M_PER_DEG_LAT;
      const botOffLon = (slantX * (zBot / CLOUD_BASE_Z)) / M_PER_DEG_LON;
      const botOffLat = (slantY * (zBot / CLOUD_BASE_Z)) / M_PER_DEG_LAT;

      s.source[0] = baseLon + topOffLon;
      s.source[1] = baseLat + topOffLat;
      s.source[2] = zTop;
      s.target[0] = baseLon + botOffLon;
      s.target[1] = baseLat + botOffLat;
      s.target[2] = zBot;

      // Official MSS intensity tint: Cyan-Teal -> Emerald-Green -> Amber-Yellow -> Red-Magenta
      const v = cell.intensity;
      let rCol = 48;
      let gCol = 216;
      let bCol = 232;
      if (v >= 0.80) {
        rCol = 232;
        gCol = 64;
        bCol = 165;
      } else if (v >= 0.54) {
        rCol = 242;
        gCol = 186;
        bCol = 54;
      } else if (v >= 0.30) {
        rCol = 74;
        gCol = 214;
        bCol = 108;
      }

      const edgeFade = phase < 0.10 ? phase / 0.10 : phase > 0.90 ? (1 - phase) / 0.10 : 1;
      s.color[0] = rCol;
      s.color[1] = gCol;
      s.color[2] = bCol;
      s.color[3] = Math.round((52 + Math.pow(cell.intensity, 1.1) * 178) * edgeFade);

      activeStreaks.push(s);
    }
  };

  return { streaks, activeStreaks, update };
}
