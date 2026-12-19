import type { CameraMode, MapMode } from '../map/constants';

export type WallpaperVistaId =
  | 'marina-bay'
  | 'gardens-flyer'
  | 'marina-barrage'
  | 'sports-hub'
  | 'changi'
  | 'uss'
  | 'overview';

export interface WallpaperSettings {
  vista: WallpaperVistaId;
  mapMode: MapMode;
  cameraMode: CameraMode;
  weatherClouds: boolean;
  trafficPulse: boolean;
  quality: 'auto' | 'high' | 'eco';
  targetFps: number;
}

export const DEFAULT_WALLPAPER_SETTINGS: WallpaperSettings = {
  vista: 'marina-bay',
  mapMode: 'city',
  cameraMode: 'isometric',
  weatherClouds: true,
  trafficPulse: true,
  quality: 'auto',
  targetFps: 24,
};

interface WallpaperPropValue<T> {
  value: T;
}

interface WallpaperUserProperties {
  vista?: WallpaperPropValue<string>;
  map_mode?: WallpaperPropValue<string>;
  camera_angle?: WallpaperPropValue<string>;
  weather_clouds?: WallpaperPropValue<boolean>;
  traffic_pulse?: WallpaperPropValue<boolean>;
  quality?: WallpaperPropValue<string>;
}

interface WallpaperGeneralProperties {
  fps?: number;
}

interface WallpaperPropertyListener {
  applyUserProperties?: (props: WallpaperUserProperties) => void;
  applyGeneralProperties?: (props: WallpaperGeneralProperties) => void;
}

declare global {
  interface Window {
    wallpaperPropertyListener?: WallpaperPropertyListener;
  }
}

const VALID_VISTAS = new Set<WallpaperVistaId>([
  'marina-bay',
  'gardens-flyer',
  'marina-barrage',
  'sports-hub',
  'changi',
  'uss',
  'overview',
]);

export function isWallpaperMode(): boolean {
  if (import.meta.env.VITE_WALLPAPER === '1') return true;
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('wallpaper') === '1') return true;
  } catch {
    // Ignore malformed search query
  }
  return false;
}

export function subscribeWallpaperProperties(
  onUpdate: (patch: Partial<WallpaperSettings>) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};

  const prev = window.wallpaperPropertyListener;

  const listener: WallpaperPropertyListener = {
    applyUserProperties(props) {
      const patch: Partial<WallpaperSettings> = {};
      if (props.vista && VALID_VISTAS.has(props.vista.value as WallpaperVistaId)) {
        patch.vista = props.vista.value as WallpaperVistaId;
      }
      if (
        props.map_mode &&
        (props.map_mode.value === 'city' || props.map_mode.value === 'mrt')
      ) {
        patch.mapMode = props.map_mode.value;
      }
      if (
        props.camera_angle &&
        (props.camera_angle.value === 'isometric' ||
          props.camera_angle.value === 'topdown')
      ) {
        patch.cameraMode = props.camera_angle.value;
      }
      if (typeof props.weather_clouds?.value === 'boolean') {
        patch.weatherClouds = props.weather_clouds.value;
      }
      if (typeof props.traffic_pulse?.value === 'boolean') {
        patch.trafficPulse = props.traffic_pulse.value;
      }
      if (
        props.quality &&
        (props.quality.value === 'auto' ||
          props.quality.value === 'high' ||
          props.quality.value === 'eco')
      ) {
        patch.quality = props.quality.value;
      }
      if (Object.keys(patch).length > 0) {
        onUpdate(patch);
      }
    },
    applyGeneralProperties(props) {
      if (typeof props.fps === 'number' && Number.isFinite(props.fps)) {
        patchFps(props.fps);
      }
    },
  };

  function patchFps(rawFps: number) {
    const clamped = Math.max(10, Math.min(60, Math.round(rawFps)));
    onUpdate({ targetFps: clamped });
  }

  window.wallpaperPropertyListener = listener;
  return () => {
    if (window.wallpaperPropertyListener === listener) {
      window.wallpaperPropertyListener = prev;
    }
  };
}
