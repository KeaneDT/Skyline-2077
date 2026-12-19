import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { FilterDrawer } from './components/FilterDrawer';
import { IntelPanel } from './components/IntelPanel';
import {
  MapCanvas,
  type MapCanvasHandle,
  type SelectedIntel,
  type ViewportTelemetry,
} from './components/MapCanvas';
import { MrtLegendBar } from './components/MrtLegendBar';
import { TopBar } from './components/TopBar';
import { WeatherTimelineBar } from './components/WeatherTimelineBar';
import {
  DATATERMS,
  DEFAULT_LAYERS,
  INITIAL_VIEW,
  type CameraMode,
  type DatatermPreset,
  type LayerVisibilityState,
  type MapMode,
  type MrtLineFilter,
} from './map/constants';
import { detectInitialPerfProfile, type PerfTier } from './map/perfProfile';
import { SKYLINE_THEME } from './map/themes';
import {
  DEFAULT_WALLPAPER_SETTINGS,
  isWallpaperMode,
  subscribeWallpaperProperties,
} from './wallpaper/wallpaperBridge';
import { fetchNetcamCameras, type NetcamCamera } from './services/cctvService';
import type { SgLocationResult } from './services/geocoder';
import {
  fetchLtaLiveFeed,
  isLtaProxyConfigured,
  type LtaIncident,
} from './services/ltaService';
import {
  fetchWeatherTimeline,
  type WeatherTimeline,
} from './services/weatherService';

export default function App() {
  const mapRef = useRef<MapCanvasHandle | null>(null);
  const [wallpaperMode] = useState(() => isWallpaperMode());
  const [wallpaperFpsCap, setWallpaperFpsCap] = useState(
    DEFAULT_WALLPAPER_SETTINGS.targetFps,
  );
  const [cameraMode, setCameraMode] = useState<CameraMode>('isometric');
  const [mapMode, setMapMode] = useState<MapMode>('city');
  const [initialGpu] = useState(() => detectInitialPerfProfile());
  const [perfTier, setPerfTier] = useState<PerfTier>(() => initialGpu.tier);
  const [perfReason, setPerfReason] = useState(() => initialGpu.reason);
  const userPinnedPerfRef = useRef(false);
  const [mrtLineFilter, setMrtLineFilter] = useState<MrtLineFilter>('ALL');
  const [layers, setLayers] = useState<LayerVisibilityState>(DEFAULT_LAYERS);
  const [isDrawerOpen, setIsDrawerOpen] = useState(true);
  const [isBuildingsLoading, setIsBuildingsLoading] = useState(true);
  const [activeDatatermId, setActiveDatatermId] = useState<string | null>(
    'marina-bay',
  );
  const [fps, setFps] = useState(60);
  const [selectedIntel, setSelectedIntel] = useState<SelectedIntel | null>(
    null,
  );
  const [telemetry, setTelemetry] = useState<ViewportTelemetry>({
    lng: INITIAL_VIEW.center[0],
    lat: INITIAL_VIEW.center[1],
    zoom: INITIAL_VIEW.zoom,
    district: 'DOWNTOWN CORE',
    region: 'CENTRAL',
    regionColor: '#5ea3c2',
  });

  // Phase 2 Live Telemetry State (Weather Radar + Playback, NETCAM CCTV, Optional LTA Proxy)
  const [weatherTimeline, setWeatherTimeline] = useState<WeatherTimeline | null>(null);
  const [weatherPlayhead, setWeatherPlayhead] = useState(12);
  const [isWeatherPlaying, setIsWeatherPlaying] = useState(false);
  const [weatherSpeed, setWeatherSpeed] = useState<1 | 2>(1);
  const hasManualScrubRef = useRef(false);

  const [netcams, setNetcams] = useState<NetcamCamera[]>([]);
  const [ltaIncidents, setLtaIncidents] = useState<LtaIncident[]>([]);
  const [ltaConnected, setLtaConnected] = useState(false);
  const ltaConfigured = isLtaProxyConfigured();

  const cssVars = {
    '--cp-void': SKYLINE_THEME.void,
    '--hud-bg': SKYLINE_THEME.hud.bg,
    '--hud-border': SKYLINE_THEME.hud.border,
    '--hud-accent': SKYLINE_THEME.hud.accent,
    '--hud-accent-2': SKYLINE_THEME.hud.accent2,
    '--hud-text': SKYLINE_THEME.hud.text,
    '--hud-muted': SKYLINE_THEME.hud.muted,
  } as CSSProperties;

  const toggleCameraMode = useCallback(() => {
    setCameraMode((prev) => (prev === 'isometric' ? 'topdown' : 'isometric'));
  }, []);

  const toggleMapMode = useCallback(() => {
    setMapMode((prev) => (prev === 'city' ? 'mrt' : 'city'));
  }, []);

  // Load & auto-refresh Live Weather Timeline (5-min web / 15-min wallpaper, skipped while hidden)
  useEffect(() => {
    if (wallpaperMode && !layers.weatherClouds) return;
    let mounted = true;
    const syncWeather = (force = false) => {
      if (wallpaperMode && document.hidden) return;
      void fetchWeatherTimeline((next) => {
        if (!mounted) return;
        setWeatherTimeline(next);
        if (!hasManualScrubRef.current && next.frames.length > 0) {
          setWeatherPlayhead(next.frames.length - 1);
        }
      }, force).catch(() => {});
    };
    syncWeather(false);
    const intervalMs = (wallpaperMode ? 15 : 5) * 60 * 1000;
    const timer = window.setInterval(() => syncWeather(true), intervalMs);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [wallpaperMode, layers.weatherClouds]);

  // Smooth Weather Playback Driver (continuous frame-blend interpolation)
  useEffect(() => {
    if (!isWeatherPlaying || !weatherTimeline || weatherTimeline.frames.length < 2) {
      return;
    }
    const maxIdx = weatherTimeline.frames.length - 1;
    let prevTs = performance.now();
    let rafId = 0;

    const advance = (now: number) => {
      const dtSec = Math.min(0.1, (now - prevTs) / 1000);
      prevTs = now;
      const rate = weatherSpeed === 2 ? 2.8 : 1.4;
      setWeatherPlayhead((prev) => {
        const next = prev + dtSec * rate;
        return next > maxIdx ? 0 : next;
      });
      rafId = requestAnimationFrame(advance);
    };
    rafId = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(rafId);
  }, [isWeatherPlaying, weatherSpeed, weatherTimeline]);

  // Load & auto-refresh Live Expressway NETCAM CCTV & Optional LTA Proxy (2-min refresh)
  const refreshCctvAndLta = useCallback(async (force = false) => {
    const [camsRes, ltaRes] = await Promise.allSettled([
      fetchNetcamCameras(force),
      fetchLtaLiveFeed(),
    ]);
    if (camsRes.status === 'fulfilled') {
      setNetcams(camsRes.value);
      setSelectedIntel((prev) => {
        if (!prev || prev.sourceType !== 'netcam' || !prev.cameraId) return prev;
        const fresh = camsRes.value.find((c) => c.id === prev.cameraId);
        if (!fresh) return prev;
        return {
          ...prev,
          cameraImageUrl: `${fresh.imageUrl}${fresh.imageUrl.includes('?') ? '&' : '?'}t=${Date.now()}`,
          cameraTimestamp: fresh.timestampSgt,
        };
      });
    }
    if (ltaRes.status === 'fulfilled') {
      setLtaIncidents(ltaRes.value.incidents);
      setLtaConnected(ltaRes.value.connected);
    }
  }, []);

  useEffect(() => {
    if (wallpaperMode) return;
    void refreshCctvAndLta(false);
    const timer = window.setInterval(() => void refreshCctvAndLta(true), 2 * 60 * 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [refreshCctvAndLta, wallpaperMode]);

  // Wallpaper Engine native property listener (zero extra UI chrome)
  useEffect(() => {
    if (!wallpaperMode) return;
    return subscribeWallpaperProperties((patch) => {
      if (patch.vista) {
        const preset = DATATERMS.find((d) => d.id === patch.vista);
        if (preset) {
          setActiveDatatermId(preset.id);
          mapRef.current?.flyTo(preset.center, preset.zoom);
        }
      }
      if (patch.mapMode) {
        setMapMode(patch.mapMode);
      }
      if (patch.cameraMode) {
        setCameraMode(patch.cameraMode);
      }
      if (typeof patch.weatherClouds === 'boolean') {
        setLayers((prev) => ({
          ...prev,
          weatherClouds: patch.weatherClouds!,
          cyberRain: patch.weatherClouds!,
        }));
      }
      if (typeof patch.trafficPulse === 'boolean') {
        setLayers((prev) => ({ ...prev, trafficPulse: patch.trafficPulse! }));
      }
      if (patch.quality) {
        if (patch.quality === 'auto') {
          userPinnedPerfRef.current = false;
          setPerfTier(initialGpu.tier);
          setPerfReason(initialGpu.reason);
        } else {
          userPinnedPerfRef.current = true;
          setPerfTier(patch.quality);
          setPerfReason(`Wallpaper Engine ${patch.quality.toUpperCase()}`);
        }
      }
      if (typeof patch.targetFps === 'number') {
        setWallpaperFpsCap(patch.targetFps);
      }
    });
  }, [wallpaperMode, initialGpu.tier, initialGpu.reason]);

  useEffect(() => {
    if (wallpaperMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        toggleCameraMode();
      } else if (e.key === 'r' || e.key === 'R') {
        toggleMapMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCameraMode, toggleMapMode, wallpaperMode]);

  const handleToggleLayer = useCallback((key: keyof LayerVisibilityState) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleSelectDataterm = useCallback((preset: DatatermPreset) => {
    setActiveDatatermId(preset.id);
    mapRef.current?.flyTo(preset.center, preset.zoom);
  }, []);

  const handleSelectSearchResult = useCallback((result: SgLocationResult) => {
    const { lat, lng } = result;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    setActiveDatatermId(null);
    mapRef.current?.clearSelection();
    mapRef.current?.setTargetMarker(lng, lat);
    mapRef.current?.flyTo([lng, lat], 15.8);
    setSelectedIntel({
      title: result.name,
      subtitle: result.address,
      district: result.roadName,
      region: 'SG GRID',
      regionColor: SKYLINE_THEME.hud.accent2,
      lng,
      lat,
      sourceType: 'search',
    });
  }, []);

  const handleClearIntel = useCallback(() => {
    setSelectedIntel(null);
    mapRef.current?.clearSelection();
  }, []);

  return (
    <main
      style={cssVars}
      className="relative w-screen h-screen overflow-hidden bg-[var(--cp-void)]"
    >
      <MapCanvas
        ref={mapRef}
        cameraMode={cameraMode}
        mapMode={mapMode}
        perfTier={perfTier}
        mrtLineFilter={mrtLineFilter}
        layers={layers}
        weatherTimeline={weatherTimeline}
        weatherPlayhead={weatherPlayhead}
        netcams={netcams}
        selectedNetcamId={
          selectedIntel?.sourceType === 'netcam'
            ? (selectedIntel.cameraId ?? null)
            : null
        }
        ltaIncidents={ltaIncidents}
        onTelemetryChange={setTelemetry}
        onSelectIntel={setSelectedIntel}
        onFpsChange={setFps}
        onBuildingsLoadingChange={setIsBuildingsLoading}
        onAutoEcoTrigger={(reason) => {
          if (userPinnedPerfRef.current) return;
          setPerfTier('eco');
          setPerfReason(reason);
        }}
        wallpaperMode={wallpaperMode}
        wallpaperFpsCap={wallpaperFpsCap}
      />

      {/* Scanlines always enabled */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-10 cp-scanlines"
      />

      {!wallpaperMode && (
        <>
          <TopBar
            cameraMode={cameraMode}
            onToggleCamera={toggleCameraMode}
            mapMode={mapMode}
            onSetMapMode={setMapMode}
            perfTier={perfTier}
            perfReason={perfReason}
            onTogglePerfTier={() => {
              userPinnedPerfRef.current = true;
              setPerfTier((prev) => {
                const next = prev === 'high' ? 'eco' : 'high';
                setPerfReason(`Manual ${next.toUpperCase()} override (${initialGpu.renderer})`);
                return next;
              });
            }}
            onSelectSearchResult={handleSelectSearchResult}
            isDrawerOpen={isDrawerOpen}
            onToggleDrawer={() => setIsDrawerOpen((v) => !v)}
            isBuildingsLoading={isBuildingsLoading}
            fps={fps}
          />

          <FilterDrawer
            isOpen={isDrawerOpen}
            mapMode={mapMode}
            layers={layers}
            onToggleLayer={handleToggleLayer}
            activeDatatermId={activeDatatermId}
            onSelectDataterm={handleSelectDataterm}
            netcamCount={netcams.length}
            incidentCount={ltaIncidents.length}
            ltaConnected={ltaConnected}
            ltaConfigured={ltaConfigured}
            weatherSlot={
              mapMode === 'city' && layers.weatherClouds ? (
                <WeatherTimelineBar
                  timeline={weatherTimeline}
                  playhead={weatherPlayhead}
                  isPlaying={isWeatherPlaying}
                  speed={weatherSpeed}
                  onTogglePlay={() => {
                    hasManualScrubRef.current = true;
                    setIsWeatherPlaying((p) => {
                      if (
                        !p &&
                        weatherTimeline &&
                        weatherPlayhead >= weatherTimeline.frames.length - 1.1
                      ) {
                        setWeatherPlayhead(0);
                      }
                      return !p;
                    });
                  }}
                  onToggleSpeed={() => setWeatherSpeed((s) => (s === 1 ? 2 : 1))}
                  onScrub={(v) => {
                    hasManualScrubRef.current = true;
                    setIsWeatherPlaying(false);
                    setWeatherPlayhead(v);
                  }}
                  onSnapLive={() => {
                    hasManualScrubRef.current = false;
                    setIsWeatherPlaying(false);
                    if (weatherTimeline && weatherTimeline.frames.length > 0) {
                      setWeatherPlayhead(weatherTimeline.frames.length - 1);
                    }
                  }}
                />
              ) : undefined
            }
          />

          {mapMode === 'mrt' && (
            <MrtLegendBar
              activeFilter={mrtLineFilter}
              onSelectFilter={setMrtLineFilter}
            />
          )}

          <IntelPanel
            telemetry={telemetry}
            selectedIntel={selectedIntel}
            onClearIntel={handleClearIntel}
            onRefreshNetcam={() => void refreshCctvAndLta(true)}
            onZoomIn={() => mapRef.current?.zoomBy(1.0)}
            onZoomOut={() => mapRef.current?.zoomBy(-1.0)}
          />
        </>
      )}
    </main>
  );
}
