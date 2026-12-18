export interface SkylineTheme {
  name: string;
  void: string;
  landBase: string;
  landcoverPark: string;
  landcoverOther: string;
  landuse: string;
  aerowayFill: string;
  aerowayLine: string;
  water: string;
  waterway: string;
  coastline: string;
  roads: {
    tunnel: string;
    local: string;
    tertiary: string;
    secondary: string;
    primaryCasing: string;
    primaryFill: string;
    expresswayCasing: string;
    expresswayFill: string;
    expresswayCenter: string;
    bridgeCasing: string;
    bridgeFill: string;
    rail: string;
  };
  districtLabel: string;
  roadLabel: string;
  sectorBorder: string;
  hud: {
    bg: string;
    border: string;
    accent: string;
    accent2: string;
    text: string;
    muted: string;
  };
}

// Locked palette: VAR A matte oxblood buildings + VAR C Nocturne navy void & blueprint roads
export const SKYLINE_THEME: SkylineTheme = {
  name: 'OXBLOOD × NOCTURNE',
  void: '#060b16',
  landBase: '#0a1120',
  landcoverPark: '#0d1729',
  landcoverOther: '#0b1424',
  landuse: '#0c1425',
  aerowayFill: '#0e1b30',
  aerowayLine: '#275978',
  water: '#050914',
  waterway: '#081324',
  coastline: '#244d69',
  roads: {
    tunnel: '#17384d',
    local: '#143042',
    tertiary: '#1b4057',
    secondary: '#23526e',
    primaryCasing: '#285d7a',
    primaryFill: '#0d2536',
    expresswayCasing: '#327394',
    expresswayFill: '#0e2a3d',
    expresswayCenter: '#5196b8',
    bridgeCasing: '#438ab0',
    bridgeFill: '#14364d',
    rail: '#544b85',
  },
  districtLabel: '#78b4cc',
  roadLabel: '#6098b3',
  sectorBorder: '#264860',
  hud: {
    bg: 'rgba(6, 11, 22, 0.86)',
    border: 'rgba(120, 45, 59, 0.42)',
    accent: '#b54d5e',
    accent2: '#5ea3c2',
    text: '#d1e1ed',
    muted: '#667f94',
  },
};

const OXBLOOD_STOPS: Array<{ h: number; rgb: [number, number, number] }> = [
  { h: 0, rgb: [51, 16, 21] },    // #331015
  { h: 18, rgb: [71, 22, 28] },   // #47161c
  { h: 45, rgb: [92, 29, 35] },   // #5c1d23
  { h: 90, rgb: [112, 36, 43] },  // #70242b
  { h: 150, rgb: [133, 46, 53] }, // #852e35
  { h: 220, rgb: [153, 57, 64] }, // #993940
];

export function writeOxbloodRgba(
  heightMeters: number,
  out: Uint8Array,
  byteOffset: number,
) {
  const h = heightMeters <= 0 ? 0 : heightMeters;
  let r = OXBLOOD_STOPS[OXBLOOD_STOPS.length - 1].rgb[0];
  let g = OXBLOOD_STOPS[OXBLOOD_STOPS.length - 1].rgb[1];
  let b = OXBLOOD_STOPS[OXBLOOD_STOPS.length - 1].rgb[2];

  for (let i = 0; i < OXBLOOD_STOPS.length - 1; i++) {
    const a = OXBLOOD_STOPS[i];
    const c = OXBLOOD_STOPS[i + 1];
    if (h <= c.h) {
      const t = Math.max(0, Math.min(1, (h - a.h) / (c.h - a.h)));
      r = Math.round(a.rgb[0] + (c.rgb[0] - a.rgb[0]) * t);
      g = Math.round(a.rgb[1] + (c.rgb[1] - a.rgb[1]) * t);
      b = Math.round(a.rgb[2] + (c.rgb[2] - a.rgb[2]) * t);
      break;
    }
  }

  out[byteOffset] = r;
  out[byteOffset + 1] = g;
  out[byteOffset + 2] = b;
  out[byteOffset + 3] = 248;
}
