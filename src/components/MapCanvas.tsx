import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import {
  AmbientLight,
  DirectionalLight,
  LightingEffect,
  type Layer,
} from '@deck.gl/core';
import {
  ColumnLayer,
  IconLayer,
  LineLayer,
  PathLayer,
  PolygonLayer,
  ScatterplotLayer,
  SolidPolygonLayer,
} from '@deck.gl/layers';
import { MapboxOverlay } from '@deck.gl/mapbox';
import maplibregl, {
  type GeoJSONSource,
  type IControl,
  type Map as MapLibreMap,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  buildBuildingsGpuData,
  loadSgBuildingsBinary,
  type BinaryBuildingsDataset,
  type BuildingsGpuPayload,
} from '../map/buildingsLoader';
import {
  createChangiFlightSystem,
  type ChangiBeaconPoint,
  type ChangiFlightSystem,
  type ChangiFlightTrail,
  type ChangiPlaneQuad,
  type ChangiShadowQuad,
} from '../map/changiFlights';
import {
  CAMERA_MODES,
  INITIAL_VIEW,
  MRT_LINE_META,
  SG_BOUNDS,
  type CameraMode,
  type LayerVisibilityState,
  type MapMode,
  type MrtLineFilter,
} from '../map/constants';
import {
  FALLBACK_HIGHWAY_LAYER_IDS,
  MRT_LAYER_IDS,
  ROAD_LAYER_IDS,
  createCyberpunkStyle,
} from '../map/cyberpunkStyle';
import {
  loadSgInfra,
  type BioHexCell,
  type BridgeCenterline,
  type MeshQuad3D,
  type PreparedPier,
  type PreparedPlinth,
  type SgInfraDataset,
  type ShadowQuad,
  type TrafficStreakSegment,
} from '../map/infraLoader';
import {
  buildStaticLandmarks,
  createLandmarkAnimator,
  type DynamicLineSegment,
  type DynamicPathItem,
  type DynamicPoint,
  type LandmarkAnimator,
  type LandmarkColumn,
  type LandmarkRibPath,
  type StaticLandmarksData,
} from '../map/landmarks';
import {
  createCyberRainSystem,
  type CyberRainSystem,
  type RainStreakSegment,
} from '../map/cyberRain';
import { preloadLocalGeojsonSources } from '../map/localAssetLoader';
import {
  loadMrtTrainSystem,
  type MrtTrainSystem,
} from '../map/mrtLoader';
import {
  createNetcamClusterSystem,
  getNetcamNodeIcon,
  type NetcamClusterSystem,
  type NetcamLinkBeam,
  type NetcamRenderNode,
} from '../map/netcamClusters';
import { getPerfConfig, type PerfTier } from '../map/perfProfile';
import { VolumetricCloudsLayer } from '../map/volumetricCloudsLayer';
import type { NetcamCamera } from '../services/cctvService';
import type { LtaIncident } from '../services/ltaService';
import type { WeatherTimeline } from '../services/weatherService';

export interface ViewportTelemetry {
  lng: number;
  lat: number;
  zoom: number;
  district: string;
  region: string;
  regionColor: string;
}

export interface SelectedIntel {
  title: string;
  subtitle?: string;
  district: string;
  region: string;
  regionColor: string;
  lng: number;
  lat: number;
  heightMeters?: number;
  baseHeightMeters?: number;
  stationCodes?: string;
  mrtLines?: Array<{ code: string; color: string }>;
  cameraImageUrl?: string;
  cameraId?: string;
  cameraTimestamp?: string;
  incidentType?: string;
  incidentMessage?: string;
  incidentSeverity?: 'high' | 'medium';
  sourceType: 'building' | 'sector' | 'search' | 'mrt' | 'netcam' | 'incident';
}

export interface MapCanvasHandle {
  flyTo: (center: [number, number], zoom?: number) => void;
  zoomBy: (delta: number) => void;
  setTargetMarker: (lng: number, lat: number) => void;
  clearSelection: () => void;
}

interface MapCanvasProps {
  cameraMode: CameraMode;
  mapMode: MapMode;
  perfTier: PerfTier;
  mrtLineFilter: MrtLineFilter;
  layers: LayerVisibilityState;
  weatherTimeline: WeatherTimeline | null;
  weatherPlayhead: number;
  netcams: NetcamCamera[];
  selectedNetcamId: string | null;
  ltaIncidents: LtaIncident[];
  onTelemetryChange: (telemetry: ViewportTelemetry) => void;
  onSelectIntel: (intel: SelectedIntel | null) => void;
  onFpsChange: (fps: number) => void;
  onBuildingsLoadingChange?: (loading: boolean) => void;
  onAutoEcoTrigger?: (reason: string) => void;
  wallpaperMode?: boolean;
  wallpaperFpsCap?: number;
}

const MRT_COLOR_LOOKUP = new Map(MRT_LINE_META.map((m) => [m.code, m.color]));

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function setLayerVis(map: MapLibreMap, layerId: string, visible: boolean) {
  if (!map.getLayer(layerId)) return;
  map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
}

function setPaint(
  map: MapLibreMap,
  layerId: string,
  prop: string,
  val: unknown,
) {
  if (!map.getLayer(layerId)) return;
  map.setPaintProperty(layerId, prop, val);
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(
  function MapCanvas(
    {
      cameraMode,
      mapMode,
      perfTier,
      mrtLineFilter,
      layers,
      weatherTimeline,
      weatherPlayhead,
      netcams,
      selectedNetcamId,
      ltaIncidents,
      onTelemetryChange,
      onSelectIntel,
      onFpsChange,
      onBuildingsLoadingChange,
      onAutoEcoTrigger,
      wallpaperMode = false,
      wallpaperFpsCap = 24,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<MapLibreMap | null>(null);
    const overlayRef = useRef<MapboxOverlay | null>(null);
    const datasetRef = useRef<BinaryBuildingsDataset | null>(null);
    const fullBuildingsRef = useRef<BuildingsGpuPayload | null>(null);
    const ecoBuildingsRef = useRef<BuildingsGpuPayload | null>(null);
    const infraRef = useRef<SgInfraDataset | null>(null);
    const landmarksStaticRef = useRef<StaticLandmarksData | null>(null);
    const landmarkAnimRef = useRef<LandmarkAnimator | null>(null);
    const changiFlightsRef = useRef<ChangiFlightSystem | null>(null);
    const mrtTrainsRef = useRef<MrtTrainSystem | null>(null);
    const cyberRainRef = useRef<CyberRainSystem | null>(null);
    const cloudsLayerRef = useRef<VolumetricCloudsLayer | null>(null);
    const netcamClusterRef = useRef<NetcamClusterSystem>(
      createNetcamClusterSystem(),
    );
    const staticDeckLayersRef = useRef<Layer[]>([]);
    const animTickRef = useRef(0);
    const netcamTickRef = useRef(0);
    const selectedDistrictIdRef = useRef<string | number | null>(null);
    const elevationScaleRef = useRef<number>(cameraMode === 'isometric' ? 1 : 0);
    const isLoadedRef = useRef(false);
    const isBuildingsLoadingRef = useRef(true);

    const layersRef = useRef(layers);
    const cameraModeRef = useRef(cameraMode);
    const mapModeRef = useRef(mapMode);
    const perfTierRef = useRef(perfTier);
    const wallpaperModeRef = useRef(wallpaperMode);
    const wallpaperFpsCapRef = useRef(wallpaperFpsCap);
    const mrtLineFilterRef = useRef(mrtLineFilter);
    const weatherTimelineRef = useRef(weatherTimeline);
    const weatherPlayheadRef = useRef(weatherPlayhead);
    const netcamsRef = useRef(netcams);
    const selectedNetcamIdRef = useRef(selectedNetcamId);
    const ltaIncidentsRef = useRef(ltaIncidents);
    layersRef.current = layers;
    cameraModeRef.current = cameraMode;
    mapModeRef.current = mapMode;
    perfTierRef.current = perfTier;
    wallpaperModeRef.current = wallpaperMode;
    wallpaperFpsCapRef.current = wallpaperFpsCap;
    mrtLineFilterRef.current = mrtLineFilter;
    weatherTimelineRef.current = weatherTimeline;
    weatherPlayheadRef.current = weatherPlayhead;
    netcamsRef.current = netcams;
    selectedNetcamIdRef.current = selectedNetcamId;
    ltaIncidentsRef.current = ltaIncidents;

    const callbacksRef = useRef({
      onTelemetryChange,
      onSelectIntel,
      onFpsChange,
      onBuildingsLoadingChange,
      onAutoEcoTrigger,
    });
    callbacksRef.current = {
      onTelemetryChange,
      onSelectIntel,
      onFpsChange,
      onBuildingsLoadingChange,
      onAutoEcoTrigger,
    };

    const composeOverlayLayers = () => {
      const overlay = overlayRef.current;
      if (!overlay) return;

      const curLayers = layersRef.current;
      const curMode = mapModeRef.current;
      const isWp = wallpaperModeRef.current;
      const perfCfg = getPerfConfig(perfTierRef.current);
      const infra = infraRef.current;
      const lmAnim = landmarkAnimRef.current;
      const flights = changiFlightsRef.current;
      const mrtTrains = mrtTrainsRef.current;
      const cyberRain = cyberRainRef.current;
      const curNetcams = netcamsRef.current;
      const netcamCluster = netcamClusterRef.current;
      const curIncidents = ltaIncidentsRef.current;
      const tick = animTickRef.current;
      const netcamTick = netcamTickRef.current;
      const eScale = elevationScaleRef.current;

      const nextLayers = [...staticDeckLayersRef.current];

      if (curMode === 'city') {
        if (lmAnim && eScale > 0.04) {
          nextLayers.push(
            new LineLayer({
              id: 'sg-flyer-spokes',
              data: lmAnim.flyerSpokes,
              getSourcePosition: (d: DynamicLineSegment) => d.source,
              getTargetPosition: (d: DynamicLineSegment) => d.target,
              getColor: (d: DynamicLineSegment) => d.color,
              getWidth: 1.4,
              widthUnits: 'pixels',
              updateTriggers: {
                getSourcePosition: tick,
                getTargetPosition: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
            new LineLayer({
              id: 'sg-stadium-beams',
              data: lmAnim.stadiumBeams,
              getSourcePosition: (d: DynamicLineSegment) => d.source,
              getTargetPosition: (d: DynamicLineSegment) => d.target,
              getColor: (d: DynamicLineSegment) => d.color,
              getWidth: 2.2,
              widthUnits: 'pixels',
              updateTriggers: {
                getSourcePosition: tick,
                getTargetPosition: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
            new PathLayer({
              id: 'sg-stadium-rings',
              data: lmAnim.stadiumRings,
              getPath: (d: { path: Array<[number, number, number]> }) => d.path,
              getColor: (d: { color: [number, number, number, number] }) => d.color,
              getWidth: 2.2,
              widthUnits: 'meters',
              widthMinPixels: 1.2,
              updateTriggers: {
                getPath: tick,
                getColor: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
            new PathLayer({
              id: 'sg-uss-globe-ring',
              data: lmAnim.ussGlobeRing,
              getPath: (d: { path: Array<[number, number, number]> }) => d.path,
              getColor: (d: { color: [number, number, number, number] }) => d.color,
              getWidth: 1.5,
              widthUnits: 'meters',
              widthMinPixels: 1.0,
              updateTriggers: {
                getPath: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
            new PathLayer({
              id: 'sg-water-streams',
              data: lmAnim.waterStreams,
              getPath: (d: DynamicPathItem) => d.path,
              getColor: (d: DynamicPathItem) => d.color,
              getWidth: (d: DynamicPathItem) => d.width ?? 1.4,
              widthUnits: 'meters',
              widthMinPixels: 0.9,
              capRounded: true,
              jointRounded: true,
              updateTriggers: {
                getPath: tick,
                getColor: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
            new ScatterplotLayer({
              id: 'sg-landmark-pulses',
              data: lmAnim.pulses,
              getPosition: (d: DynamicPoint) => d.pos,
              getFillColor: (d: DynamicPoint) => d.color,
              getRadius: (d: DynamicPoint) => d.radius,
              radiusUnits: 'meters',
              radiusMinPixels: 1.8,
              radiusMaxPixels: 5.8,
              updateTriggers: {
                getPosition: tick,
                getFillColor: tick,
                getRadius: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
          );
        }

        // Scheduled Changi Airport flights (taxiways W/E -> Runways 02L/02C -> climb/approach)
        if (flights) {
          if (perfCfg.showChangiShadows) {
            nextLayers.push(
              new SolidPolygonLayer({
                id: 'sg-changi-shadows',
                data: flights.shadows,
                filled: true,
                extruded: false,
                getPolygon: (d: ChangiShadowQuad) => d.ring,
                getFillColor: [2, 4, 10, 120],
                updateTriggers: {
                  getPolygon: tick,
                },
                pickable: false,
                beforeId: 'road-labels',
              } as never),
            );
          }
          nextLayers.push(
            new PathLayer({
              id: 'sg-changi-trails',
              data: flights.trails,
              getPath: (d: ChangiFlightTrail) => d.path,
              getColor: (d: ChangiFlightTrail) => d.color,
              getWidth: 3.5,
              widthUnits: 'meters',
              widthMinPixels: 1.2,
              updateTriggers: {
                getPath: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
            new SolidPolygonLayer({
              id: 'sg-changi-planes',
              data: flights.planes,
              filled: true,
              extruded: false,
              _full3d: true,
              getPolygon: (d: ChangiPlaneQuad) => d.ring,
              getFillColor: (d: ChangiPlaneQuad) => d.color,
              updateTriggers: {
                getPolygon: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
              material: {
                ambient: 0.72,
                diffuse: 0.55,
                shininess: 24,
              },
            } as never),
            new ScatterplotLayer({
              id: 'sg-changi-beacons',
              data: flights.beacons,
              getPosition: (d: ChangiBeaconPoint) => d.pos,
              getFillColor: (d: ChangiBeaconPoint) => d.color,
              getRadius: (d: ChangiBeaconPoint) => d.radius,
              radiusUnits: 'meters',
              radiusMinPixels: 1.6,
              radiusMaxPixels: 4.5,
              updateTriggers: {
                getPosition: tick,
                getFillColor: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
          );
        }

        if (
          infra &&
          curLayers.elevatedHighways &&
          curLayers.trafficPulse &&
          infra.pulses.segments.length > 0
        ) {
          nextLayers.push(
            new LineLayer({
              id: 'sg-traffic-pulse',
              data: infra.pulses.segments,
              getSourcePosition: (d: TrafficStreakSegment) => d.source,
              getTargetPosition: (d: TrafficStreakSegment) => d.target,
              getColor: (d: TrafficStreakSegment) => d.color,
              getWidth: (d: TrafficStreakSegment) => d.width,
              widthUnits: 'pixels',
              widthMinPixels: 1.1,
              widthMaxPixels: 3.2,
              updateTriggers: {
                getSourcePosition: tick,
                getTargetPosition: tick,
                getColor: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
          );
        }

        // Localized 3D Cyber-Rain streaks strictly under active storm/rain cells
        if (
          perfCfg.allowCyberRain &&
          cyberRain &&
          curLayers.weatherClouds &&
          curLayers.cyberRain &&
          cyberRain.activeStreaks.length > 0 &&
          eScale > 0.08
        ) {
          nextLayers.push(
            new LineLayer({
              id: 'sg-cyber-rain',
              data: cyberRain.activeStreaks,
              getSourcePosition: (d: RainStreakSegment) => d.source,
              getTargetPosition: (d: RainStreakSegment) => d.target,
              getColor: (d: RainStreakSegment) => d.color,
              getWidth: 1.35,
              widthUnits: 'pixels',
              updateTriggers: {
                getSourcePosition: tick,
                getTargetPosition: tick,
                getColor: tick,
              },
              pickable: false,
              beforeId: 'road-labels',
            } as never),
          );
        }

        // Live LTA Traffic Incidents (disabled in wallpaper mode for zero picking/network overhead)
        if (!isWp && curLayers.trafficIncidents && curIncidents.length > 0) {
          const incZ = 26 * eScale;
          nextLayers.push(
            new ScatterplotLayer({
              id: 'sg-lta-incidents',
              data: curIncidents,
              filled: true,
              stroked: true,
              getPosition: (d: LtaIncident) => [d.lng, d.lat, incZ],
              getFillColor: (d: LtaIncident) =>
                d.severity === 'high' ? [232, 74, 88, 245] : [245, 163, 26, 245],
              getLineColor: [10, 12, 20, 255],
              getLineWidth: 2,
              lineWidthUnits: 'pixels',
              getRadius: 65,
              radiusUnits: 'meters',
              radiusMinPixels: 5,
              radiusMaxPixels: 10,
              pickable: true,
              parameters: { depthCompare: 'always', depthWriteEnabled: false },
              updateTriggers: { getPosition: eScale },
            } as never),
          );
        }

        // Live Expressway NETCAM elevated holographic camera pins + smooth zoom clusters (disabled in wallpaper mode)
        if (
          !isWp &&
          curLayers.netcamCctv &&
          curNetcams.length > 0 &&
          netcamCluster.renderNodes.length > 0
        ) {
          nextLayers.push(
            new ScatterplotLayer({
              id: 'sg-netcam-anchor',
              data: netcamCluster.renderNodes,
              filled: false,
              stroked: true,
              getPosition: (d: NetcamRenderNode) => [d.lng, d.lat, 0.8],
              getLineColor: (d: NetcamRenderNode) =>
                d.isActive
                  ? [255, 90, 108, Math.round(240 * d.opacity)]
                  : [110, 247, 255, Math.round(195 * d.opacity)],
              getLineWidth: 1.8,
              lineWidthUnits: 'pixels',
              getRadius: (d: NetcamRenderNode) =>
                (d.kind === 'cluster' ? 22 : 15) * Math.max(0.2, d.scale),
              radiusUnits: 'meters',
              radiusMinPixels: 3,
              radiusMaxPixels: 14,
              pickable: false,
              parameters: { depthCompare: 'always', depthWriteEnabled: false },
              updateTriggers: {
                getPosition: netcamTick,
                getRadius: netcamTick,
                getLineColor: netcamTick,
              },
            } as never),
            new LineLayer({
              id: 'sg-netcam-stems',
              data: netcamCluster.renderNodes,
              getSourcePosition: (d: NetcamRenderNode) => [d.lng, d.lat, 0.8],
              getTargetPosition: (d: NetcamRenderNode) => [
                d.lng,
                d.lat,
                d.stemZ,
              ],
              getColor: (d: NetcamRenderNode) =>
                d.isActive
                  ? [255, 90, 108, Math.round(240 * d.opacity)]
                  : [110, 247, 255, Math.round(220 * d.opacity)],
              getWidth: (d: NetcamRenderNode) =>
                d.kind === 'cluster' ? 2.4 : 2.0,
              widthUnits: 'pixels',
              pickable: false,
              parameters: { depthCompare: 'always', depthWriteEnabled: false },
              updateTriggers: {
                getSourcePosition: netcamTick,
                getTargetPosition: netcamTick,
                getColor: netcamTick,
                getWidth: netcamTick,
              },
            } as never),
          );

          if (netcamCluster.linkBeams.length > 0) {
            nextLayers.push(
              new LineLayer({
                id: 'sg-netcam-links',
                data: netcamCluster.linkBeams,
                getSourcePosition: (d: NetcamLinkBeam) => d.source,
                getTargetPosition: (d: NetcamLinkBeam) => d.target,
                getColor: (d: NetcamLinkBeam) => d.color,
                getWidth: 1.6,
                widthUnits: 'pixels',
                pickable: false,
                parameters: { depthCompare: 'always', depthWriteEnabled: false },
                updateTriggers: {
                  getSourcePosition: netcamTick,
                  getTargetPosition: netcamTick,
                  getColor: netcamTick,
                },
              } as never),
            );
          }

          nextLayers.push(
            new IconLayer({
              id: 'sg-netcam-nodes',
              data: netcamCluster.renderNodes,
              billboard: true,
              getPosition: (d: NetcamRenderNode) => [d.lng, d.lat, d.stemZ],
              getIcon: (d: NetcamRenderNode) => getNetcamNodeIcon(d),
              getSize: (d: NetcamRenderNode) => d.baseSize * d.scale,
              sizeUnits: 'pixels',
              sizeMinPixels: 0,
              sizeMaxPixels: 64,
              pickable: true,
              parameters: { depthCompare: 'always', depthWriteEnabled: false },
              updateTriggers: {
                getPosition: netcamTick,
                getIcon: netcamTick,
                getSize: netcamTick,
              },
            } as never),
          );
        }
      } else if (mrtTrains && mrtTrains.count > 0) {
        // Dedicated MRT Holo-Rail live train pulses gliding along official tracks
        nextLayers.push(
          new ScatterplotLayer({
            id: 'sg-mrt-trains',
            data: {
              length: mrtTrains.count,
              attributes: {
                getPosition: {
                  value: mrtTrains.positions,
                  size: 3,
                },
                getFillColor: {
                  value: mrtTrains.colors,
                  size: 4,
                },
                getRadius: {
                  value: mrtTrains.radii,
                  size: 1,
                },
              },
            } as never,
            radiusUnits: 'meters',
            radiusMinPixels: 3.2,
            radiusMaxPixels: 6.8,
            pickable: false,
            beforeId: 'mrt-station-dot',
          } as never),
        );
      }

      overlay.setProps({ layers: nextLayers });
    };

    const rebuildStaticLayers = (elevationScale: number) => {
      const curLayers = layersRef.current;
      const isMrt = mapModeRef.current === 'mrt';
      const perfCfg = getPerfConfig(perfTierRef.current);
      const cityOpacity = isMrt ? 0.16 : 1.0;
      const infra = infraRef.current;
      const buildingsPayload =
        perfTierRef.current === 'eco'
          ? ecoBuildingsRef.current
          : fullBuildingsRef.current;
      const gpuBuildings = buildingsPayload?.gpuData ?? null;
      const lmStatic = landmarksStaticRef.current;

      const zScale = Math.max(0.001, elevationScale);
      const zScaleMatrix = new Float64Array([
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, zScale, 0,
        0, 0, 0, 1,
      ]);

      const staticLayers: Layer[] = [];

      // 1. Bio-Hex Greenery (toggleable via Filter drawer)
      if (infra && curLayers.bioHex) {
        staticLayers.push(
          new PolygonLayer({
            id: 'sg-nature-biohex',
            data: infra.nature.bioHexes,
            opacity: cityOpacity,
            filled: true,
            stroked: true,
            extruded: perfCfg.bioHexExtruded && elevationScale > 0.04,
            elevationScale,
            getPolygon: (d: BioHexCell) => d.ring,
            getElevation: (d: BioHexCell) => d.elevation,
            getFillColor: (d: BioHexCell) => d.fill,
            getLineColor: (d: BioHexCell) => d.stroke,
            getLineWidth: 2.0,
            lineWidthUnits: 'meters',
            lineWidthMinPixels: 0.6,
            pickable: false,
            beforeId: 'road-labels',
            material: {
              ambient: 0.6,
              diffuse: 0.45,
              shininess: 6,
            },
          } as never),
        );
      }

      // 2. Sun-offset bridge shadows & concrete plinths + piers
      if (
        infra &&
        curLayers.elevatedHighways &&
        perfCfg.showBridgeDetails &&
        elevationScale > 0.05
      ) {
        staticLayers.push(
          new SolidPolygonLayer({
            id: 'sg-bridge-shadows',
            data: infra.shadowQuads,
            opacity: cityOpacity,
            filled: true,
            extruded: false,
            getPolygon: (d: ShadowQuad) => d.ring,
            getFillColor: [2, 4, 10, Math.round(145 * elevationScale)],
            pickable: false,
            beforeId: 'road-labels',
          } as never),
          new ColumnLayer({
            id: 'sg-bridge-plinths',
            data: infra.plinths,
            opacity: cityOpacity,
            diskResolution: 4,
            extruded: true,
            elevationScale,
            radius: 2.3,
            radiusUnits: 'meters',
            getPosition: (d: PreparedPlinth) => d.pos,
            getElevation: 1.4,
            getFillColor: [78, 28, 36, 255],
            pickable: false,
            beforeId: 'road-labels',
            material: {
              ambient: 0.4,
              diffuse: 0.65,
              shininess: 10,
            },
          } as never),
          new ColumnLayer({
            id: 'sg-bridge-pylons',
            data: infra.pylons,
            opacity: cityOpacity,
            diskResolution: 4,
            extruded: true,
            elevationScale,
            radius: 1.5,
            radiusUnits: 'meters',
            getPosition: (d: PreparedPier) => d.pos,
            getElevation: (d: PreparedPier) => d.height,
            getFillColor: [112, 38, 46, 255],
            pickable: false,
            beforeId: 'road-labels',
            material: {
              ambient: 0.42,
              diffuse: 0.65,
              shininess: 14,
            },
          } as never),
        );
      }

      // 3. Always-Loaded Singapore 3D Buildings
      if (gpuBuildings && curLayers.buildings3d) {
        staticLayers.push(
          new SolidPolygonLayer({
            id: 'sg-buildings-3d',
            data: gpuBuildings as never,
            opacity: cityOpacity,
            filled: true,
            extruded: true,
            wireframe: false,
            _normalize: false,
            _windingOrder: 'CCW',
            elevationScale,
            pickable: !isMrt && !wallpaperModeRef.current,
            beforeId: 'road-labels',
            material: {
              ambient: 0.42,
              diffuse: 0.65,
              shininess: 18,
              specularColor: [90, 45, 50],
            },
          } as never),
        );
      }

      // 4. Bespoke Sculpted Landmarks (Always ON: MBS, ArtScience, Flyer, Gardens, Stadium, Jewel, Zoo, USS)
      if (lmStatic) {
        if (lmStatic.columns.length > 0) {
          staticLayers.push(
            new ColumnLayer({
              id: 'sg-landmarks-cols',
              data: lmStatic.columns,
              opacity: cityOpacity,
              diskResolution: 8,
              extruded: true,
              elevationScale,
              radius: 3.4,
              radiusUnits: 'meters',
              getPosition: (d: LandmarkColumn) => d.pos,
              getElevation: (d: LandmarkColumn) => d.height,
              getFillColor: (d: LandmarkColumn) => d.color,
              pickable: false,
              beforeId: 'road-labels',
            } as never),
          );
        }
        staticLayers.push(
          new SolidPolygonLayer({
            id: 'sg-landmarks-mesh',
            data: lmStatic.quads,
            opacity: cityOpacity,
            modelMatrix: zScaleMatrix,
            filled: true,
            extruded: false,
            _full3d: true,
            getPolygon: (d: MeshQuad3D) => d.ring,
            getFillColor: (d: MeshQuad3D) => d.color,
            pickable: false,
            beforeId: 'road-labels',
            material: {
              ambient: 0.56,
              diffuse: 0.58,
              shininess: 20,
            },
          } as never),
          new PathLayer({
            id: 'sg-landmarks-ribs',
            data: lmStatic.ribs,
            opacity: cityOpacity,
            modelMatrix: zScaleMatrix,
            getPath: (d: LandmarkRibPath) => d.path,
            getColor: (d: LandmarkRibPath) => d.color,
            getWidth: (d: LandmarkRibPath) => d.width,
            widthUnits: 'meters',
            widthMinPixels: 0.85,
            capRounded: false,
            jointRounded: false,
            getPolygonOffset: () => [0, -400],
            pickable: false,
            beforeId: 'road-labels',
          } as never),
        );
      }

      // 5. Opaque 3D Box-Girder Bridges
      if (infra && curLayers.elevatedHighways) {
        staticLayers.push(
          new SolidPolygonLayer({
            id: 'sg-bridge-mesh',
            data: infra.bridgeMeshQuads,
            opacity: cityOpacity,
            modelMatrix: zScaleMatrix,
            filled: true,
            extruded: false,
            _full3d: true,
            getPolygon: (d: MeshQuad3D) => d.ring,
            getFillColor: (d: MeshQuad3D) => d.color,
            pickable: false,
            beforeId: 'road-labels',
            material: {
              ambient: 0.65,
              diffuse: 0.5,
              shininess: 12,
            },
          } as never),
        );

        if (elevationScale > 0.05) {
          staticLayers.push(
            new PathLayer({
              id: 'sg-bridge-centerlines',
              data: infra.bridgeCenterlines,
              opacity: cityOpacity,
              modelMatrix: zScaleMatrix,
              getPath: (d: BridgeCenterline) => d.path,
              getWidth: (d: BridgeCenterline) => (d.isRail ? 0.6 : 0.75),
              widthUnits: 'meters',
              widthMinPixels: 0.45,
              capRounded: false,
              jointRounded: false,
              getColor: (d: BridgeCenterline) =>
                d.isRail ? [132, 118, 198, 165] : [84, 166, 198, 165],
              pickable: false,
              beforeId: 'road-labels',
            } as never),
          );
        }
      }

      staticDeckLayersRef.current = staticLayers;
      composeOverlayLayers();
    };

    const clearDistrictSelection = (map: MapLibreMap | null) => {
      if (map && selectedDistrictIdRef.current !== null) {
        map.setFeatureState(
          { source: 'sg-districts', id: selectedDistrictIdRef.current },
          { selected: false },
        );
        selectedDistrictIdRef.current = null;
      }
    };

    useImperativeHandle(ref, () => ({
      flyTo(center, zoom = 14.8) {
        const map = mapRef.current;
        if (!map) return;
        const cam = CAMERA_MODES[cameraModeRef.current];
        map.flyTo({
          center,
          zoom,
          pitch: cam.pitch,
          bearing: cam.bearing,
          duration: 1150,
          curve: 1.08,
          easing: easeOutCubic,
          essential: true,
        });
      },
      zoomBy(delta) {
        const map = mapRef.current;
        if (!map) return;
        map.easeTo({
          zoom: map.getZoom() + delta,
          duration: 360,
          easing: easeOutCubic,
        });
      },
      setTargetMarker(lng, lat) {
        const map = mapRef.current;
        if (!map) return;
        const source = map.getSource('target-marker') as GeoJSONSource | undefined;
        if (!source) return;
        source.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'Point',
                coordinates: [lng, lat],
              },
            },
          ],
        });
      },
      clearSelection() {
        const map = mapRef.current;
        clearDistrictSelection(map);
        if (!map) return;
        const source = map.getSource('target-marker') as GeoJSONSource | undefined;
        if (!source) return;
        source.setData({
          type: 'FeatureCollection',
          features: [],
        });
      },
    }));

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const abortController = new AbortController();
      let disposed = false;
      let cleanupInner: (() => void) | null = null;
      callbacksRef.current.onBuildingsLoadingChange?.(true);

      const initCfg = getPerfConfig(perfTierRef.current);
      const isWpInit = wallpaperModeRef.current;
      const wpMaxDpr = perfTierRef.current === 'eco' ? 1.0 : 1.25;
      const initDpr =
        typeof window !== 'undefined'
          ? Math.min(
              window.devicePixelRatio || 1,
              isWpInit ? wpMaxDpr : initCfg.maxPixelRatio,
            )
          : 1;

      const setupMap = (preloadedGeojson?: Record<string, unknown>) => {
        if (disposed) return;

        landmarksStaticRef.current = buildStaticLandmarks();
        landmarkAnimRef.current = createLandmarkAnimator();
        changiFlightsRef.current = createChangiFlightSystem();
        cyberRainRef.current = createCyberRainSystem();
        cloudsLayerRef.current = new VolumetricCloudsLayer();
        cloudsLayerRef.current.setQuality({
          fboScale: initCfg.cloudFboScale,
          maxW: initCfg.cloudMaxW,
          maxH: initCfg.cloudMaxH,
          minIntervalMs: isWpInit
            ? Math.max(500, initCfg.cloudIntervalMs)
            : initCfg.cloudIntervalMs,
        });

        const map = new maplibregl.Map({
          container,
          style: createCyberpunkStyle(preloadedGeojson),
          center: INITIAL_VIEW.center,
          zoom: INITIAL_VIEW.zoom,
          pitch: INITIAL_VIEW.pitch,
          bearing: INITIAL_VIEW.bearing,
          minZoom: 10.6,
          maxZoom: 18.2,
          maxPitch: 60,
          maxBounds: SG_BOUNDS,
          pixelRatio: initDpr,
          fadeDuration: 0,
          maxTileCacheSize: isWpInit ? 512 : 1024,
          interactive: !isWpInit,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          renderWorldCopies: false,
          canvasContextAttributes: {
            antialias: initCfg.antialias,
            powerPreference: isWpInit ? 'default' : 'high-performance',
          },
          attributionControl: false,
        });

        if (!isWpInit) {
          map.touchZoomRotate.disableRotation();
          map.keyboard.disableRotation();
          map.scrollZoom.setWheelZoomRate(1 / 420);
          map.scrollZoom.setZoomRate(1 / 100);
        }
        mapRef.current = map;

        const lightingEffect = new LightingEffect({
          ambientLight: new AmbientLight({
            color: [210, 175, 185],
            intensity: 1.05,
          }),
          keyLight: new DirectionalLight({
            color: [255, 200, 195],
            intensity: 1.75,
            direction: [-1.2, -0.8, -1.6],
          }),
          rimLight: new DirectionalLight({
            color: [110, 165, 205],
            intensity: 0.75,
            direction: [1.1, 0.9, -1.1],
          }),
        });

        const overlay = new MapboxOverlay({
          interleaved: true,
          effects: [lightingEffect],
          layers: [],
        });
        overlayRef.current = overlay;

        let telemetryTimer: number | null = null;

        const updateTelemetry = () => {
          if (wallpaperModeRef.current || !map.getSource('sg-districts')) return;
          const c = map.getCenter();
          const pt = map.project(c);
          const hits = map.queryRenderedFeatures(pt, {
            layers: ['district-fill-selected'],
          });
          const props = hits[0]?.properties as
            | {
                name?: string;
                region?: string;
                regionColor?: string;
              }
            | undefined;

          callbacksRef.current.onTelemetryChange({
            lng: c.lng,
            lat: c.lat,
            zoom: map.getZoom(),
            district: props?.name ?? 'SINGAPORE STRAIT',
            region: props?.region ?? 'MARITIME',
            regionColor: props?.regionColor ?? '#5ea3c2',
          });
        };

        const scheduleTelemetry = () => {
          if (wallpaperModeRef.current || telemetryTimer !== null) return;
          telemetryTimer = window.setTimeout(() => {
            telemetryTimer = null;
            updateTelemetry();
          }, 160);
        };

        map.on('load', async () => {
          isLoadedRef.current = true;
          applyMapState(
            map,
            layersRef.current,
            mapModeRef.current,
            mrtLineFilterRef.current,
          );
          if (!wallpaperModeRef.current) {
            updateTelemetry();
          }

          map.addControl(overlay as unknown as IControl);
          if (cloudsLayerRef.current && !map.getLayer(cloudsLayerRef.current.id)) {
            map.addLayer(cloudsLayerRef.current);
          }

          try {
            const [ds, infra, mrtTrains] = await Promise.all([
              loadSgBuildingsBinary(abortController.signal),
              loadSgInfra(abortController.signal),
              loadMrtTrainSystem(abortController.signal),
            ]);
            if (disposed) return;
            datasetRef.current = ds;
            infraRef.current = infra;
            mrtTrainsRef.current = mrtTrains;
            fullBuildingsRef.current = buildBuildingsGpuData(ds, 0);
            ecoBuildingsRef.current = buildBuildingsGpuData(ds, 18);
            infra.pulses.update(0, elevationScaleRef.current);
            landmarkAnimRef.current?.update(0, elevationScaleRef.current);
            changiFlightsRef.current?.update(0, elevationScaleRef.current);
            mrtTrains.update(0, mrtLineFilterRef.current);
            rebuildStaticLayers(elevationScaleRef.current);
            map.triggerRepaint();
          } catch (err) {
            if ((err as Error).name !== 'AbortError') {
              console.error('Failed to load SG 3D datasets:', err);
            }
          } finally {
            isBuildingsLoadingRef.current = false;
            callbacksRef.current.onBuildingsLoadingChange?.(false);
          }
        });

        if (!isWpInit) {
          map.on('moveend', updateTelemetry);
          map.on('move', scheduleTelemetry);
          map.on('click', (e) => {
        const districtHits = map.getLayer('district-fill-selected')
          ? map.queryRenderedFeatures(e.point, {
              layers: ['district-fill-selected'],
            })
          : [];

        const dProps = (districtHits[0]?.properties ?? {}) as {
          name?: string;
          region?: string;
          regionColor?: string;
        };

        const district = dProps.name ?? 'SINGAPORE SECTOR';
        const region = dProps.region ?? 'CENTRAL';
        const regionColor = dProps.regionColor ?? '#5ea3c2';

        // In MRT mode: allow clicking stations for detailed MRT Transit Node intel
        if (mapModeRef.current === 'mrt' && map.getLayer('mrt-station-dot')) {
          const stHits = map.queryRenderedFeatures(e.point, {
            layers: ['mrt-station-dot', 'mrt-station-interchange-ring'],
          });
          if (stHits.length > 0) {
            const stFeat = stHits[0];
            const stProps = stFeat.properties as {
              name?: string;
              codes?: string;
              lineTag?: string;
              primaryLine?: string;
              color?: string;
            };
            const stCoords =
              stFeat.geometry.type === 'Point'
                ? (stFeat.geometry.coordinates as [number, number])
                : [e.lngLat.lng, e.lngLat.lat];

            const lineCodes = String(stProps.lineTag ?? '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            const mrtLines = lineCodes.map((code) => ({
              code,
              color:
                MRT_COLOR_LOOKUP.get(
                  code as Exclude<MrtLineFilter, 'ALL'>,
                ) ?? '#5ea3c2',
            }));

            clearDistrictSelection(map);
            const targetSource = map.getSource('target-marker') as
              | GeoJSONSource
              | undefined;
            targetSource?.setData({
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: {
                    type: 'Point',
                    coordinates: stCoords,
                  },
                },
              ],
            });

            callbacksRef.current.onSelectIntel({
              title: stProps.name ?? 'MRT STATION',
              subtitle:
                mrtLines.length > 1
                  ? 'INTERCHANGE HUB'
                  : 'RAPID TRANSIT STATION',
              district,
              region,
              regionColor,
              lng: stCoords[0],
              lat: stCoords[1],
              stationCodes: stProps.codes ?? '',
              mrtLines,
              sourceType: 'mrt',
            });
            return;
          }
        }

        // No sector polygon highlight on click (clean unobstructed terrain)
        clearDistrictSelection(map);
        const targetSource = map.getSource('target-marker') as
          | GeoJSONSource
          | undefined;

        const sensorPick =
          mapModeRef.current === 'city'
            ? overlayRef.current?.pickObject({
                x: e.point.x,
                y: e.point.y,
                radius: 14,
                layerIds: ['sg-netcam-nodes', 'sg-lta-incidents'],
              })
            : undefined;

        if (sensorPick?.object) {
          if (sensorPick.layer?.id === 'sg-netcam-nodes') {
            const node = sensorPick.object as NetcamRenderNode;
            if (node.exiting || node.scale < 0.25) return;

            if (node.kind === 'cluster') {
              const camMode = CAMERA_MODES[cameraModeRef.current];
              const targetZoom = Math.min(
                17.6,
                Math.max(map.getZoom() + 1.35, node.splitZoom + 0.55),
              );
              map.flyTo({
                center: [node.lng, node.lat],
                zoom: targetZoom,
                pitch: camMode.pitch,
                bearing: camMode.bearing,
                duration: 850,
                curve: 1.05,
                easing: easeOutCubic,
                essential: true,
              });
              return;
            }

            if (node.kind === 'single' && node.camera) {
              const cam = node.camera;
              targetSource?.setData({
                type: 'FeatureCollection',
                features: [
                  {
                    type: 'Feature',
                    properties: {},
                    geometry: { type: 'Point', coordinates: [cam.lng, cam.lat] },
                  },
                ],
              });
              callbacksRef.current.onSelectIntel({
                title: `NETCAM // ${cam.id}`,
                subtitle: cam.expressway,
                district,
                region,
                regionColor,
                lng: cam.lng,
                lat: cam.lat,
                cameraId: cam.id,
                cameraImageUrl: cam.imageUrl,
                cameraTimestamp: cam.timestampSgt,
                sourceType: 'netcam',
              });
              return;
            }
          }
          if (sensorPick.layer?.id === 'sg-lta-incidents') {
            const inc = sensorPick.object as LtaIncident;
            targetSource?.setData({
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'Point', coordinates: [inc.lng, inc.lat] },
                },
              ],
            });
            callbacksRef.current.onSelectIntel({
              title: `ALERT // ${inc.type}`,
              subtitle: 'LTA TRAFFIC TELEMETRY',
              district,
              region,
              regionColor,
              lng: inc.lng,
              lat: inc.lat,
              incidentType: inc.type,
              incidentMessage: inc.message,
              incidentSeverity: inc.severity,
              sourceType: 'incident',
            });
            return;
          }
        }

        const pick =
          mapModeRef.current === 'city'
            ? overlayRef.current?.pickObject({
                x: e.point.x,
                y: e.point.y,
                radius: 4,
                layerIds: ['sg-buildings-3d'],
              })
            : undefined;

        const ds = datasetRef.current;
        const activePayload =
          perfTierRef.current === 'eco'
            ? ecoBuildingsRef.current
            : fullBuildingsRef.current;
        const origIdx =
          pick && pick.index >= 0 && activePayload && pick.index < activePayload.polygonCount
            ? activePayload.sourceIndices
              ? activePayload.sourceIndices[pick.index]
              : pick.index
            : -1;
        if (origIdx >= 0 && ds && origIdx < ds.polygonCount) {
          const height = ds.heights[origIdx];
          const baseHeight = ds.bases[origIdx];

          targetSource?.setData({
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'Point',
                  coordinates: [e.lngLat.lng, e.lngLat.lat],
                },
              },
            ],
          });

          callbacksRef.current.onSelectIntel({
            title: `STRUCTURE // ${height}M`,
            subtitle: `${district} URBAN BLOCK`,
            district,
            region,
            regionColor,
            lng: e.lngLat.lng,
            lat: e.lngLat.lat,
            heightMeters: height,
            baseHeightMeters: baseHeight,
            sourceType: 'building',
          });
        } else {
          targetSource?.setData({
            type: 'FeatureCollection',
            features: [],
          });
          callbacksRef.current.onSelectIntel(null);
        }
          });
        }

      // Lightweight 1Hz FPS sampler + profile/wallpaper-adaptive dynamic animator
      let frames = 0;
      let lowFpsStreak = 0;
      let lastFpsTs = performance.now();
      let lastAnimTs = performance.now();
      let lastNetcamTs = performance.now();
      let lastNetcamZoom = map.getZoom();
      const startTime = performance.now();
      let rafId = 0;

      const tick = (now: number) => {
        const isWp = wallpaperModeRef.current;
        if (!isWp) {
          frames += 1;
          if (now - lastFpsTs >= 1000) {
            const fps = Math.round((frames * 1000) / (now - lastFpsTs));
            callbacksRef.current.onFpsChange(fps);
            if (
              !document.hidden &&
              document.hasFocus() &&
              !isBuildingsLoadingRef.current &&
              perfTierRef.current === 'high'
            ) {
              if (fps > 0 && fps < 12) {
                lowFpsStreak += 1;
                if (lowFpsStreak >= 4) {
                  lowFpsStreak = 0;
                  callbacksRef.current.onAutoEcoTrigger?.('SUSTAINED LOW FPS (<12)');
                }
              } else {
                lowFpsStreak = 0;
              }
            } else {
              lowFpsStreak = 0;
            }
            frames = 0;
            lastFpsTs = now;
          }
        }

        const isMrt = mapModeRef.current === 'mrt';
        const perfCfg = getPerfConfig(perfTierRef.current);
        const infra = infraRef.current;
        const lmAnim = landmarkAnimRef.current;
        const flights = changiFlightsRef.current;
        const mrtTrains = mrtTrainsRef.current;
        const cyberRain = cyberRainRef.current;
        const cloudsLayer = cloudsLayerRef.current;
        const wTimeline = weatherTimelineRef.current;
        const wPlayhead = weatherPlayheadRef.current;
        const netcamCluster = netcamClusterRef.current;

        let needsCompose = false;

        // Full refresh rate NETCAM clustering & spring physics (disabled in wallpaper mode)
        const dtNetcam = Math.min(
          0.05,
          Math.max(0.001, (now - lastNetcamTs) / 1000),
        );
        lastNetcamTs = now;
        if (
          !isWp &&
          !document.hidden &&
          !isMrt &&
          layersRef.current.netcamCctv &&
          netcamsRef.current.length > 0
        ) {
          const curZoom = map.getZoom();
          if (
            Math.abs(curZoom - lastNetcamZoom) > 0.001 ||
            netcamCluster.isAnimating ||
            netcamTickRef.current === 0
          ) {
            netcamCluster.update(
              dtNetcam,
              netcamsRef.current,
              curZoom,
              elevationScaleRef.current,
              selectedNetcamIdRef.current,
            );
            netcamTickRef.current += 1;
            lastNetcamZoom = curZoom;
            needsCompose = true;
          }
        }

        const shouldAnimateCity =
          !isMrt &&
          ((infra &&
            layersRef.current.elevatedHighways &&
            layersRef.current.trafficPulse) ||
            Boolean(lmAnim || flights || (wTimeline && layersRef.current.weatherClouds)));
        const shouldAnimateMrt = isMrt && Boolean(mrtTrains);
        const skipAmbientWhileMoving =
          perfTierRef.current === 'eco' && (map.isMoving() || map.isZooming());

        const targetIntervalMs = isWp
          ? Math.max(
              perfCfg.animIntervalMs,
              Math.round(1000 / Math.max(10, wallpaperFpsCapRef.current)),
            )
          : perfCfg.animIntervalMs;

        if (
          !document.hidden &&
          !skipAmbientWhileMoving &&
          (shouldAnimateCity || shouldAnimateMrt) &&
          now - lastAnimTs >= targetIntervalMs
        ) {
          lastAnimTs = now;
          const elapsed = (now - startTime) / 1000;
          if (!isMrt) {
            if (
              infra &&
              layersRef.current.elevatedHighways &&
              layersRef.current.trafficPulse
            ) {
              infra.pulses.update(elapsed, elevationScaleRef.current);
            }
            lmAnim?.update(elapsed, elevationScaleRef.current);
            flights?.update(elapsed, elevationScaleRef.current);

            if (wTimeline && wTimeline.frames.length > 0) {
              const maxIdx = wTimeline.frames.length - 1;
              const clamped = Math.max(0, Math.min(maxIdx, wPlayhead));
              const idx0 = Math.floor(clamped);
              const idx1 = Math.min(maxIdx, idx0 + 1);
              const frac = clamped - idx0;
              const fr0 = wTimeline.frames[idx0];
              const fr1 = wTimeline.frames[idx1];
              const activeCells = (frac > 0.5 ? fr1 : fr0).rainCells;

              cloudsLayer?.setFrames(fr0, fr1, frac);
              cloudsLayer?.setState({
                visible: layersRef.current.weatherClouds,
                timeSec: elapsed,
                zoom: map.getZoom(),
                windU: wTimeline.windU,
                windV: wTimeline.windV,
                elevationScale: elevationScaleRef.current,
              });

              if (
                perfCfg.allowCyberRain &&
                layersRef.current.weatherClouds &&
                layersRef.current.cyberRain
              ) {
                cyberRain?.update(
                  elapsed,
                  elevationScaleRef.current,
                  activeCells,
                  wTimeline.windU,
                  wTimeline.windV,
                );
              } else {
                cyberRain?.update(elapsed, 0, [], 0, 0);
              }
            } else {
              cloudsLayer?.setState({
                visible: false,
                timeSec: elapsed,
                zoom: map.getZoom(),
                windU: 0,
                windV: 0,
                elevationScale: elevationScaleRef.current,
              });
            }

            animTickRef.current += 1;
          } else if (mrtTrains) {
            cloudsLayer?.setState({
              visible: false,
              timeSec: elapsed,
              zoom: map.getZoom(),
              windU: 0,
              windV: 0,
              elevationScale: elevationScaleRef.current,
            });
            mrtTrains.update(elapsed, mrtLineFilterRef.current);
            animTickRef.current += 1;
          }
          needsCompose = true;
        }

        if (needsCompose) {
          composeOverlayLayers();
          map.triggerRepaint();
        }

        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);

        cleanupInner = () => {
          cancelAnimationFrame(rafId);
          if (telemetryTimer !== null) clearTimeout(telemetryTimer);
          overlay.finalize();
          overlayRef.current = null;
          map.remove();
          mapRef.current = null;
          isLoadedRef.current = false;
        };
      };

      const needsMainThreadGeojson =
        isWpInit ||
        (typeof window !== 'undefined' && window.location.protocol === 'file:');

      if (needsMainThreadGeojson) {
        void preloadLocalGeojsonSources(abortController.signal)
          .then((preloaded) => setupMap(preloaded))
          .catch((err) => {
            if ((err as Error).name !== 'AbortError') {
              console.error('Failed to preload local GeoJSON for wallpaper mode:', err);
              setupMap();
            }
          });
      } else {
        setupMap();
      }

      return () => {
        disposed = true;
        abortController.abort();
        cleanupInner?.();
      };
    }, []);

    // Smooth synchronized camera tilt + 3D extrusion tween
    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;

      const target = CAMERA_MODES[cameraMode];
      const duration = 720;
      map.easeTo({
        pitch: target.pitch,
        bearing: target.bearing,
        duration,
        easing: easeInOutCubic,
        essential: true,
      });

      const fromScale = elevationScaleRef.current;
      const toScale = cameraMode === 'isometric' ? 1 : 0;
      if (Math.abs(fromScale - toScale) < 0.001) return;

      let animId = 0;
      const startTs = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - startTs) / duration);
        const eased = easeInOutCubic(t);
        const nextScale = fromScale + (toScale - fromScale) * eased;
        elevationScaleRef.current = nextScale;
        infraRef.current?.pulses.update(now / 1000, nextScale);
        landmarkAnimRef.current?.update(now / 1000, nextScale);
        changiFlightsRef.current?.update(now / 1000, nextScale);
        if (layersRef.current.netcamCctv && netcamsRef.current.length > 0) {
          netcamClusterRef.current.update(
            0.016,
            netcamsRef.current,
            map.getZoom(),
            nextScale,
            selectedNetcamIdRef.current,
          );
          netcamTickRef.current += 1;
        }
        animTickRef.current += 1;
        rebuildStaticLayers(nextScale);
        map.triggerRepaint();
        if (t < 1) {
          animId = requestAnimationFrame(step);
        }
      };
      animId = requestAnimationFrame(step);
      return () => cancelAnimationFrame(animId);
    }, [cameraMode]);

    // Sync MapLibre + deck.gl static layers across structural filter, MRT mode, & perfTier changes
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !isLoadedRef.current) return;
      const cfg = getPerfConfig(perfTier);
      const isWp = wallpaperModeRef.current;
      const maxDpr = isWp
        ? perfTier === 'eco'
          ? 1.0
          : 1.25
        : cfg.maxPixelRatio;
      const nextDpr =
        typeof window !== 'undefined'
          ? Math.min(window.devicePixelRatio || 1, maxDpr)
          : 1;
      if (typeof map.setPixelRatio === 'function') {
        map.setPixelRatio(nextDpr);
      }
      cloudsLayerRef.current?.setQuality({
        fboScale: cfg.cloudFboScale,
        maxW: cfg.cloudMaxW,
        maxH: cfg.cloudMaxH,
        minIntervalMs: isWp
          ? Math.max(500, cfg.cloudIntervalMs)
          : cfg.cloudIntervalMs,
      });
      if (mapMode === 'mrt') {
        clearDistrictSelection(map);
        mrtTrainsRef.current?.update(performance.now() / 1000, mrtLineFilter);
      }
      applyMapState(map, layers, mapMode, mrtLineFilter);
      rebuildStaticLayers(elevationScaleRef.current);
      map.triggerRepaint();
    }, [layers, mapMode, mrtLineFilter, perfTier]);

    // Sync Phase 2 dynamic layers (Weather Timeline, Volumetric Clouds, NETCAM, Incidents) without rebuilding static 137k buildings
    useEffect(() => {
      const map = mapRef.current;
      if (!map || !isLoadedRef.current) return;
      const cfg = getPerfConfig(perfTier);
      if (weatherTimeline && weatherTimeline.frames.length > 0) {
        const maxIdx = weatherTimeline.frames.length - 1;
        const clamped = Math.max(0, Math.min(maxIdx, weatherPlayhead));
        const idx0 = Math.floor(clamped);
        const idx1 = Math.min(maxIdx, idx0 + 1);
        const frac = clamped - idx0;
        const fr0 = weatherTimeline.frames[idx0];
        const fr1 = weatherTimeline.frames[idx1];
        cloudsLayerRef.current?.setFrames(fr0, fr1, frac);
        cloudsLayerRef.current?.setState({
          visible: mapMode === 'city' && layers.weatherClouds,
          timeSec: performance.now() / 1000,
          zoom: map.getZoom(),
          windU: weatherTimeline.windU,
          windV: weatherTimeline.windV,
          elevationScale: elevationScaleRef.current,
        });
        if (
          cfg.allowCyberRain &&
          mapMode === 'city' &&
          layers.weatherClouds &&
          layers.cyberRain
        ) {
          cyberRainRef.current?.update(
            performance.now() / 1000,
            elevationScaleRef.current,
            (frac > 0.5 ? fr1 : fr0).rainCells,
            weatherTimeline.windU,
            weatherTimeline.windV,
          );
        } else {
          cyberRainRef.current?.update(performance.now() / 1000, 0, [], 0, 0);
        }
      } else {
        cloudsLayerRef.current?.setState({
          visible: false,
          timeSec: performance.now() / 1000,
          zoom: map.getZoom(),
          windU: 0,
          windV: 0,
          elevationScale: elevationScaleRef.current,
        });
      }
      if (mapMode === 'city' && layers.netcamCctv) {
        netcamClusterRef.current.update(
          0.016,
          netcams,
          map.getZoom(),
          elevationScaleRef.current,
          selectedNetcamId,
        );
        netcamTickRef.current += 1;
      }
      composeOverlayLayers();
      map.triggerRepaint();
    }, [weatherTimeline, weatherPlayhead, netcams, selectedNetcamId, ltaIncidents, mapMode, perfTier, layers.weatherClouds, layers.cyberRain, layers.netcamCctv, layers.trafficIncidents]);

    return (
      <div
        ref={containerRef}
        className={`absolute inset-0 w-full h-full ${wallpaperMode ? 'cursor-default' : 'cursor-crosshair'}`}
        aria-label="Singapore 3D Tactical Map"
      />
    );
  },
);

const CITY_ROAD_OPACITY: Record<string, unknown> = {
  'road-tunnel': 0.48,
  'road-service': 0.22,
  'road-local-casing': ['interpolate', ['linear'], ['zoom'], 11, 0.22, 14.5, 0.68],
  'road-tertiary-casing': 0.78,
  'road-ramp-casing': 0.88,
  'road-secondary-casing': 0.84,
  'road-primary-casing': 0.9,
  'road-trunk-casing': 0.92,
  'road-motorway-casing': 0.94,
  'road-local-fill': ['interpolate', ['linear'], ['zoom'], 11, 0.2, 14.5, 0.78],
  'road-tertiary-fill': 0.88,
  'road-ramp-fill': 0.96,
  'road-secondary-fill': 0.96,
  'road-primary-fill': 0.98,
  'road-trunk-fill': 0.98,
  'road-motorway-fill': 0.98,
  'road-expressway-center': 0.52,
  'park-paths': ['interpolate', ['linear'], ['zoom'], 11.5, 0.14, 15, 0.45],
};

function applyMapState(
  map: MapLibreMap,
  layers: LayerVisibilityState,
  mapMode: MapMode,
  mrtLineFilter: MrtLineFilter,
) {
  const isMrt = mapMode === 'mrt';

  for (const id of ROAD_LAYER_IDS) {
    setLayerVis(map, id, layers.cyberRoads);
  }
  const showFallbackBridges = layers.cyberRoads && !layers.elevatedHighways;
  for (const id of FALLBACK_HIGHWAY_LAYER_IDS) {
    setLayerVis(map, id, showFallbackBridges);
  }
  setLayerVis(map, 'district-labels', layers.sectorLabels);

  // Dim or restore base city layers when dedicated MRT Holo-Rail mode is active
  setPaint(map, 'landcover', 'fill-opacity', isMrt ? 0.22 : 0.9);
  setPaint(map, 'landuse', 'fill-opacity', isMrt ? 0.16 : 0.65);
  setPaint(map, 'aeroway-polygon', 'fill-opacity', isMrt ? 0.2 : 0.9);
  setPaint(map, 'aeroway-line', 'line-opacity', isMrt ? 0.18 : 0.8);
  setPaint(map, 'water-shoreline', 'line-opacity', isMrt ? 0.24 : 0.65);
  setPaint(map, 'waterway', 'line-opacity', isMrt ? 0.25 : 1.0);
  setPaint(map, 'sg-coastline-edge', 'line-opacity', isMrt ? 0.35 : 0.75);
  setPaint(map, 'district-labels', 'text-opacity', isMrt ? 0.24 : 0.86);

  for (const [id, origOpacity] of Object.entries(CITY_ROAD_OPACITY)) {
    setPaint(map, id, 'line-opacity', isMrt ? 0.14 : origOpacity);
  }
  setPaint(
    map,
    'road-labels',
    'text-opacity',
    isMrt
      ? 0.16
      : [
          'interpolate',
          ['linear'],
          ['zoom'],
          12,
          ['match', ['get', 'class'], ['motorway', 'trunk'], 0.88, 0],
          13.8,
          ['match', ['get', 'class'], ['motorway', 'trunk'], 0.92, 0.78],
        ],
  );
  setPaint(map, 'road-bridges-casing', 'line-opacity', isMrt ? 0.14 : 0.8);
  setPaint(map, 'road-bridges-fill', 'line-opacity', isMrt ? 0.14 : 0.85);

  // Dedicated MRT Holo-Rail layers (visible & full opacity only in MRT mode)
  for (const id of MRT_LAYER_IDS) {
    setLayerVis(map, id, isMrt);
  }

  if (isMrt) {
    const lineMatch =
      mrtLineFilter === 'ALL'
        ? true
        : (['==', ['get', 'code'], mrtLineFilter] as unknown);
    const stMatch =
      mrtLineFilter === 'ALL'
        ? true
        : (['in', mrtLineFilter, ['get', 'lineTag']] as unknown);

    setPaint(map, 'mrt-line-core', 'line-opacity', ['case', lineMatch, 1.0, 0.14]);
    setPaint(map, 'mrt-line-glow', 'line-opacity', ['case', lineMatch, 0.3, 0.03]);
    setPaint(map, 'mrt-station-dot', 'circle-opacity', ['case', stMatch, 1.0, 0.16]);
    setPaint(map, 'mrt-station-dot', 'circle-stroke-opacity', ['case', stMatch, 1.0, 0.16]);
    setPaint(map, 'mrt-station-interchange-ring', 'circle-opacity', ['case', stMatch, 1.0, 0.14]);
    setPaint(map, 'mrt-station-interchange-ring', 'circle-stroke-opacity', ['case', stMatch, 1.0, 0.14]);
    setPaint(map, 'mrt-station-labels', 'text-opacity', [
      'interpolate',
      ['linear'],
      ['zoom'],
      10.8,
      [
        'case',
        stMatch,
        ['case', ['get', 'isInterchange'], 1.0, 0],
        ['case', ['get', 'isInterchange'], 0.12, 0],
      ],
      12.2,
      ['case', stMatch, ['case', ['get', 'isLrt'], 0.85, 1.0], 0.12],
    ]);
  }
}
