import type { LngLatBoundsLike } from 'maplibre-gl';

export type CameraMode = 'isometric' | 'topdown';
export type MapMode = 'city' | 'mrt';
export type MrtLineFilter =
  | 'ALL'
  | 'NSL'
  | 'EWL'
  | 'NEL'
  | 'CCL'
  | 'DTL'
  | 'TEL'
  | 'LRT';

export interface MrtLineMeta {
  code: Exclude<MrtLineFilter, 'ALL'>;
  label: string;
  fullName: string;
  color: string;
}

export const MRT_LINE_META: MrtLineMeta[] = [
  { code: 'NSL', label: 'NSL', fullName: 'North-South Line', color: '#e83b48' },
  { code: 'EWL', label: 'EWL', fullName: 'East-West Line', color: '#1db363' },
  { code: 'NEL', label: 'NEL', fullName: 'North-East Line', color: '#a94ee0' },
  { code: 'CCL', label: 'CCL', fullName: 'Circle Line', color: '#f5a31a' },
  { code: 'DTL', label: 'DTL', fullName: 'Downtown Line', color: '#2b7ef0' },
  { code: 'TEL', label: 'TEL', fullName: 'Thomson-East Coast Line', color: '#c77f4a' },
  { code: 'LRT', label: 'LRT', fullName: 'Light Rail Systems', color: '#8598aa' },
];

export type DatatermCategory = 'PERSONAL' | 'LANDMARKS' | 'DISTRICTS' | 'NATURE';

export interface DatatermPreset {
  id: string;
  label: string;
  code: string;
  category: DatatermCategory;
  center: [number, number];
  zoom: number;
}

export interface LayerVisibilityState {
  buildings3d: boolean;
  elevatedHighways: boolean;
  trafficPulse: boolean;
  cyberRoads: boolean;
  bioHex: boolean;
  sectorLabels: boolean;
  weatherClouds: boolean;
  cyberRain: boolean;
  netcamCctv: boolean;
  trafficIncidents: boolean;
}

export const DEFAULT_LAYERS: LayerVisibilityState = {
  buildings3d: true,
  elevatedHighways: true,
  trafficPulse: true,
  cyberRoads: true,
  bioHex: true,
  sectorLabels: true,
  weatherClouds: true,
  cyberRain: true,
  netcamCctv: true,
  trafficIncidents: true,
};

export const SG_BOUNDS: LngLatBoundsLike = [
  [103.56, 1.13],
  [104.14, 1.49],
];

export const CAMERA_MODES: Record<CameraMode, { pitch: number; bearing: number }> = {
  isometric: { pitch: 54, bearing: -18 },
  topdown: { pitch: 0, bearing: 0 },
};

export const INITIAL_VIEW = {
  center: [103.8545, 1.2835] as [number, number],
  zoom: 14.3,
  pitch: CAMERA_MODES.isometric.pitch,
  bearing: CAMERA_MODES.isometric.bearing,
};

const PUBLIC_DATATERMS: DatatermPreset[] = [
  // LANDMARKS
  {
    id: 'marina-bay',
    label: 'MARINA BAY // CBD',
    code: 'DT-01',
    category: 'LANDMARKS',
    center: [103.8545, 1.2835],
    zoom: 14.3,
  },
  {
    id: 'gardens-flyer',
    label: 'GARDENS & FLYER',
    code: 'DT-02',
    category: 'LANDMARKS',
    center: [103.8632, 1.2852],
    zoom: 15.2,
  },
  {
    id: 'marina-barrage',
    label: 'MARINA BARRAGE',
    code: 'DT-03',
    category: 'LANDMARKS',
    center: [103.8712, 1.2808],
    zoom: 15.6,
  },
  {
    id: 'sports-hub',
    label: 'SPORTS HUB // STADIUM',
    code: 'DT-04',
    category: 'LANDMARKS',
    center: [103.8743, 1.303],
    zoom: 15.0,
  },
  {
    id: 'changi',
    label: 'CHANGI // JEWEL',
    code: 'DT-05',
    category: 'LANDMARKS',
    center: [103.9895, 1.356],
    zoom: 13.8,
  },
  {
    id: 'uss',
    label: 'UNIVERSAL STUDIOS',
    code: 'DT-06',
    category: 'LANDMARKS',
    center: [103.8228, 1.2546],
    zoom: 16.0,
  },
  // DISTRICTS
  {
    id: 'orchard',
    label: 'ORCHARD CORRIDOR',
    code: 'DT-07',
    category: 'DISTRICTS',
    center: [103.835, 1.304],
    zoom: 14.6,
  },
  {
    id: 'chinatown',
    label: 'CHINATOWN // DUXTON',
    code: 'DT-08',
    category: 'DISTRICTS',
    center: [103.8425, 1.2795],
    zoom: 14.8,
  },
  {
    id: 'tampines',
    label: 'TAMPINES HUB',
    code: 'DT-09',
    category: 'DISTRICTS',
    center: [103.943, 1.3535],
    zoom: 14.4,
  },
  {
    id: 'jurong-lake',
    label: 'JURONG LAKE',
    code: 'DT-10',
    category: 'DISTRICTS',
    center: [103.742, 1.3335],
    zoom: 14.3,
  },
  // NATURE & GRID
  {
    id: 'mandai-zoo',
    label: 'MANDAI // ZOO',
    code: 'DT-11',
    category: 'NATURE',
    center: [103.7918, 1.4038],
    zoom: 14.9,
  },
  {
    id: 'macritchie',
    label: 'MACRITCHIE // RESERVE',
    code: 'DT-12',
    category: 'NATURE',
    center: [103.818, 1.345],
    zoom: 13.7,
  },
  {
    id: 'east-coast',
    label: 'EAST COAST PARK',
    code: 'DT-13',
    category: 'NATURE',
    center: [103.916, 1.302],
    zoom: 14.1,
  },
  {
    id: 'sentosa',
    label: 'SENTOSA COVE',
    code: 'DT-14',
    category: 'NATURE',
    center: [103.8285, 1.2495],
    zoom: 14.3,
  },
  {
    id: 'overview',
    label: 'ISLAND OVERVIEW',
    code: 'DT-00',
    category: 'NATURE',
    center: [103.82, 1.352],
    zoom: 11.2,
  },
];

const PERSONAL_DATATERMS: DatatermPreset[] =
  typeof __SKYLINE_PERSONAL_DATATERMS__ !== 'undefined' &&
  Array.isArray(__SKYLINE_PERSONAL_DATATERMS__)
    ? (__SKYLINE_PERSONAL_DATATERMS__ as DatatermPreset[]).filter(
        (d) =>
          d &&
          typeof d.id === 'string' &&
          typeof d.label === 'string' &&
          Array.isArray(d.center) &&
          d.center.length === 2,
      )
    : [];

export const DATATERMS: DatatermPreset[] = [
  ...PERSONAL_DATATERMS,
  ...PUBLIC_DATATERMS,
];
