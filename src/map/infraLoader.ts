export interface RawStitchedBridge {
  p: Array<[number, number, number]>;
  w: number;
  k: 'road' | 'rail';
  ms?: number;
  me?: number;
}

export interface RawPierCapBox {
  a: [number, number];
  b: [number, number];
  dir: [number, number];
  zBot: number;
  zTop: number;
  thick: number;
}

export interface RawFlowRoute {
  p: Array<[number, number, number]>;
}

export interface MeshQuad3D {
  ring: Array<[number, number, number]>;
  color: [number, number, number, number];
}

export interface ShadowQuad {
  ring: Array<[number, number, number]>;
}

export interface BridgeCenterline {
  path: Array<[number, number, number]>;
  isRail: boolean;
}

export interface PreparedPier {
  pos: [number, number];
  height: number;
}

export interface PreparedPlinth {
  pos: [number, number];
}

export interface PreparedFlowRoute {
  points: Array<[number, number, number]>;
  cumDist: Float32Array;
  totalDist: number;
}

export interface TopoDot {
  pos: [number, number, number];
  color: [number, number, number, number];
}

export interface BioHexCell {
  ring: Array<[number, number, number]>;
  fill: [number, number, number, number];
  stroke: [number, number, number, number];
  elevation: number;
}

export interface TrafficStreakSegment {
  source: [number, number, number];
  target: [number, number, number];
  color: [number, number, number, number];
  width: number;
}

export interface PulseSystem {
  segments: TrafficStreakSegment[];
  update: (timeSec: number, elevationScale: number) => void;
}

export interface SgInfraDataset {
  bridgeMeshQuads: MeshQuad3D[];
  shadowQuads: ShadowQuad[];
  bridgeCenterlines: BridgeCenterline[];
  pylons: PreparedPier[];
  plinths: PreparedPlinth[];
  pulses: PulseSystem;
  nature: {
    topoContours: Array<Array<[number, number, number]>>;
    topoDots: TopoDot[];
    bioHexes: BioHexCell[];
  };
}

function lerpColor(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number,
): [number, number, number, number] {
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * t),
    Math.round(c1[1] + (c2[1] - c1[1]) * t),
    Math.round(c1[2] + (c2[2] - c1[2]) * t),
    255,
  ];
}

function closedQuad(
  v0: [number, number, number],
  v1: [number, number, number],
  v2: [number, number, number],
  v3: [number, number, number],
): Array<[number, number, number]> {
  return [v0, v1, v2, v3, v0];
}

function buildBridgeQuads(
  bridges: RawStitchedBridge[],
  pierCaps: RawPierCapBox[],
): {
  bridgeMeshQuads: MeshQuad3D[];
  shadowQuads: ShadowQuad[];
  bridgeCenterlines: BridgeCenterline[];
} {
  const bridgeMeshQuads: MeshQuad3D[] = [];
  const shadowQuads: ShadowQuad[] = [];
  const bridgeCenterlines: BridgeCenterline[] = [];

  for (const b of bridges) {
    const pts = b.p;
    if (pts.length < 2) continue;
    const isRail = b.k === 'rail';
    const halfW = b.w * 0.5;

    const leftXY: Array<[number, number]> = [];
    const rightXY: Array<[number, number]> = [];
    const segNormals: Array<[number, number]> = [];

    for (let i = 0; i < pts.length; i++) {
      const pPrev = pts[Math.max(0, i - 1)];
      const pCur = pts[i];
      const pNext = pts[Math.min(pts.length - 1, i + 1)];

      let dx1 = (pCur[0] - pPrev[0]) * 111320;
      let dy1 = (pCur[1] - pPrev[1]) * 110574;
      const len1 = Math.hypot(dx1, dy1);
      if (len1 > 1e-4) {
        dx1 /= len1;
        dy1 /= len1;
      }

      let dx2 = (pNext[0] - pCur[0]) * 111320;
      let dy2 = (pNext[1] - pCur[1]) * 110574;
      const len2 = Math.hypot(dx2, dy2);
      if (len2 > 1e-4) {
        dx2 /= len2;
        dy2 /= len2;
      }

      let nx = 0;
      let ny = 1;
      let miterScale = 1;

      if (len1 > 1e-4 && len2 > 1e-4) {
        const n1x = -dy1;
        const n1y = dx1;
        const n2x = -dy2;
        const n2y = dx2;
        let mx = n1x + n2x;
        let my = n1y + n2y;
        const mLen = Math.hypot(mx, my);
        if (mLen > 1e-4) {
          mx /= mLen;
          my /= mLen;
          const dot = mx * n1x + my * n1y;
          miterScale = Math.min(1.35, 1 / Math.max(0.55, dot));
          nx = mx;
          ny = my;
        } else {
          nx = n1x;
          ny = n1y;
        }
      } else if (len2 > 1e-4) {
        nx = -dy2;
        ny = dx2;
      } else if (len1 > 1e-4) {
        nx = -dy1;
        ny = dx1;
      }

      // Gentle taper at ground merge or Y-ramp merge so 3D deck blends seamlessly
      const groundTaper = pCur[2] < 0.6 ? 0.96 : 1.0;
      const mergeTaper = (i === 0 && b.ms) || (i === pts.length - 1 && b.me) ? 0.86 : 1.0;
      const offM = halfW * miterScale * groundTaper * mergeTaper;
      const dLon = (nx * offM) / 111320;
      const dLat = (ny * offM) / 110574;

      leftXY.push([pCur[0] + dLon, pCur[1] + dLat]);
      rightXY.push([pCur[0] - dLon, pCur[1] - dLat]);
      segNormals.push([nx, ny]);
    }

    const deckColor: [number, number, number, number] = isRail
      ? [44, 38, 78, 255]
      : [21, 54, 74, 255];
    const railColor: [number, number, number, number] = isRail
      ? [116, 102, 182, 255]
      : [76, 152, 182, 255];

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const c = pts[i + 1];
      const segM = Math.hypot(
        (c[0] - a[0]) * 111320,
        (c[1] - a[1]) * 110574,
      );
      if (segM < 0.25) continue;

      const zTopA = a[2];
      const zTopB = c[2];
      const railMulA = i === 0 && b.ms ? 0 : 1;
      const railMulB = i + 1 === pts.length - 1 && b.me ? 0 : 1;
      const zBotA = Math.max(0.05, zTopA - Math.min(1.9, zTopA * 0.45));
      const zBotB = Math.max(0.05, zTopB - Math.min(1.9, zTopB * 0.45));
      const zRailA = zTopA + Math.min(0.85, zTopA * 0.22) * railMulA;
      const zRailB = zTopB + Math.min(0.85, zTopB * 0.22) * railMulB;

      const la = leftXY[i];
      const lb = leftXY[i + 1];
      const ra = rightXY[i];
      const rb = rightXY[i + 1];

      bridgeMeshQuads.push({
        ring: closedQuad(
          [la[0], la[1], zTopA],
          [ra[0], ra[1], zTopA],
          [rb[0], rb[1], zTopB],
          [lb[0], lb[1], zTopB],
        ),
        color: deckColor,
      });

      const n = segNormals[i];
      const sunDot = n[0] * 0.707 + n[1] * -0.707;
      const tLeft = (sunDot + 1) * 0.5;
      const tRight = 1 - tLeft;
      const fasciaDark: [number, number, number] = isRail
        ? [34, 28, 64]
        : [18, 44, 62];
      const fasciaLit: [number, number, number] = isRail
        ? [82, 72, 138]
        : [54, 118, 148];

      if (zTopA - zBotA > 0.12 || zTopB - zBotB > 0.12) {
        bridgeMeshQuads.push({
          ring: closedQuad(
            [la[0], la[1], zBotA],
            [la[0], la[1], zTopA],
            [lb[0], lb[1], zTopB],
            [lb[0], lb[1], zBotB],
          ),
          color: lerpColor(fasciaDark, fasciaLit, tLeft),
        });
        bridgeMeshQuads.push({
          ring: closedQuad(
            [ra[0], ra[1], zTopA],
            [ra[0], ra[1], zBotA],
            [rb[0], rb[1], zBotB],
            [rb[0], rb[1], zTopB],
          ),
          color: lerpColor(fasciaDark, fasciaLit, tRight),
        });
      }

      if (zRailA - zTopA > 0.06 || zRailB - zTopB > 0.06) {
        bridgeMeshQuads.push({
          ring: closedQuad(
            [la[0], la[1], zTopA],
            [la[0], la[1], zRailA],
            [lb[0], lb[1], zRailB],
            [lb[0], lb[1], zTopB],
          ),
          color: railColor,
        });
        bridgeMeshQuads.push({
          ring: closedQuad(
            [ra[0], ra[1], zRailA],
            [ra[0], ra[1], zTopA],
            [rb[0], rb[1], zTopB],
            [rb[0], rb[1], zRailB],
          ),
          color: railColor,
        });
      }

      if (zTopA >= 2.2 || zTopB >= 2.2) {
        const sLonA = (zTopA * 0.55) / 111320;
        const sLatA = -(zTopA * 0.55) / 110574;
        const sLonB = (zTopB * 0.55) / 111320;
        const sLatB = -(zTopB * 0.55) / 110574;

        shadowQuads.push({
          ring: closedQuad(
            [la[0] + sLonA, la[1] + sLatA, 0.08],
            [ra[0] + sLonA, ra[1] + sLatA, 0.08],
            [rb[0] + sLonB, rb[1] + sLatB, 0.08],
            [lb[0] + sLonB, lb[1] + sLatB, 0.08],
          ),
        });
      }
    }

    const cStart = b.ms && pts.length > 2 ? 1 : 0;
    const cEnd = b.me && pts.length > 2 ? pts.length - 1 : pts.length;
    bridgeCenterlines.push({
      path: pts.slice(cStart, cEnd).map(([lon, lat, z]) => [lon, lat, z + 0.2]),
      isRail,
    });
  }

  const capTopColor: [number, number, number, number] = [128, 44, 52, 255];
  const capLitWall: [number, number, number, number] = [114, 38, 46, 255];
  const capDarkWall: [number, number, number, number] = [78, 24, 32, 255];

  for (const cap of pierCaps) {
    const hLon = (cap.dir[0] * cap.thick * 0.5) / 111320;
    const hLat = (cap.dir[1] * cap.thick * 0.5) / 110574;
    const a1: [number, number] = [cap.a[0] + hLon, cap.a[1] + hLat];
    const a2: [number, number] = [cap.a[0] - hLon, cap.a[1] - hLat];
    const b1: [number, number] = [cap.b[0] + hLon, cap.b[1] + hLat];
    const b2: [number, number] = [cap.b[0] - hLon, cap.b[1] - hLat];
    const z0 = cap.zBot;
    const z1 = cap.zTop;

    bridgeMeshQuads.push(
      {
        ring: closedQuad(
          [a1[0], a1[1], z1],
          [b1[0], b1[1], z1],
          [b2[0], b2[1], z1],
          [a2[0], a2[1], z1],
        ),
        color: capTopColor,
      },
      {
        ring: closedQuad(
          [a1[0], a1[1], z0],
          [b1[0], b1[1], z0],
          [b1[0], b1[1], z1],
          [a1[0], a1[1], z1],
        ),
        color: capLitWall,
      },
      {
        ring: closedQuad(
          [b2[0], b2[1], z0],
          [a2[0], a2[1], z0],
          [a2[0], a2[1], z1],
          [b2[0], b2[1], z1],
        ),
        color: capDarkWall,
      },
      {
        ring: closedQuad(
          [a2[0], a2[1], z0],
          [a1[0], a1[1], z0],
          [a1[0], a1[1], z1],
          [a2[0], a2[1], z1],
        ),
        color: capLitWall,
      },
      {
        ring: closedQuad(
          [b1[0], b1[1], z0],
          [b2[0], b2[1], z0],
          [b2[0], b2[1], z1],
          [b1[0], b1[1], z1],
        ),
        color: capDarkWall,
      },
    );
  }

  return { bridgeMeshQuads, shadowQuads, bridgeCenterlines };
}

export async function loadSgInfra(
  signal?: AbortSignal,
): Promise<SgInfraDataset> {
  const [hwRes, natRes] = await Promise.all([
    fetch('./data/sg-highways-3d.json', { signal }),
    fetch('./data/sg-nature.json', { signal }),
  ]);

  if (!hwRes.ok) throw new Error(`Highways load failed (${hwRes.status})`);
  if (!natRes.ok) throw new Error(`Nature load failed (${natRes.status})`);

  const [hwJson, natJson] = (await Promise.all([
    hwRes.json(),
    natRes.json(),
  ])) as [
    {
      bridges: RawStitchedBridge[];
      pylons: Array<[number, number, number]>;
      plinths: Array<[number, number]>;
      pierCaps: RawPierCapBox[];
      flowRoutes: RawFlowRoute[];
    },
    {
      topoDots: Array<[number, number, number]>;
      topoContours: Array<Array<[number, number]>>;
      bioHexes: Array<{
        r: Array<[number, number]>;
        f: number;
        t?: number;
        e?: number;
      }>;
    },
  ];

  const { bridgeMeshQuads, shadowQuads, bridgeCenterlines } = buildBridgeQuads(
    hwJson.bridges,
    hwJson.pierCaps,
  );

  const pylons: PreparedPier[] = hwJson.pylons.map(([lon, lat, height]) => ({
    pos: [lon, lat],
    height,
  }));

  const plinths: PreparedPlinth[] = hwJson.plinths.map(([lon, lat]) => ({
    pos: [lon, lat],
  }));

  const pulses = buildPulseSystem(hwJson.flowRoutes);

  const topoContours = natJson.topoContours.map((ring) =>
    ring.map(([lon, lat]): [number, number, number] => [lon, lat, 0.6]),
  );

  const topoDots: TopoDot[] = natJson.topoDots.map(([lon, lat, isForest]) => ({
    pos: [lon, lat, 0.9],
    color: isForest ? [54, 124, 118, 175] : [40, 95, 96, 130],
  }));

  const bioHexes: BioHexCell[] = natJson.bioHexes.map(({ r, f, t = 1, e = 0.5 }) => {
    const shadeBoost = t === 0 ? 8 : t === 1 ? 3 : 0;
    return {
      ring: r.map(([lon, lat]): [number, number, number] => [lon, lat, 0.25]),
      fill: f
        ? [16 + shadeBoost, 54 + shadeBoost, 54 + shadeBoost, t === 0 ? 115 : 88]
        : [14, 44 + shadeBoost, 48 + shadeBoost, 68],
      stroke:
        t === 0
          ? [52, 126, 118, 125]
          : t === 1
            ? [46, 112, 108, 105]
            : [42, 98, 96, 90],
      elevation: e,
    };
  });

  return {
    bridgeMeshQuads,
    shadowQuads,
    bridgeCenterlines,
    pylons,
    plinths,
    pulses,
    nature: {
      topoContours,
      topoDots,
      bioHexes,
    },
  };
}

function sampleRouteAt(
  r: PreparedFlowRoute,
  targetDist: number,
  elevationScale: number,
): [number, number, number] {
  const clamped = Math.max(0, Math.min(r.totalDist, targetDist));
  let segIdx = 0;
  const cd = r.cumDist;
  while (segIdx < cd.length - 2 && cd[segIdx + 1] < clamped) {
    segIdx++;
  }
  const d0 = cd[segIdx];
  const d1 = cd[segIdx + 1];
  const span = Math.max(0.001, d1 - d0);
  const frac = (clamped - d0) / span;
  const p0 = r.points[segIdx];
  const p1 = r.points[segIdx + 1];
  const interpZ = p0[2] + (p1[2] - p0[2]) * frac;
  return [
    p0[0] + (p1[0] - p0[0]) * frac,
    p0[1] + (p1[1] - p0[1]) * frac,
    (interpZ + 0.55) * elevationScale,
  ];
}

function buildPulseSystem(rawRoutes: RawFlowRoute[]): PulseSystem {
  const routes: PreparedFlowRoute[] = [];
  for (const r of rawRoutes) {
    if (r.p.length < 2) continue;
    const cumDist = new Float32Array(r.p.length);
    let total = 0;
    for (let i = 1; i < r.p.length; i++) {
      const dx = (r.p[i][0] - r.p[i - 1][0]) * 111320;
      const dy = (r.p[i][1] - r.p[i - 1][1]) * 110574;
      total += Math.hypot(dx, dy);
      cumDist[i] = total;
    }
    if (total > 120) {
      routes.push({ points: r.p, cumDist, totalDist: total });
    }
  }

  const assignments: Array<{
    routeIdx: number;
    phase: number;
    speedMps: number;
    dir: 1 | -1;
  }> = [];

  for (let i = 0; i < routes.length; i++) {
    const r = routes[i];
    const perRoute = r.totalDist > 750 ? 2 : 1;
    for (let j = 0; j < perRoute; j++) {
      assignments.push({
        routeIdx: i,
        phase: ((i * 0.37 + j * 0.51) % 1 + 1) % 1,
        speedMps: 20 + ((i * 7 + j * 13) % 14),
        dir: j % 2 === 0 ? 1 : -1,
      });
    }
  }

  // 2 pre-allocated segments per vehicle: bright leading core (14m) + softer trailing wake (26m)
  const segments: TrafficStreakSegment[] = [];
  for (let i = 0; i < assignments.length; i++) {
    const isWarmAccent = i % 5 === 0;
    const coreColor: [number, number, number, number] = isWarmAccent
      ? [226, 128, 108, 220]
      : [128, 220, 246, 225];
    const wakeColor: [number, number, number, number] = isWarmAccent
      ? [184, 88, 76, 85]
      : [78, 168, 204, 85];

    segments.push(
      {
        source: [0, 0, 0],
        target: [0, 0, 0],
        color: coreColor,
        width: 2.2,
      },
      {
        source: [0, 0, 0],
        target: [0, 0, 0],
        color: wakeColor,
        width: 1.3,
      },
    );
  }

  const update = (timeSec: number, elevationScale: number) => {
    for (let i = 0; i < assignments.length; i++) {
      const a = assignments[i];
      const r = routes[a.routeIdx];
      let progress = ((a.phase + (timeSec * a.speedMps) / r.totalDist) % 1 + 1) % 1;
      if (a.dir === -1) progress = 1 - progress;
      const dHead = progress * r.totalDist;
      const dMid = dHead - a.dir * 14;
      const dTail = dHead - a.dir * 38;

      const pHead = sampleRouteAt(r, dHead, elevationScale);
      const pMid = sampleRouteAt(r, dMid, elevationScale);
      const pTail = sampleRouteAt(r, dTail, elevationScale);

      const sIdx = i * 2;
      segments[sIdx].source = pMid;
      segments[sIdx].target = pHead;
      segments[sIdx + 1].source = pTail;
      segments[sIdx + 1].target = pMid;
    }
  };

  update(0, 1);

  return {
    segments,
    update,
  };
}
