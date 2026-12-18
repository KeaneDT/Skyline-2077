import type { NetcamCamera } from '../services/cctvService';

export interface NetcamRenderNode {
  id: string;
  kind: 'single' | 'cluster';
  lng: number;
  lat: number;
  stemZ: number;
  scale: number;
  opacity: number;
  baseSize: number;
  count: number;
  isActive: boolean;
  exiting: boolean;
  camera?: NetcamCamera;
  cameras?: NetcamCamera[];
  splitZoom: number;
}

export interface NetcamLinkBeam {
  source: [number, number, number];
  target: [number, number, number];
  color: [number, number, number, number];
}

export interface NetcamClusterSystem {
  renderNodes: NetcamRenderNode[];
  linkBeams: NetcamLinkBeam[];
  isAnimating: boolean;
  update(
    dtSec: number,
    cameras: NetcamCamera[],
    zoom: number,
    elevationScale: number,
    activeCamId: string | null,
  ): boolean;
}

interface NetcamIconDescriptor {
  id: string;
  url: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
}

interface SingleAnimState {
  id: string;
  camera: NetcamCamera;
  curLng: number;
  curLat: number;
  targetLng: number;
  targetLat: number;
  originLng: number;
  originLat: number;
  scale: number;
  targetScale: number;
  opacity: number;
  targetOpacity: number;
  exiting: boolean;
  linkedHubKey: string | null;
}

interface ClusterAnimState {
  key: string;
  cameras: NetcamCamera[];
  curLng: number;
  curLat: number;
  targetLng: number;
  targetLat: number;
  scale: number;
  scaleVel: number;
  targetScale: number;
  opacity: number;
  targetOpacity: number;
  exiting: boolean;
  splitZoom: number;
}

interface ClusterGroup {
  key: string;
  cameras: NetcamCamera[];
  lng: number;
  lat: number;
  splitZoom: number;
}

const SG_LAT_RAD = (1.35 * Math.PI) / 180;
const COS_SG_LAT = Math.cos(SG_LAT_RAD);
const METERS_PER_DEG_LAT = 111132.92;
const METERS_PER_DEG_LNG = 111319.49 * COS_SG_LAT;
const EARTH_METERS_PER_PX_Z0_SG = 156543.03392 * COS_SG_LAT;
const MERGE_SCREEN_RADIUS_PX = 44;
const SPLIT_ALL_ZOOM = 17.35;

const ICON_CACHE = new Map<string, NetcamIconDescriptor>();

function buildNetcamIconSvg(active: boolean): string {
  const stroke = active ? '#ff5a6c' : '#6ef7ff';
  const fill = active ? '#1b0a14' : '#050d1a';
  const body = '#ffffff';
  const lens = active ? '#ff7c88' : '#6ef7ff';
  const rec = '#ff3b52';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
    <polygon points="14,6 50,6 58,14 58,42 50,50 37,50 32,60 27,50 14,50 6,42 6,14" fill="none" stroke="${stroke}" stroke-opacity="0.34" stroke-width="6"/>
    <polygon points="14,6 50,6 58,14 58,42 50,50 37,50 32,60 27,50 14,50 6,42 6,14" fill="${fill}" fill-opacity="0.96" stroke="${stroke}" stroke-width="2.6"/>
    <polyline points="10,16 10,10 16,10" fill="none" stroke="#ffffff" stroke-opacity="0.85" stroke-width="1.8"/>
    <polyline points="48,10 54,10 54,16" fill="none" stroke="#ffffff" stroke-opacity="0.85" stroke-width="1.8"/>
    <rect x="16" y="21" width="22" height="15" rx="2" fill="none" stroke="${body}" stroke-width="2.4"/>
    <polygon points="38,25 48,20 48,37 38,32" fill="${stroke}"/>
    <circle cx="27" cy="28.5" r="4" fill="${lens}"/>
    <circle cx="48" cy="14" r="3.4" fill="${rec}"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function buildNetcamClusterSvg(count: number, active: boolean): string {
  const stroke = active ? '#ff5a6c' : '#6ef7ff';
  const fill = active ? '#1b0a14' : '#050d1a';
  const innerFill = active ? '#2b0f1d' : '#0a1c30';
  const rec = '#ff3b52';
  const label = `x${count}`;
  const fontSize = count >= 10 ? 17 : 19;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="76" height="68" viewBox="0 0 76 68">
    <polygon points="15,6 61,6 70,15 70,43 61,52 44,52 38,63 32,52 15,52 6,43 6,15" fill="none" stroke="${stroke}" stroke-opacity="0.30" stroke-width="7"/>
    <polygon points="15,6 61,6 70,15 70,43 61,52 44,52 38,63 32,52 15,52 6,43 6,15" fill="${fill}" fill-opacity="0.97" stroke="${stroke}" stroke-width="2.8"/>
    <polygon points="17,10 59,10 66,17 66,41 59,48 17,48 10,41 10,17" fill="${innerFill}" fill-opacity="0.88" stroke="${stroke}" stroke-opacity="0.45" stroke-width="1.2"/>
    <polyline points="11,18 11,11 18,11" fill="none" stroke="#ffffff" stroke-opacity="0.88" stroke-width="1.8"/>
    <polyline points="58,11 65,11 65,18" fill="none" stroke="#ffffff" stroke-opacity="0.88" stroke-width="1.8"/>
    <rect x="14" y="21" width="17" height="13" rx="2" fill="none" stroke="#ffffff" stroke-width="2.2"/>
    <polygon points="31,24.5 38,20.5 38,34.5 31,30.5" fill="${stroke}"/>
    <circle cx="22.5" cy="27.5" r="3.1" fill="${stroke}"/>
    <line x1="41" y1="17" x2="41" y2="41" stroke="${stroke}" stroke-opacity="0.42" stroke-width="1.2"/>
    <text x="53.5" y="34" text-anchor="middle" fill="#e9fbff" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${fontSize}" font-weight="800" letter-spacing="-0.5">${label}</text>
    <circle cx="60" cy="14.5" r="3.2" fill="${rec}"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function getNetcamNodeIcon(node: NetcamRenderNode): NetcamIconDescriptor {
  if (node.kind === 'cluster') {
    const key = `cluster:${node.count}:${node.isActive ? 1 : 0}`;
    let desc = ICON_CACHE.get(key);
    if (!desc) {
      desc = {
        id: key,
        url: buildNetcamClusterSvg(node.count, node.isActive),
        width: 76,
        height: 68,
        anchorX: 38,
        anchorY: 63,
      };
      ICON_CACHE.set(key, desc);
    }
    return desc;
  }

  const key = `single:${node.isActive ? 1 : 0}`;
  let desc = ICON_CACHE.get(key);
  if (!desc) {
    desc = {
      id: key,
      url: buildNetcamIconSvg(node.isActive),
      width: 64,
      height: 64,
      anchorX: 32,
      anchorY: 60,
    };
    ICON_CACHE.set(key, desc);
  }
  return desc;
}

export function metersPerPixelAtSg(zoom: number): number {
  return EARTH_METERS_PER_PX_Z0_SG / Math.pow(2, zoom);
}

export function mergeRadiusM(zoom: number): number {
  if (zoom >= SPLIT_ALL_ZOOM) return 0;
  return metersPerPixelAtSg(zoom) * MERGE_SCREEN_RADIUS_PX;
}

function distanceMetersSg(
  lngA: number,
  latA: number,
  lngB: number,
  latB: number,
): number {
  const dx = (lngA - lngB) * METERS_PER_DEG_LNG;
  const dy = (latA - latB) * METERS_PER_DEG_LAT;
  return Math.hypot(dx, dy);
}

function computeClusterSplitZoom(cameras: NetcamCamera[]): number {
  let maxDistM = 1;
  for (let i = 0; i < cameras.length; i += 1) {
    for (let j = i + 1; j < cameras.length; j += 1) {
      const d = distanceMetersSg(
        cameras[i].lng,
        cameras[i].lat,
        cameras[j].lng,
        cameras[j].lat,
      );
      if (d > maxDistM) maxDistM = d;
    }
  }
  // Solve mergeRadiusM(z) * 1.12 = maxDistM
  const neededPxM = maxDistM / (MERGE_SCREEN_RADIUS_PX * 1.12);
  const z = Math.log2(EARTH_METERS_PER_PX_Z0_SG / Math.max(0.05, neededPxM));
  return Math.max(12.5, Math.min(17.4, z));
}

function buildClusterGroups(
  cameras: NetcamCamera[],
  zoom: number,
  prevClusterKeyByCamId: Map<string, string>,
): {
  singles: NetcamCamera[];
  clusters: ClusterGroup[];
  nextClusterKeyByCamId: Map<string, string>;
} {
  const sorted = [...cameras].sort((a, b) => a.id.localeCompare(b.id));
  const n = sorted.length;
  const baseRadiusM = mergeRadiusM(zoom);
  const nextClusterKeyByCamId = new Map<string, string>();

  if (n === 0 || baseRadiusM <= 0) {
    return { singles: sorted, clusters: [], nextClusterKeyByCamId };
  }

  const parent = new Int32Array(n);
  for (let i = 0; i < n; i += 1) parent[i] = i;

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let cur = x;
    while (parent[cur] !== root) {
      const next = parent[cur];
      parent[cur] = root;
      cur = next;
    }
    return root;
  };

  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i += 1) {
    const camI = sorted[i];
    const prevI = prevClusterKeyByCamId.get(camI.id);
    for (let j = i + 1; j < n; j += 1) {
      const camJ = sorted[j];
      const samePrev =
        prevI !== undefined && prevI === prevClusterKeyByCamId.get(camJ.id);
      const thresholdM = samePrev ? baseRadiusM * 1.12 : baseRadiusM * 0.94;
      if (
        distanceMetersSg(camI.lng, camI.lat, camJ.lng, camJ.lat) <= thresholdM
      ) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, NetcamCamera[]>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    let list = groups.get(root);
    if (!list) {
      list = [];
      groups.set(root, list);
    }
    list.push(sorted[i]);
  }

  const singles: NetcamCamera[] = [];
  const clusters: ClusterGroup[] = [];

  for (const list of groups.values()) {
    if (list.length === 1) {
      singles.push(list[0]);
      continue;
    }
    let sumLng = 0;
    let sumLat = 0;
    for (const c of list) {
      sumLng += c.lng;
      sumLat += c.lat;
    }
    const key = list.map((c) => c.id).join('|');
    for (const c of list) {
      nextClusterKeyByCamId.set(c.id, key);
    }
    clusters.push({
      key,
      cameras: list,
      lng: sumLng / list.length,
      lat: sumLat / list.length,
      splitZoom: computeClusterSplitZoom(list),
    });
  }

  return { singles, clusters, nextClusterKeyByCamId };
}

export function createNetcamClusterSystem(): NetcamClusterSystem {
  const singleStates = new Map<string, SingleAnimState>();
  const clusterStates = new Map<string, ClusterAnimState>();
  const prevClusterKeyByCamId = new Map<string, string>();
  const lastClusterCentroidByCamId = new Map<string, [number, number]>();
  let initialized = false;

  const system: NetcamClusterSystem = {
    renderNodes: [],
    linkBeams: [],
    isAnimating: false,

    update(dtSec, cameras, zoom, elevationScale, activeCamId) {
      const dt = Math.max(0.001, Math.min(0.05, dtSec));
      const { singles, clusters, nextClusterKeyByCamId } = buildClusterGroups(
        cameras,
        zoom,
        prevClusterKeyByCamId,
      );

      if (cameras.length === 0) {
        singleStates.clear();
        clusterStates.clear();
        prevClusterKeyByCamId.clear();
        lastClusterCentroidByCamId.clear();
        system.renderNodes.length = 0;
        system.linkBeams.length = 0;
        system.isAnimating = false;
        initialized = false;
        return false;
      }

      const activeSingleIds = new Set<string>();
      const activeClusterMap = new Map<string, ClusterGroup>();
      for (const c of clusters) activeClusterMap.set(c.key, c);

      // 1. Update or spawn active single camera states
      for (const cam of singles) {
        activeSingleIds.add(cam.id);
        let st = singleStates.get(cam.id);
        const parentCentroid = lastClusterCentroidByCamId.get(cam.id);

        if (!st) {
          const spawnFromParent = initialized && parentCentroid !== undefined;
          st = {
            id: cam.id,
            camera: cam,
            curLng: spawnFromParent ? parentCentroid[0] : cam.lng,
            curLat: spawnFromParent ? parentCentroid[1] : cam.lat,
            targetLng: cam.lng,
            targetLat: cam.lat,
            originLng: spawnFromParent ? parentCentroid[0] : cam.lng,
            originLat: spawnFromParent ? parentCentroid[1] : cam.lat,
            scale: spawnFromParent ? 0.22 : 1,
            targetScale: 1,
            opacity: spawnFromParent ? 0.12 : 1,
            targetOpacity: 1,
            exiting: false,
            linkedHubKey: null,
          };
          singleStates.set(cam.id, st);
        } else {
          st.camera = cam;
          if (st.exiting) {
            st.originLng = st.curLng;
            st.originLat = st.curLat;
          }
          st.targetLng = cam.lng;
          st.targetLat = cam.lat;
          st.targetScale = 1;
          st.targetOpacity = 1;
          st.exiting = false;
          st.linkedHubKey = null;
        }
      }

      // 2. Mark single cameras that are docking into clusters (or dropped) as exiting
      for (const [id, st] of singleStates) {
        if (activeSingleIds.has(id)) continue;
        const targetClusterKey = nextClusterKeyByCamId.get(id);
        const targetCluster = targetClusterKey
          ? activeClusterMap.get(targetClusterKey)
          : undefined;

        if (targetCluster) {
          if (!st.exiting) {
            st.originLng = st.curLng;
            st.originLat = st.curLat;
          }
          st.targetLng = targetCluster.lng;
          st.targetLat = targetCluster.lat;
          st.targetScale = 0;
          st.targetOpacity = 0;
          st.exiting = true;
          st.linkedHubKey = targetCluster.key;
        } else {
          st.targetScale = 0;
          st.targetOpacity = 0;
          st.exiting = true;
          st.linkedHubKey = null;
        }
      }

      // 3. Update or spawn active cluster hub states
      for (const grp of clusters) {
        let cst = clusterStates.get(grp.key);
        if (!cst) {
          cst = {
            key: grp.key,
            cameras: grp.cameras,
            curLng: grp.lng,
            curLat: grp.lat,
            targetLng: grp.lng,
            targetLat: grp.lat,
            scale: initialized ? 0.3 : 1,
            scaleVel: initialized ? 3.2 : 0,
            targetScale: 1,
            opacity: initialized ? 0.2 : 1,
            targetOpacity: 1,
            exiting: false,
            splitZoom: grp.splitZoom,
          };
          clusterStates.set(grp.key, cst);
        } else {
          cst.cameras = grp.cameras;
          cst.targetLng = grp.lng;
          cst.targetLat = grp.lat;
          cst.targetScale = 1;
          cst.targetOpacity = 1;
          cst.exiting = false;
          cst.splitZoom = grp.splitZoom;
        }
      }

      // 4. Mark dissolved clusters as exiting
      for (const [key, cst] of clusterStates) {
        if (activeClusterMap.has(key)) continue;
        cst.targetScale = 0;
        cst.targetOpacity = 0;
        cst.exiting = true;
      }

      // Update previous cluster membership + centroid lookup for next frame
      prevClusterKeyByCamId.clear();
      for (const [camId, key] of nextClusterKeyByCamId) {
        prevClusterKeyByCamId.set(camId, key);
        const grp = activeClusterMap.get(key);
        if (grp) {
          lastClusterCentroidByCamId.set(camId, [grp.lng, grp.lat]);
        }
      }

      // 5. Integrate smooth spring physics
      const posK = 1 - Math.exp(-13 * dt);
      const scaleK = 1 - Math.exp(-14 * dt);
      let anyAnimating = false;

      const singleStemZ = 62 * elevationScale;
      const clusterStemZ = 70 * elevationScale;

      const nodes: NetcamRenderNode[] = [];
      const beams: NetcamLinkBeam[] = [];

      for (const [id, st] of singleStates) {
        st.curLng += (st.targetLng - st.curLng) * posK;
        st.curLat += (st.targetLat - st.curLat) * posK;
        st.scale += (st.targetScale - st.scale) * scaleK;
        st.opacity += (st.targetOpacity - st.opacity) * scaleK;

        if (st.exiting && st.scale < 0.03 && st.opacity < 0.03) {
          singleStates.delete(id);
          continue;
        }

        const posErr =
          Math.abs(st.targetLng - st.curLng) + Math.abs(st.targetLat - st.curLat);
        const scaleErr = Math.abs(st.targetScale - st.scale);
        const opErr = Math.abs(st.targetOpacity - st.opacity);
        if (st.exiting || posErr > 1e-6 || scaleErr > 0.008 || opErr > 0.008) {
          anyAnimating = true;
        } else {
          st.curLng = st.targetLng;
          st.curLat = st.targetLat;
          st.scale = st.targetScale;
          st.opacity = st.targetOpacity;
        }

        const isActive = st.id === activeCamId;

        // Emit transient cyberpunk docking/splitting holo-link beam while gliding
        const hubLng = st.exiting ? st.targetLng : st.originLng;
        const hubLat = st.exiting ? st.targetLat : st.originLat;
        const hubDistM = distanceMetersSg(st.curLng, st.curLat, hubLng, hubLat);
        const remDistM = distanceMetersSg(
          st.curLng,
          st.curLat,
          st.targetLng,
          st.targetLat,
        );
        if (hubDistM > 3 && (remDistM > 5 || st.scale < 0.96 || st.exiting)) {
          const beamAlpha = Math.round(
            210 * Math.max(0.15, Math.sin(Math.min(1, st.scale) * Math.PI * 0.85)),
          );
          beams.push({
            source: [st.curLng, st.curLat, singleStemZ],
            target: [hubLng, hubLat, clusterStemZ],
            color: isActive
              ? [255, 90, 108, beamAlpha]
              : [110, 247, 255, beamAlpha],
          });
        }

        nodes.push({
          id: `single:${st.id}`,
          kind: 'single',
          lng: st.curLng,
          lat: st.curLat,
          stemZ: singleStemZ,
          scale: st.scale,
          opacity: st.opacity,
          baseSize: isActive ? 44 : 36,
          count: 1,
          isActive,
          exiting: st.exiting,
          camera: st.camera,
          splitZoom: zoom,
        });
      }

      for (const [key, cst] of clusterStates) {
        cst.curLng += (cst.targetLng - cst.curLng) * posK;
        cst.curLat += (cst.targetLat - cst.curLat) * posK;

        if (!cst.exiting) {
          // Lightly underdamped spring for tactile docking bloom (max ~1.06)
          const force = (cst.targetScale - cst.scale) * 210 - cst.scaleVel * 24;
          cst.scaleVel += force * dt;
          cst.scale = Math.max(0, cst.scale + cst.scaleVel * dt);
        } else {
          cst.scaleVel = 0;
          cst.scale += (cst.targetScale - cst.scale) * scaleK;
        }
        cst.opacity += (cst.targetOpacity - cst.opacity) * scaleK;

        if (cst.exiting && cst.scale < 0.03 && cst.opacity < 0.03) {
          clusterStates.delete(key);
          continue;
        }

        const posErr =
          Math.abs(cst.targetLng - cst.curLng) +
          Math.abs(cst.targetLat - cst.curLat);
        const scaleErr = Math.abs(cst.targetScale - cst.scale);
        const opErr = Math.abs(cst.targetOpacity - cst.opacity);
        if (
          cst.exiting ||
          posErr > 1e-6 ||
          scaleErr > 0.008 ||
          Math.abs(cst.scaleVel) > 0.02 ||
          opErr > 0.008
        ) {
          anyAnimating = true;
        } else {
          cst.curLng = cst.targetLng;
          cst.curLat = cst.targetLat;
          cst.scale = cst.targetScale;
          cst.scaleVel = 0;
          cst.opacity = cst.targetOpacity;
        }

        const hasActive = cst.cameras.some((c) => c.id === activeCamId);

        nodes.push({
          id: `cluster:${cst.key}`,
          kind: 'cluster',
          lng: cst.curLng,
          lat: cst.curLat,
          stemZ: clusterStemZ,
          scale: cst.scale,
          opacity: cst.opacity,
          baseSize: hasActive ? 48 : 42,
          count: cst.cameras.length,
          isActive: hasActive,
          exiting: cst.exiting,
          cameras: cst.cameras,
          splitZoom: cst.splitZoom,
        });
      }

      // Draw exiting ghosts first so live hubs/cameras always sit crisply on top
      nodes.sort((a, b) => {
        if (a.exiting !== b.exiting) return a.exiting ? -1 : 1;
        if (a.isActive !== b.isActive) return a.isActive ? 1 : -1;
        if (a.kind !== b.kind) return a.kind === 'cluster' ? 1 : -1;
        return a.id.localeCompare(b.id);
      });

      system.renderNodes = nodes;
      system.linkBeams = beams;
      system.isAnimating = anyAnimating;
      initialized = true;
      return anyAnimating;
    },
  };

  return system;
}
