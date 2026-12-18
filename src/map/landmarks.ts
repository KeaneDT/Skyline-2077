import type { MeshQuad3D } from './infraLoader';

export interface LandmarkRibPath {
  path: Array<[number, number, number]>;
  color: [number, number, number, number];
  width: number;
}

export interface LandmarkColumn {
  pos: [number, number];
  height: number;
  radius: number;
  color: [number, number, number, number];
}

export interface StaticLandmarksData {
  quads: MeshQuad3D[];
  ribs: LandmarkRibPath[];
  columns: LandmarkColumn[];
}

export interface DynamicLineSegment {
  source: [number, number, number];
  target: [number, number, number];
  color: [number, number, number, number];
}

export interface DynamicPoint {
  pos: [number, number, number];
  color: [number, number, number, number];
  radius: number;
}

export interface DynamicPathItem {
  path: Array<[number, number, number]>;
  color: [number, number, number, number];
  width?: number;
}

export interface LandmarkAnimator {
  flyerSpokes: DynamicLineSegment[];
  stadiumBeams: DynamicLineSegment[];
  pulses: DynamicPoint[];
  stadiumRings: Array<{ path: Array<[number, number, number]>; color: [number, number, number, number] }>;
  ussGlobeRing: Array<{ path: Array<[number, number, number]>; color: [number, number, number, number] }>;
  waterStreams: DynamicPathItem[];
  update: (timeSec: number, elevationScale: number) => void;
}

const M_PER_DEG_LON = 111320;
const M_PER_DEG_LAT = 110574;

function toLngLat(
  oLon: number,
  oLat: number,
  dxM: number,
  dyM: number,
  rotRad = 0,
): [number, number] {
  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  const rx = dxM * c - dyM * s;
  const ry = dxM * s + dyM * c;
  return [oLon + rx / M_PER_DEG_LON, oLat + ry / M_PER_DEG_LAT];
}

function toLngLatZ(
  oLon: number,
  oLat: number,
  dxM: number,
  dyM: number,
  z: number,
  rotRad = 0,
): [number, number, number] {
  const [lon, lat] = toLngLat(oLon, oLat, dxM, dyM, rotRad);
  return [lon, lat, z];
}

function closedQuad(
  v0: [number, number, number],
  v1: [number, number, number],
  v2: [number, number, number],
  v3: [number, number, number],
): Array<[number, number, number]> {
  return [v0, v1, v2, v3, v0];
}

function pushPrismBoxFrame(
  quads: MeshQuad3D[],
  originLon: number,
  originLat: number,
  centerM: [number, number],
  rightAxis: [number, number],
  fwdAxis: [number, number],
  b0: [number, number, number, number], // [cN, cT, hN, hT] at z0
  b1: [number, number, number, number], // [cN, cT, hN, hT] at z1
  z0: number,
  z1: number,
  topCol: [number, number, number, number],
  litCol: [number, number, number, number],
  darkCol: [number, number, number, number],
) {
  const pt = (cN: number, cT: number, z: number): [number, number, number] => {
    const mx = centerM[0] + rightAxis[0] * cN + fwdAxis[0] * cT;
    const my = centerM[1] + rightAxis[1] * cN + fwdAxis[1] * cT;
    return [originLon + mx / M_PER_DEG_LON, originLat + my / M_PER_DEG_LAT, z];
  };

  const p00 = pt(b0[0] - b0[2], b0[1] - b0[3], z0);
  const p10 = pt(b0[0] + b0[2], b0[1] - b0[3], z0);
  const p11 = pt(b0[0] + b0[2], b0[1] + b0[3], z0);
  const p01 = pt(b0[0] - b0[2], b0[1] + b0[3], z0);

  const q00 = pt(b1[0] - b1[2], b1[1] - b1[3], z1);
  const q10 = pt(b1[0] + b1[2], b1[1] - b1[3], z1);
  const q11 = pt(b1[0] + b1[2], b1[1] + b1[3], z1);
  const q01 = pt(b1[0] - b1[2], b1[1] + b1[3], z1);

  quads.push(
    { ring: closedQuad(q00, q10, q11, q01), color: topCol },
    { ring: closedQuad(p00, p10, q10, q00), color: darkCol },
    { ring: closedQuad(p10, p11, q11, q10), color: litCol },
    { ring: closedQuad(p11, p01, q01, q11), color: litCol },
    { ring: closedQuad(p01, p00, q00, q01), color: darkCol },
  );
}

// --- 1. MARINA BAY SANDS (UNIFIED SPINE FRAME: 100% SEATED TOWERS + SLEEK HULL) ---
const MBS_ORIGIN = { lon: 103.86067, lat: 1.28366 }; // Exact OSM Tower 2 center
// Exact quadratic spline through T1(103.86025, 1.28269), T2(0,0), T3(103.86101, 1.28457)
const MBS_A: [number, number] = [42.3, 103.94];
const MBS_B: [number, number] = [-4.45, -3.32];

function mbsSpine(s: number): {
  posM: [number, number];
  fwd: [number, number];
  right: [number, number];
} {
  const px = MBS_A[0] * s + MBS_B[0] * s * s;
  const py = MBS_A[1] * s + MBS_B[1] * s * s;
  const dx = MBS_A[0] + 2 * MBS_B[0] * s;
  const dy = MBS_A[1] + 2 * MBS_B[1] * s;
  const len = Math.hypot(dx, dy) || 1;
  const tx = dx / len;
  const ty = dy / len;
  // right points ESE (Gardens side), -right points WNW (Marina Bay side)
  return {
    posM: [px, py],
    fwd: [tx, ty],
    right: [ty, -tx],
  };
}

function mbsPoint(s: number, offsetN: number, z: number): [number, number, number] {
  const sp = mbsSpine(s);
  const mx = sp.posM[0] + sp.right[0] * offsetN;
  const my = sp.posM[1] + sp.right[1] * offsetN;
  return [
    MBS_ORIGIN.lon + mx / M_PER_DEG_LON,
    MBS_ORIGIN.lat + my / M_PER_DEG_LAT,
    z,
  ];
}

function buildMarinaBaySands(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
) {
  // Build the 3 towers strictly in the spline frame at s = -1 (T1), 0 (T2), +1 (T3)
  for (const sPos of [-1, 0, 1]) {
    const sp = mbsSpine(sPos);
    const { posM, right, fwd } = sp;

    // 4 smooth vertical tiers for concave inward-curving twin legs (z: 0 -> 114m)
    const tiers = 4;
    for (let t = 0; t < tiers; t++) {
      const u0 = t / tiers;
      const u1 = (t + 1) / tiers;
      const z0 = u0 * 114;
      const z1 = u1 * 114;

      // Bay-side leg (WNW, -right) leans steeply East; East leg rises straighter
      const w0 = -20.5 + 14.5 * Math.pow(u0, 0.85);
      const w1 = -20.5 + 14.5 * Math.pow(u1, 0.85);
      const e0 = 15.5 - 10.0 * Math.pow(u0, 0.9);
      const e1 = 15.5 - 10.0 * Math.pow(u1, 0.9);

      const hT0 = 13.0 - u0 * 1.2;
      const hT1 = 13.0 - u1 * 1.2;

      pushPrismBoxFrame(
        quads,
        MBS_ORIGIN.lon,
        MBS_ORIGIN.lat,
        posM,
        right,
        fwd,
        [w0, 0, 5.2, hT0],
        [w1, 0, 5.0, hT1],
        z0,
        z1,
        [136, 52, 58, 255],
        [124, 46, 52, 255],
        [74, 22, 28, 255],
      );

      pushPrismBoxFrame(
        quads,
        MBS_ORIGIN.lon,
        MBS_ORIGIN.lat,
        posM,
        right,
        fwd,
        [e0, 0, 5.2, hT0],
        [e1, 0, 5.0, hT1],
        z0,
        z1,
        [136, 52, 58, 255],
        [130, 48, 54, 255],
        [80, 26, 32, 255],
      );
    }

    // Unified upper hotel shaft (z: 112m -> 193m): +/-10.2m wide (strictly narrower than SkyPark +/-20.5m)
    pushPrismBoxFrame(
      quads,
      MBS_ORIGIN.lon,
      MBS_ORIGIN.lat,
      posM,
      right,
      fwd,
      [-0.5, 0, 10.6, 11.8],
      [0, 0, 10.0, 11.4],
      112,
      193,
      [152, 58, 64, 255],
      [142, 54, 60, 255],
      [90, 28, 34, 255],
    );

    // Subtle crisp architectural atrium spines on north/south tower faces
    const pt = (cN: number, cT: number, z: number): [number, number, number] => [
      MBS_ORIGIN.lon + (posM[0] + right[0] * cN + fwd[0] * cT) / M_PER_DEG_LON,
      MBS_ORIGIN.lat + (posM[1] + right[1] * cN + fwd[1] * cT) / M_PER_DEG_LAT,
      z,
    ];
    ribs.push(
      {
        path: [pt(-26.0, -13, 0), pt(-11.3, -11.8, 114), pt(-10.5, -11.4, 193)],
        color: [176, 108, 114, 165],
        width: 1.0,
      },
      {
        path: [pt(21.0, 13, 0), pt(10.5, 11.8, 114), pt(10.5, 11.4, 193)],
        color: [176, 108, 114, 165],
        width: 1.0,
      },
    );
  }

  // Smooth Boat-Hull SkyPark (s = -1.28 stern -> +1.56 north cantilevered prow)
  const steps = 24;
  const sMin = -1.28;
  const sMax = 1.56;
  const leftEdge: Array<[number, number, number]> = [];
  const rightEdge: Array<[number, number, number]> = [];
  const hullThick: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const s = sMin + (sMax - sMin) * u;

    // Hull width strictly >= 20.5m over all 3 towers (s in [-1..+1]) so zero tower can protrude
    let halfW = 20.5;
    if (s < -1.04) {
      const p = (-1.04 - s) / 0.24;
      halfW = 20.5 * Math.sqrt(Math.max(0.08, 1 - p * p * 0.86));
    } else if (s > 1.06) {
      const p = (s - 1.06) / 0.5;
      halfW = 20.5 * Math.sqrt(Math.max(0.04, 1 - p * p * 0.96));
    } else {
      // Gentle ship-hull waist swelling to 22.5m over Tower 2
      halfW = 20.5 + Math.cos(s * 1.3) * 2.0;
    }

    // Subtle upward shear lift at the cantilevered north prow
    const prowLift = s > 1.05 ? ((s - 1.05) / 0.51) * 8.5 : 0;
    const zTop = 201 + prowLift;
    hullThick.push(s > 1.05 ? 7.8 - ((s - 1.05) / 0.51) * 2.5 : 8.4);

    leftEdge.push(mbsPoint(s, -halfW, zTop));
    rightEdge.push(mbsPoint(s, halfW, zTop));
  }

  for (let i = 0; i < steps; i++) {
    const l0 = leftEdge[i];
    const l1 = leftEdge[i + 1];
    const r0 = rightEdge[i];
    const r1 = rightEdge[i + 1];
    const t0 = hullThick[i];
    const t1 = hullThick[i + 1];

    const lb0: [number, number, number] = [l0[0], l0[1], l0[2] - t0];
    const lb1: [number, number, number] = [l1[0], l1[1], l1[2] - t1];
    const rb0: [number, number, number] = [r0[0], r0[1], r0[2] - t0];
    const rb1: [number, number, number] = [r1[0], r1[1], r1[2] - t1];

    quads.push(
      { ring: closedQuad(l0, r0, r1, l1), color: [164, 68, 74, 255] },
      { ring: closedQuad(lb0, l0, l1, lb1), color: [106, 36, 42, 255] },
      { ring: closedQuad(r0, rb0, rb1, r1), color: [134, 50, 56, 255] },
    );
  }

  // Dedicated Infinity Pool ribbon (Bay/West side along s = -0.78 .. +0.78)
  const poolSteps = 12;
  for (let i = 0; i < poolSteps; i++) {
    const s0 = -0.78 + (i / poolSteps) * 1.56;
    const s1 = -0.78 + ((i + 1) / poolSteps) * 1.56;
    quads.push({
      ring: closedQuad(
        mbsPoint(s0, -14.5, 201.6),
        mbsPoint(s0, -6.5, 201.6),
        mbsPoint(s1, -6.5, 201.6),
        mbsPoint(s1, -14.5, 201.6),
      ),
      color: [86, 178, 210, 255],
    });
  }

  // Closed sleek deck perimeter rib
  const prowPoint = mbsPoint(sMax, 0, 209.5);
  const sternLeft = leftEdge[0];
  const sternRight = rightEdge[0];
  ribs.push({
    path: [
      ...leftEdge.map(([x, y, z]) => [x, y, z + 0.35] as [number, number, number]),
      [prowPoint[0], prowPoint[1], prowPoint[2] + 0.35],
      ...[...rightEdge].reverse().map(([x, y, z]) => [x, y, z + 0.35] as [number, number, number]),
      [sternRight[0], sternRight[1], sternRight[2] + 0.35],
      [sternLeft[0], sternLeft[1], sternLeft[2] + 0.35],
    ],
    color: [122, 202, 228, 210],
    width: 1.4,
  });
}

// --- 2. ARTSCIENCE MUSEUM (AUTHENTIC CUPPED PEARL-SLATE LOTUS BOWL) ---
function buildArtScienceMuseum(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
) {
  const oLon = 103.85923;
  const oLat = 1.28614;

  // Reflection Lily Pond
  const pondPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 24; i++) {
    const ang = (i / 24) * Math.PI * 2;
    pondPts.push(toLngLatZ(oLon, oLat, Math.cos(ang) * 46, Math.sin(ang) * 46, 0.4));
  }
  quads.push({ ring: pondPts, color: [10, 32, 46, 255] });
  ribs.push({ path: pondPts, color: [68, 146, 176, 165], width: 1.1 });

  // Ground atrium drum + sculpted curved cupped lower bowl (20 segments, zero gap)
  const bowlRings = [
    { z: 0, r: 15 },
    { z: 8, r: 16 },
    { z: 14, r: 22 },
    { z: 19, r: 26 },
  ];
  const segs = 20;
  for (let l = 0; l < bowlRings.length - 1; l++) {
    const b0 = bowlRings[l];
    const b1 = bowlRings[l + 1];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const lit = 0.72 + ((Math.cos(a0 - 0.8) + 1) * 0.5) * 0.28;
      quads.push({
        ring: closedQuad(
          toLngLatZ(oLon, oLat, Math.cos(a0) * b0.r, Math.sin(a0) * b0.r, b0.z),
          toLngLatZ(oLon, oLat, Math.cos(a1) * b0.r, Math.sin(a1) * b0.r, b0.z),
          toLngLatZ(oLon, oLat, Math.cos(a1) * b1.r, Math.sin(a1) * b1.r, b1.z),
          toLngLatZ(oLon, oLat, Math.cos(a0) * b1.r, Math.sin(a0) * b1.r, b1.z),
        ),
        color: [Math.round(134 * lit), Math.round(148 * lit), Math.round(162 * lit), 255],
      });
    }
  }

  // Central flat cupped deck floor inside the bowl
  const innerFloor: Array<[number, number, number]> = [];
  for (let i = 0; i <= segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    innerFloor.push(toLngLatZ(oLon, oLat, Math.cos(ang) * 23, Math.sin(ang) * 23, 17));
  }
  quads.push({ ring: innerFloor, color: [88, 108, 124, 255] });

  // 10 thick, steeply upward-curving sculptural lotus fingers (NO flat outward spikes)
  const fingerHeights = [46, 34, 43, 32, 41, 30, 39, 32, 44, 35];
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2 + 0.12;
    const hPeak = fingerHeights[i];

    // Cross-radial thickness vectors
    const rx = Math.cos(ang);
    const ry = Math.sin(ang);
    const tx = -ry;
    const ty = rx;

    const pt = (r: number, side: number, z: number): [number, number, number] =>
      toLngLatZ(oLon, oLat, rx * r + tx * side, ry * r + ty * side, z);

    // Three lofted upward-curving sections from cupped rim (r=22..34, tilting up steeply!)
    const sec = [
      { rIn: 17, rOut: 25.5, hw: 6.2, z: 16 },
      { rIn: 21, rOut: 30.5, hw: 5.5, z: 16 + (hPeak - 16) * 0.48 },
      { rIn: 24, rOut: 33.2, hw: 4.4, z: hPeak },
    ];

    const colLit: [number, number, number, number] = [154, 170, 184, 255];
    const colMid: [number, number, number, number] = [126, 142, 158, 255];
    const colDark: [number, number, number, number] = [94, 108, 122, 255];

    for (let s = 0; s < sec.length - 1; s++) {
      const a = sec[s];
      const b = sec[s + 1];

      const aiL = pt(a.rIn, -a.hw, a.z);
      const aiR = pt(a.rIn, a.hw, a.z);
      const aoL = pt(a.rOut, -a.hw * 0.85, a.z);
      const aoR = pt(a.rOut, a.hw * 0.85, a.z);

      const biL = pt(b.rIn, -b.hw, b.z);
      const biR = pt(b.rIn, b.hw, b.z);
      const boL = pt(b.rOut, -b.hw * 0.85, b.z);
      const boR = pt(b.rOut, b.hw * 0.85, b.z);

      quads.push(
        { ring: closedQuad(aoL, aoR, boR, boL), color: colLit },
        { ring: closedQuad(aiR, aiL, biL, biR), color: colDark },
        { ring: closedQuad(aiL, aoL, boL, biL), color: colMid },
        { ring: closedQuad(aoR, aiR, biR, boR), color: colMid },
      );
    }

    // Skylight glass cap atop each lotus finger
    const top = sec[2];
    const t0 = pt(top.rIn, -top.hw, top.z);
    const t1 = pt(top.rOut, -top.hw * 0.85, top.z);
    const t2 = pt(top.rOut, top.hw * 0.85, top.z);
    const t3 = pt(top.rIn, top.hw, top.z);
    quads.push({ ring: closedQuad(t0, t1, t2, t3), color: [108, 178, 202, 255] });
    const l0: [number, number, number] = [t0[0], t0[1], t0[2] + 0.3];
    const l1: [number, number, number] = [t1[0], t1[1], t1[2] + 0.3];
    const l2: [number, number, number] = [t2[0], t2[1], t2[2] + 0.3];
    const l3: [number, number, number] = [t3[0], t3[1], t3[2] + 0.3];
    ribs.push({ path: [l0, l1, l2, l3, l0], color: [148, 212, 232, 185], width: 0.95 });
  }
}

// --- 3. SINGAPORE FLYER (AUTHENTIC 38° BEARING + TWIN RIMS + INNER TRUSS) ---
const FLYER_ORIGIN = { lon: 103.86313, lat: 1.28941 };
const FLYER_WHEEL_ROT = (38 * Math.PI) / 180;
const FLYER_HUB_Z = 90;
const FLYER_R = 74;

function flyerWheelPoint(angleRad: number, radius = FLYER_R, axialOffset = 0): [number, number, number] {
  const inPlane = Math.cos(angleRad) * radius;
  const z = FLYER_HUB_Z + Math.sin(angleRad) * radius;
  return toLngLatZ(FLYER_ORIGIN.lon, FLYER_ORIGIN.lat, inPlane, axialOffset, z, FLYER_WHEEL_ROT);
}

function buildSingaporeFlyer(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
) {
  const { lon, lat } = FLYER_ORIGIN;
  pushPrismBoxFrame(
    quads,
    lon,
    lat,
    [0, 0],
    [Math.cos(FLYER_WHEEL_ROT), Math.sin(FLYER_WHEEL_ROT)],
    [-Math.sin(FLYER_WHEEL_ROT), Math.cos(FLYER_WHEEL_ROT)],
    [0, 0, 50, 22],
    [0, 0, 48, 20],
    0,
    13,
    [98, 34, 40, 255],
    [82, 28, 34, 255],
    [54, 18, 24, 255],
  );

  for (const side of [-14, 14]) {
    const hub = toLngLatZ(lon, lat, 0, side, FLYER_HUB_Z, FLYER_WHEEL_ROT);
    const footA = toLngLatZ(lon, lat, -30, side * 1.25, 11, FLYER_WHEEL_ROT);
    const footB = toLngLatZ(lon, lat, 30, side * 1.25, 11, FLYER_WHEEL_ROT);
    ribs.push({ path: [footA, hub, footB], color: [164, 66, 72, 245], width: 3.2 });
  }
  ribs.push({
    path: [
      toLngLatZ(lon, lat, 0, -15, FLYER_HUB_Z, FLYER_WHEEL_ROT),
      toLngLatZ(lon, lat, 0, 15, FLYER_HUB_Z, FLYER_WHEEL_ROT),
    ],
    color: [120, 200, 226, 235],
    width: 2.8,
  });

  // Outer twin wheel rims + inner structural truss ring
  for (const axial of [-4.2, 4.2]) {
    const rim: Array<[number, number, number]> = [];
    for (let i = 0; i <= 42; i++) {
      rim.push(flyerWheelPoint((i / 42) * Math.PI * 2, FLYER_R, axial));
    }
    ribs.push({ path: rim, color: [108, 192, 220, 225], width: 2.1 });
  }
  const innerRim: Array<[number, number, number]> = [];
  for (let i = 0; i <= 42; i++) {
    innerRim.push(flyerWheelPoint((i / 42) * Math.PI * 2, FLYER_R - 6, 0));
  }
  ribs.push({ path: innerRim, color: [88, 158, 186, 175], width: 1.4 });
}

// --- 4. GARDENS BY THE BAY (HIGH-RES DOMES + HOURGLASS SUPERTREES + SKYWAY) ---
const SUPERTREE_COORDS: Array<{ lon: number; lat: number; h: number; r: number }> = [
  { lon: 103.86394, lat: 1.2820, h: 48, r: 17 },
  { lon: 103.86352, lat: 1.28238, h: 42, r: 15 },
  { lon: 103.86442, lat: 1.28228, h: 40, r: 15 },
  { lon: 103.86375, lat: 1.28152, h: 36, r: 13 },
  { lon: 103.86425, lat: 1.28162, h: 38, r: 14 },
  { lon: 103.86328, lat: 1.2819, h: 32, r: 12 },
  { lon: 103.86468, lat: 1.28182, h: 34, r: 13 },
  { lon: 103.86396, lat: 1.28258, h: 35, r: 13 },
  { lon: 103.86312, lat: 1.28255, h: 28, r: 11 },
  { lon: 103.86485, lat: 1.28248, h: 30, r: 11 },
  { lon: 103.86342, lat: 1.2812, h: 28, r: 11 },
  { lon: 103.8645, lat: 1.28125, h: 27, r: 11 },
  { lon: 103.86555, lat: 1.28145, h: 32, r: 12 },
  { lon: 103.86592, lat: 1.28175, h: 29, r: 11 },
  { lon: 103.86568, lat: 1.28208, h: 27, r: 10 },
  { lon: 103.8624, lat: 1.28145, h: 30, r: 11 },
  { lon: 103.86205, lat: 1.28172, h: 28, r: 10 },
  { lon: 103.86258, lat: 1.28192, h: 26, r: 10 },
];

function buildEllipticalDome(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
  oLon: number,
  oLat: number,
  rxM: number,
  ryM: number,
  heightM: number,
  rotDeg: number,
  glassColor: [number, number, number, number],
  ribColor: [number, number, number, number],
  rings = 8,
  slices = 28,
  plinthH = 3.5,
  zBase = 0,
) {
  const rot = (rotDeg * Math.PI) / 180;
  const ringPts: Array<Array<[number, number, number]>> = [];
  const ribPts: Array<Array<[number, number, number]>> = [];

  // Concrete base plinth skirt (z = zBase..zBase + plinthH)
  const base0: Array<[number, number, number]> = [];
  const base1: Array<[number, number, number]> = [];
  for (let s = 0; s <= slices; s++) {
    const theta = (s / slices) * Math.PI * 2;
    base0.push(toLngLatZ(oLon, oLat, Math.cos(theta) * (rxM + 2), Math.sin(theta) * (ryM + 2), zBase, rot));
    base1.push(toLngLatZ(oLon, oLat, Math.cos(theta) * rxM, Math.sin(theta) * ryM, zBase + plinthH, rot));
  }
  for (let s = 0; s < slices; s++) {
    quads.push({
      ring: closedQuad(base0[s], base0[s + 1], base1[s + 1], base1[s]),
      color: [56, 30, 38, 255],
    });
  }

  for (let r = 0; r <= rings; r++) {
    const phi = (r / rings) * (Math.PI / 2);
    const scale = Math.cos(phi);
    const z = zBase + plinthH + Math.sin(phi) * (heightM - plinthH);
    const row: Array<[number, number, number]> = [];
    const ribRow: Array<[number, number, number]> = [];
    for (let s = 0; s <= slices; s++) {
      const theta = (s / slices) * Math.PI * 2;
      row.push(
        toLngLatZ(
          oLon,
          oLat,
          Math.cos(theta) * rxM * scale,
          Math.sin(theta) * ryM * scale,
          z,
          rot,
        ),
      );
      ribRow.push(
        toLngLatZ(
          oLon,
          oLat,
          Math.cos(theta) * (rxM * 1.014) * scale,
          Math.sin(theta) * (ryM * 1.014) * scale,
          z + 0.4,
          rot,
        ),
      );
    }
    ringPts.push(row);
    ribPts.push(ribRow);
  }

  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < slices; s++) {
      const p0 = ringPts[r][s];
      const p1 = ringPts[r][s + 1];
      const p2 = ringPts[r + 1][s + 1];
      const p3 = ringPts[r + 1][s];
      const shade = 0.78 + (r / rings) * 0.28;
      const col: [number, number, number, number] = [
        Math.round(glassColor[0] * shade),
        Math.round(glassColor[1] * shade),
        Math.round(glassColor[2] * shade),
        255,
      ];
      if (r === rings - 1) {
        quads.push({ ring: [p0, p1, p2, p0], color: col });
      } else {
        quads.push({ ring: closedQuad(p0, p1, p2, p3), color: col });
      }
    }
  }

  for (let s = 0; s < slices; s += 2) {
    const arch: Array<[number, number, number]> = [];
    for (let r = 0; r <= rings; r++) {
      arch.push(ribPts[r][s]);
    }
    ribs.push({ path: arch, color: ribColor, width: 1.3 });
  }
  ribs.push({ path: ribPts[2], color: ribColor, width: 1.0 });
  ribs.push({ path: ribPts[5], color: ribColor, width: 0.9 });
}

function buildGardensByTheBay(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
) {
  // Flower Dome (clamshell conservatory)
  buildEllipticalDome(
    quads,
    ribs,
    103.86475,
    1.28460,
    84,
    54,
    38,
    -24,
    [22, 68, 80, 255],
    [104, 196, 210, 200],
    8,
    28,
  );
  // Cloud Forest (taller rounded glass mountain conservatory)
  buildEllipticalDome(
    quads,
    ribs,
    103.86600,
    1.28390,
    64,
    48,
    54,
    18,
    [24, 76, 88, 255],
    [112, 204, 218, 210],
    8,
    28,
  );

  // 18 Sculpted Hourglass Supertrees (root -> waist -> funnel -> solid 3D beveled crown lip, zero PathLayer z-fighting)
  const slices = 12;
  for (const st of SUPERTREE_COORDS) {
    const levels = [
      { z: 0, r: 6.2 },
      { z: st.h * 0.45, r: 3.4 },
      { z: st.h * 0.80, r: st.r * 0.65 },
      { z: st.h, r: st.r },
      { z: st.h + 1.2, r: st.r * 1.02 },
    ];
    const ringsPts: Array<Array<[number, number, number]>> = levels.map((lv) => {
      const row: Array<[number, number, number]> = [];
      for (let s = 0; s <= slices; s++) {
        const ang = (s / slices) * Math.PI * 2;
        row.push(toLngLatZ(st.lon, st.lat, Math.cos(ang) * lv.r, Math.sin(ang) * lv.r, lv.z));
      }
      return row;
    });

    for (let l = 0; l < levels.length - 1; l++) {
      const col: [number, number, number, number] =
        l === 0
          ? [116, 40, 46, 255]
          : l === 1
            ? [76, 56, 66, 255]
            : l === 2
              ? [22, 74, 80, 255]
              : [64, 152, 166, 255];
      for (let s = 0; s < slices; s++) {
        quads.push({
          ring: closedQuad(ringsPts[l][s], ringsPts[l][s + 1], ringsPts[l + 1][s + 1], ringsPts[l + 1][s]),
          color: col,
        });
      }
    }
  }

  // Elevated OCBC Skyway connecting core Supertrees at z = 22m
  const skywayIndices = [8, 5, 1, 0, 2, 6, 9];
  ribs.push({
    path: skywayIndices.map((idx) => [SUPERTREE_COORDS[idx].lon, SUPERTREE_COORDS[idx].lat, 22]),
    color: [118, 206, 224, 225],
    width: 2.1,
  });
}

// --- 5. NATIONAL STADIUM (SMOOTH 36-SEG CURVED SHELL + OPEN OCULUS + TWIN ARCHES) ---
const STADIUM_ORIGIN = { lon: 103.87434, lat: 1.30449 };
const STADIUM_ROT = (18 * Math.PI) / 180;

function buildNationalStadium(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
) {
  const { lon, lat } = STADIUM_ORIGIN;
  const rx = 150;
  const ry = 124;
  const segs = 36;

  // Recessed arena pitch at z = 1.0m
  const pitchPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    pitchPts.push(
      toLngLatZ(lon, lat, Math.cos(ang) * 68, Math.sin(ang) * 48, 1.0, STADIUM_ROT),
    );
  }
  quads.push({ ring: pitchPts, color: [20, 68, 72, 255] });

  // 4-tier smooth curved shell opening cleanly at rx=66m, ry=46m, z=66m
  const tiers = [
    { z: 0, sx: 1.0, sy: 1.0, mul: 0.72 },
    { z: 16, sx: 0.99, sy: 0.99, mul: 0.82 },
    { z: 42, sx: 0.94, sy: 0.94, mul: 0.94 },
    { z: 58, sx: 0.76, sy: 0.72, mul: 1.02 },
    { z: 66, sx: 0.44, sy: 0.37, mul: 1.08 },
  ];

  for (let t = 0; t < tiers.length - 1; t++) {
    const a = tiers[t];
    const b = tiers[t + 1];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const p0 = toLngLatZ(lon, lat, Math.cos(a0) * rx * a.sx, Math.sin(a0) * ry * a.sy, a.z, STADIUM_ROT);
      const p1 = toLngLatZ(lon, lat, Math.cos(a1) * rx * a.sx, Math.sin(a1) * ry * a.sy, a.z, STADIUM_ROT);
      const p2 = toLngLatZ(lon, lat, Math.cos(a1) * rx * b.sx, Math.sin(a1) * ry * b.sy, b.z, STADIUM_ROT);
      const p3 = toLngLatZ(lon, lat, Math.cos(a0) * rx * b.sx, Math.sin(a0) * ry * b.sy, b.z, STADIUM_ROT);

      const lit = (0.72 + ((Math.cos(a0 - 0.8) + 1) * 0.5) * 0.32) * b.mul;
      const baseR = t < 2 ? 108 : 138;
      const baseG = t < 2 ? 36 : 50;
      const baseB = t < 2 ? 42 : 56;
      quads.push({
        ring: closedQuad(p0, p1, p2, p3),
        color: [
          Math.min(200, Math.round(baseR * lit)),
          Math.min(110, Math.round(baseG * lit)),
          Math.min(120, Math.round(baseB * lit)),
          255,
        ],
      });
    }
  }

  // Twin iconic spanning arches
  for (const yOff of [-12, 12]) {
    const archPath: Array<[number, number, number]> = [];
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const x = -146 + u * 292;
      const z = 14 + Math.sin(u * Math.PI) * 70;
      archPath.push(toLngLatZ(lon, lat, x, yOff, z, STADIUM_ROT));
    }
    ribs.push({ path: archPath, color: [130, 206, 228, 225], width: 2.2 });
  }
}

// --- 6. JEWEL CHANGI AIRPORT (32-SEGMENT TOROIDAL GLASS DOME + DIAGRID RIBS) ---
const JEWEL_ORIGIN = { lon: 103.98967, lat: 1.36022 };

function buildJewelChangi(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
) {
  const { lon, lat } = JEWEL_ORIGIN;
  const rOuter = 88;
  const rMid = 60;
  const rOculus = 16;
  const segs = 32;

  const poolPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 20; i++) {
    const ang = (i / 20) * Math.PI * 2;
    poolPts.push(toLngLatZ(lon, lat, Math.cos(ang) * 18, Math.sin(ang) * 18, 0.2));
  }
  quads.push({ ring: poolPts, color: [24, 96, 126, 255] });

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const o0 = toLngLatZ(lon, lat, Math.cos(a0) * rOuter, Math.sin(a0) * rOuter, 0);
    const o1 = toLngLatZ(lon, lat, Math.cos(a1) * rOuter, Math.sin(a1) * rOuter, 0);
    const m0 = toLngLatZ(lon, lat, Math.cos(a0) * rMid, Math.sin(a0) * rMid, 35);
    const m1 = toLngLatZ(lon, lat, Math.cos(a1) * rMid, Math.sin(a1) * rMid, 35);
    const c0 = toLngLatZ(lon, lat, Math.cos(a0) * rOculus, Math.sin(a0) * rOculus, 37);
    const c1 = toLngLatZ(lon, lat, Math.cos(a1) * rOculus, Math.sin(a1) * rOculus, 37);

    quads.push(
      { ring: closedQuad(o0, o1, m1, m0), color: [26, 76, 98, 255] },
      { ring: closedQuad(m0, m1, c1, c0), color: [38, 102, 128, 255] },
    );

    if (i % 2 === 0) {
      ribs.push({
        path: [
          [o0[0], o0[1], o0[2] + 0.45],
          [m0[0], m0[1], m0[2] + 0.45],
          [c0[0], c0[1], c0[2] + 0.45],
        ],
        color: [112, 198, 224, 185],
        width: 1.0,
      });
    }
  }
}

// --- 7. MANDAI WILDLIFE RESERVE / SINGAPORE ZOO (COMPACT SOLID-LAND PAVILIONS) ---
const MANDAI_ORIGIN = { lon: 103.7918, lat: 1.4038 };

function buildMandaiZoo(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
) {
  const pavilions: Array<{ dx: number; dy: number; rx: number; ry: number; h: number; rot: number }> = [
    { dx: -48, dy: 24, rx: 24, ry: 18, h: 11, rot: 15 },
    { dx: 36, dy: 14, rx: 26, ry: 19, h: 11, rot: -20 },
    { dx: -6, dy: -34, rx: 22, ry: 16, h: 10, rot: 8 },
  ];

  for (const p of pavilions) {
    const [pLon, pLat] = toLngLat(MANDAI_ORIGIN.lon, MANDAI_ORIGIN.lat, p.dx, p.dy);
    buildEllipticalDome(
      quads,
      ribs,
      pLon,
      pLat,
      p.rx,
      p.ry,
      p.h,
      p.rot,
      [32, 86, 80, 255],
      [108, 184, 170, 190],
      5,
      16,
      1.5,
    );
  }

  // Compact Rainforest boardwalk loop strictly on solid Zoo peninsula
  const loop: Array<[number, number, number]> = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const radX = 82 + Math.sin(a * 3) * 10;
    const radY = 58 + Math.cos(a * 2) * 7;
    loop.push(toLngLatZ(MANDAI_ORIGIN.lon, MANDAI_ORIGIN.lat, Math.cos(a) * radX, Math.sin(a) * radY, 0.5));
  }
  ribs.push({ path: loop, color: [168, 134, 92, 185], width: 1.5 });
}

// --- 8. UNIVERSAL STUDIOS SINGAPORE (COHESIVE OXBLOOD × NOCTURNE THEME PARK) ---
const USS_GLOBE_ORIGIN = { lon: 103.82165, lat: 1.25575 };
const USS_LAGOON_ORIGIN = { lon: 103.82295, lat: 1.25468 };
const USS_CASTLE_ORIGIN = { lon: 103.82396, lat: 1.25518 };
const USS_COASTER_ORIGIN = { lon: 103.82222, lat: 1.25386 };
const USS_STATION_ORIGIN = { lon: 103.8225, lat: 1.25388 };
const USS_EGYPT_ORIGIN = { lon: 103.82312, lat: 1.25317 };
const USS_JURASSIC_ORIGIN = { lon: 103.82349, lat: 1.2542 };

function coasterCurvePoint(isCylon: boolean, u: number): [number, number, number] {
  const ang = u * Math.PI * 2;
  if (isCylon) {
    // Cerulean Cylon inverted looping spline (stays strictly within rx<=34m, ry<=25m)
    const x = -2 + Math.cos(ang) * 30 + Math.sin(ang * 2) * 5;
    const y = Math.sin(ang) * 21 + Math.cos(ang * 2) * 4;
    const z = 19 + Math.sin(ang * 2 + 0.5) * 13 + Math.cos(ang * 3) * 4.5;
    return toLngLatZ(USS_COASTER_ORIGIN.lon, USS_COASTER_ORIGIN.lat, x, y, Math.max(6.0, z));
  }
  // Crimson Human seated cobra-roll spline (stays strictly within rx<=35m, ry<=26m)
  const x = 3 + Math.cos(ang + 0.35) * 31 - Math.sin(ang * 2) * 5;
  const y = Math.sin(ang + 0.35) * 22 - Math.cos(ang * 2) * 4;
  const z = 20 + Math.cos(ang * 2) * 12 + Math.sin(ang * 3) * 4.0;
  return toLngLatZ(USS_COASTER_ORIGIN.lon, USS_COASTER_ORIGIN.lat, x, y, Math.max(6.5, z));
}

function buildConeSpire(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
  oLon: number,
  oLat: number,
  dx: number,
  dy: number,
  rotRad: number,
  radius: number,
  zBase: number,
  zTip: number,
  colWall: [number, number, number, number],
  colRoof: [number, number, number, number],
  finialRib = true,
) {
  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  const [cLon, cLat] = toLngLat(oLon, oLat, dx * c - dy * s, dx * s + dy * c);
  const segs = 12;
  const zMid = zBase + (zTip - zBase) * 0.58;
  const tip: [number, number, number] = [cLon, cLat, zTip];

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const b0 = toLngLatZ(cLon, cLat, Math.cos(a0) * radius, Math.sin(a0) * radius, zBase);
    const b1 = toLngLatZ(cLon, cLat, Math.cos(a1) * radius, Math.sin(a1) * radius, zBase);
    const m0 = toLngLatZ(cLon, cLat, Math.cos(a0) * (radius * 0.9), Math.sin(a0) * (radius * 0.9), zMid);
    const m1 = toLngLatZ(cLon, cLat, Math.cos(a1) * (radius * 0.9), Math.sin(a1) * (radius * 0.9), zMid);

    quads.push(
      { ring: closedQuad(b0, b1, m1, m0), color: colWall },
      { ring: [m0, m1, tip, m0], color: colRoof },
    );
  }
  if (finialRib) {
    ribs.push({
      path: [
        toLngLatZ(cLon, cLat, -radius * 0.92, 0, zMid),
        tip,
        toLngLatZ(cLon, cLat, radius * 0.92, 0, zMid),
      ],
      color: [106, 192, 218, 175],
      width: 0.9,
    });
  }
}

function buildUniversalStudios(
  quads: MeshQuad3D[],
  ribs: LandmarkRibPath[],
) {
  // 1. Hollywood Entry Plaza & Universal Globe (harmonized steel-cerulean & oxblood)
  const gLon = USS_GLOBE_ORIGIN.lon;
  const gLat = USS_GLOBE_ORIGIN.lat;
  const basinPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    basinPts.push(toLngLatZ(gLon, gLat, Math.cos(a) * 14, Math.sin(a) * 14, 0.5));
  }
  quads.push({ ring: basinPts, color: [16, 48, 66, 255] });
  ribs.push({ path: basinPts, color: [92, 174, 204, 190], width: 1.2 });

  // Pedestal + faceted steel-cerulean globe (center z=14m, r=7.2m)
  buildConeSpire(
    quads,
    ribs,
    gLon,
    gLat,
    0,
    0,
    0,
    3.6,
    0.5,
    8.5,
    [104, 38, 44, 255],
    [126, 48, 54, 255],
    false,
  );
  const latBands = 6;
  const lonBands = 16;
  const gCenterZ = 14.0;
  const gRadius = 7.2;
  for (let b = 0; b < latBands; b++) {
    const phi0 = -Math.PI / 2 + (b / latBands) * Math.PI;
    const phi1 = -Math.PI / 2 + ((b + 1) / latBands) * Math.PI;
    const r0 = Math.cos(phi0) * gRadius;
    const r1 = Math.cos(phi1) * gRadius;
    const z0 = gCenterZ + Math.sin(phi0) * gRadius;
    const z1 = gCenterZ + Math.sin(phi1) * gRadius;

    for (let s = 0; s < lonBands; s++) {
      const th0 = (s / lonBands) * Math.PI * 2;
      const th1 = ((s + 1) / lonBands) * Math.PI * 2;
      const p0 = toLngLatZ(gLon, gLat, Math.cos(th0) * r0, Math.sin(th0) * r0, z0);
      const p1 = toLngLatZ(gLon, gLat, Math.cos(th1) * r0, Math.sin(th1) * r0, z0);
      const p2 = toLngLatZ(gLon, gLat, Math.cos(th1) * r1, Math.sin(th1) * r1, z1);
      const p3 = toLngLatZ(gLon, gLat, Math.cos(th0) * r1, Math.sin(th0) * r1, z1);
      const shade = 0.72 + 0.28 * Math.cos(th0 - 0.8);
      quads.push({
        ring: closedQuad(p0, p1, p2, p3),
        color: [Math.round(78 * shade), Math.round(148 * shade), Math.round(182 * shade), 255],
      });
    }
  }

  // Illuminated Hollywood Boulevard Canopy Archway ribs linking entry plaza -> Lagoon
  for (let k = 0; k < 5; k++) {
    const frac = k / 4;
    const axLon = gLon + (103.82228 - gLon) * frac;
    const axLat = gLat + (1.25532 - gLat) * frac;
    const ang = -0.58;
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    ribs.push({
      path: [
        toLngLatZ(axLon, axLat, -nx * 9, -ny * 9, 0),
        toLngLatZ(axLon, axLat, -nx * 6, -ny * 6, 8.2),
        toLngLatZ(axLon, axLat, nx * 6, ny * 6, 8.2),
        toLngLatZ(axLon, axLat, nx * 9, ny * 9, 0),
      ],
      color: [86, 168, 198, 175],
      width: 1.2,
    });
  }

  // 2. Central Lagoon Illuminated Waterfront Promenade (hugged tightly to water shore)
  const promPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const rx = 56 + Math.sin(a * 2) * 5;
    const ry = 31 + Math.cos(a * 3) * 4;
    promPts.push(toLngLatZ(USS_LAGOON_ORIGIN.lon, USS_LAGOON_ORIGIN.lat, Math.cos(a) * rx, Math.sin(a) * ry, 0.55));
  }
  ribs.push({ path: promPts, color: [72, 152, 184, 185], width: 1.5 });

  // 3. Far Far Away Castle (Matte Oxblood Bastions + Steel-Cerulean Gothic Spires, rotated 40° to real OSM footprint)
  const cLon = USS_CASTLE_ORIGIN.lon;
  const cLat = USS_CASTLE_ORIGIN.lat;
  const cRot = (40 * Math.PI) / 180;
  const cFwd: [number, number] = [Math.cos(cRot), Math.sin(cRot)];
  const cRight: [number, number] = [-Math.sin(cRot), Math.cos(cRot)];

  pushPrismBoxFrame(
    quads, cLon, cLat, [0, 0], cFwd, cRight,
    [0, 0, 22, 20], [0, 0, 20, 18], 0, 15,
    [118, 42, 48, 255], [112, 38, 46, 255], [74, 24, 30, 255],
  );
  pushPrismBoxFrame(
    quads, cLon, cLat, [0, 0], cFwd, cRight,
    [0, 0, 12, 11], [0, 0, 10, 9], 15, 25,
    [136, 52, 58, 255], [126, 46, 52, 255], [82, 26, 32, 255],
  );
  const spireWall: [number, number, number, number] = [122, 46, 52, 255];
  const spireRoof: [number, number, number, number] = [34, 82, 106, 255];
  buildConeSpire(quads, ribs, cLon, cLat, 0, 0, cRot, 7.2, 24, 48, spireWall, [44, 102, 132, 255]);
  buildConeSpire(quads, ribs, cLon, cLat, -16, -13, cRot, 4.4, 14, 34, spireWall, spireRoof);
  buildConeSpire(quads, ribs, cLon, cLat, 16, -13, cRot, 4.4, 14, 34, spireWall, spireRoof);
  buildConeSpire(quads, ribs, cLon, cLat, -16, 13, cRot, 4.4, 14, 32, spireWall, spireRoof);
  buildConeSpire(quads, ribs, cLon, cLat, 16, 13, cRot, 4.4, 14, 36, spireWall, spireRoof);

  // 4. Ancient Egypt: Revenge of the Mummy Monumental Temple Fortress (90m x 52m real OSM footprint)
  const eLon = USS_EGYPT_ORIGIN.lon;
  const eLat = USS_EGYPT_ORIGIN.lat;
  pushPrismBoxFrame(
    quads, eLon, eLat, [0, 0], [1, 0], [0, 1],
    [0, 0, 44, 24], [0, 0, 41, 22], 0, 14,
    [104, 34, 42, 255], [98, 32, 40, 255], [68, 20, 26, 255],
  );
  // Stepped Ziggurat Sanctuary Tier 1 & Tier 2
  pushPrismBoxFrame(
    quads, eLon, eLat, [0, 0], [1, 0], [0, 1],
    [0, 0, 25, 16], [0, 0, 20, 12], 14, 20,
    [124, 52, 52, 255], [116, 46, 48, 255], [78, 28, 32, 255],
  );
  pushPrismBoxFrame(
    quads, eLon, eLat, [0, 0], [1, 0], [0, 1],
    [0, 0, 11, 8], [0, 0, 6, 4], 20, 26,
    [144, 72, 62, 255], [130, 60, 54, 255], [88, 36, 36, 255],
  );
  // North entrance pylon ribs & flanking dark-oxblood obelisks facing Lagoon
  ribs.push({
    path: [
      toLngLatZ(eLon, eLat, -25, 16, 20.45),
      toLngLatZ(eLon, eLat, 25, 16, 20.45),
      toLngLatZ(eLon, eLat, 25, -16, 20.45),
      toLngLatZ(eLon, eLat, -25, -16, 20.45),
      toLngLatZ(eLon, eLat, -25, 16, 20.45),
    ],
    color: [168, 114, 78, 175],
    width: 1.1,
  });
  for (const side of [-18, 18]) {
    buildConeSpire(
      quads,
      ribs,
      eLon,
      eLat,
      side,
      28,
      0,
      2.4,
      0,
      19,
      [88, 28, 34, 255],
      [158, 98, 68, 255],
      false,
    );
  }

  // 5. Jurassic Park Discovery Rotunda (Geodesic Bio-Dome matching Gardens style on real 50m pad)
  buildEllipticalDome(
    quads,
    ribs,
    USS_JURASSIC_ORIGIN.lon,
    USS_JURASSIC_ORIGIN.lat,
    22,
    22,
    19,
    0,
    [22, 68, 76, 255],
    [98, 184, 198, 195],
    6,
    20,
    3.5,
  );

  // 6. Sci-Fi City: Galactica Station + Coasters (no floating wireframe rectangles)
  pushPrismBoxFrame(
    quads, USS_STATION_ORIGIN.lon, USS_STATION_ORIGIN.lat, [0, 0], [1, 0], [0, 1],
    [0, 0, 14, 16], [0, 0, 12, 14], 0, 11,
    [122, 44, 52, 255], [108, 38, 44, 255], [72, 22, 28, 255],
  );

  // Battlestar Galactica 64-step smooth dueling splines cleanly anchored to Station (no adjacent building clips)
  const trackSteps = 64;
  for (const isCylon of [false, true]) {
    const track: Array<[number, number, number]> = [];
    for (let i = 0; i <= trackSteps; i++) {
      const u = i / trackSteps;
      const pt = coasterCurvePoint(isCylon, u);
      track.push(pt);
      if (i < trackSteps && i % 6 === 0) {
        ribs.push({
          path: [[pt[0], pt[1], 0], pt],
          color: [92, 114, 134, 145],
          width: 0.85,
        });
      }
    }
    ribs.push({
      path: track,
      color: isCylon ? [84, 188, 218, 235] : [198, 66, 74, 235],
      width: 2.0,
    });
  }
}

// --- 9. MARINA BARRAGE (CLOSED 360° SPIRAL BIO-GREEN ROOF + MONOLITHIC G1-TANGENT DAM) ---
const BARRAGE_ROOF_ORIGIN = { lon: 103.87015, lat: 1.28025 };
const BARRAGE_WATER_A: [number, number] = [103.87143, 1.28051];
const BARRAGE_WATER_B: [number, number] = [103.87354, 1.28203];
const BARRAGE_EAST_END: [number, number] = [103.87388, 1.28228];

function barrageGatePoint(gateOffset: number, rightOffsetM: number, z: number): [number, number, number] {
  const frac = (gateOffset + 0.5) / 9;
  const dx = (BARRAGE_WATER_B[0] - BARRAGE_WATER_A[0]) * M_PER_DEG_LON;
  const dy = (BARRAGE_WATER_B[1] - BARRAGE_WATER_A[1]) * M_PER_DEG_LAT;
  const len = Math.hypot(dx, dy) || 1;
  const rx = dy / len;
  const ry = -dx / len;
  const lon = BARRAGE_WATER_A[0] + (BARRAGE_WATER_B[0] - BARRAGE_WATER_A[0]) * frac + (rx * rightOffsetM) / M_PER_DEG_LON;
  const lat = BARRAGE_WATER_A[1] + (BARRAGE_WATER_B[1] - BARRAGE_WATER_A[1]) * frac + (ry * rightOffsetM) / M_PER_DEG_LAT;
  return [lon, lat, z];
}

function buildMarinaBarrage(quads: MeshQuad3D[], ribs: LandmarkRibPath[]) {
  const { lon, lat } = BARRAGE_ROOF_ORIGIN;
  const dx = (BARRAGE_WATER_B[0] - BARRAGE_WATER_A[0]) * M_PER_DEG_LON;
  const dy = (BARRAGE_WATER_B[1] - BARRAGE_WATER_A[1]) * M_PER_DEG_LAT;
  const len = Math.hypot(dx, dy) || 1;
  const fx = dx / len;
  const fy = dy / len;
  const rx = fy;
  const ry = -fx;

  const toBarrageLocal = (pt: [number, number]): [number, number] => {
    const mx = (pt[0] - lon) * M_PER_DEG_LON;
    const my = (pt[1] - lat) * M_PER_DEG_LAT;
    return [mx * fx + my * fy, mx * rx + my * ry];
  };
  const toBarrageLngLatZ = (alongM: number, perpM: number, z: number): [number, number, number] =>
    toLngLatZ(lon, lat, alongM * fx + perpM * rx, alongM * fy + perpM * ry, z);

  const [alongWA, perpDam] = toBarrageLocal(BARRAGE_WATER_A);
  const [alongWB] = toBarrageLocal(BARRAGE_WATER_B);
  const [alongEast] = toBarrageLocal(BARRAGE_EAST_END);

  // Exact G1-tangent radii uniting circular Visitor Centre directly with Channel Dam
  const DECK_Z = 8.0;
  const wDeck = 5.5;
  const yBot = perpDam + wDeck;
  const yTop = perpDam - wDeck;
  const rOuter = yBot;
  const rInner = 27.0;
  const rFillet = 26.0;
  const yFilletC = yTop - rFillet;
  const xFilletC = Math.sqrt((rOuter + rFillet) ** 2 - yFilletC ** 2);
  const phiNorth = Math.atan2(xFilletC, yFilletC);

  // Central Solar Courtyard recessed basin (seated flush at z=0.4m inside spiral ring)
  const courtPts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    courtPts.push(toBarrageLngLatZ(Math.sin(a) * (rInner + 0.2), Math.cos(a) * (rInner + 0.2), 0.4));
  }
  quads.push({ ring: courtPts, color: [14, 42, 54, 255] });
  ribs.push({
    path: courtPts.map(([x, y, z]) => [x, y, z + 0.35] as [number, number, number]),
    color: [76, 152, 182, 175],
    width: 1.0,
  });

  // 1. Visitor Centre Circular Ring: flat z=8.0m across bridgehead [0..phiNorth] (NO internal seam/wall),
  //    then smooth closed spiral ramp 8.0m -> 16.5m -> 8.0m across [phiNorth..2*PI]
  const evalSpiralZ = (phi: number): number => {
    if (phi <= phiNorth + 1e-6) return DECK_Z;
    const t = Math.max(0, Math.min(1, (phi - phiNorth) / (Math.PI * 2 - phiNorth)));
    return t <= 0.65 ? DECK_Z + (t / 0.65) * 8.5 : 16.5 - ((t - 0.65) / 0.35) * 8.5;
  };

  const bridgeArcSegs = 8;
  const rampSegs = 28;
  const ringSteps: number[] = [];
  for (let i = 0; i < bridgeArcSegs; i++) ringSteps.push((i / bridgeArcSegs) * phiNorth);
  for (let i = 0; i <= rampSegs; i++) ringSteps.push(phiNorth + (i / rampSegs) * (Math.PI * 2 - phiNorth));

  const innerRimPath: Array<[number, number, number]> = [];
  const spiralOuterRim: Array<[number, number, number]> = [];

  for (let i = 0; i < ringSteps.length - 1; i++) {
    const p0 = ringSteps[i];
    const p1 = ringSteps[i + 1];
    const z0 = evalSpiralZ(p0);
    const z1 = evalSpiralZ(p1);
    const isBridgeArc = i < bridgeArcSegs;

    const i0 = toBarrageLngLatZ(Math.sin(p0) * rInner, Math.cos(p0) * rInner, z0);
    const i1 = toBarrageLngLatZ(Math.sin(p1) * rInner, Math.cos(p1) * rInner, z1);
    const o0 = toBarrageLngLatZ(Math.sin(p0) * rOuter, Math.cos(p0) * rOuter, z0);
    const o1 = toBarrageLngLatZ(Math.sin(p1) * rOuter, Math.cos(p1) * rOuter, z1);

    const shade = 0.88 + ((z0 - DECK_Z) / 8.5) * 0.22;
    quads.push(
      {
        ring: closedQuad(i0, o0, o1, i1),
        color: [Math.round(20 * shade), Math.round(66 * shade), Math.round(68 * shade), 255],
      },
      { ring: closedQuad(i0, i1, [i1[0], i1[1], 0], [i0[0], i0[1], 0]), color: [74, 22, 28, 255] },
    );

    if (!isBridgeArc) {
      quads.push({
        ring: closedQuad([o0[0], o0[1], 0], [o1[0], o1[1], 0], o1, o0),
        color: [98, 34, 42, 255],
      });
      spiralOuterRim.push([o0[0], o0[1], o0[2] + 0.35]);
      if (i === ringSteps.length - 2) {
        spiralOuterRim.push([o1[0], o1[1], o1[2] + 0.35]);
      }
    }

    innerRimPath.push([i0[0], i0[1], i0[2] + 0.35]);
    if (i === ringSteps.length - 2) innerRimPath.push(innerRimPath[0]);
  }
  ribs.push({ path: innerRimPath, color: [72, 146, 170, 175], width: 1.0 });

  // 2. Monolithic G1-Tangent Bridgehead Concourse Deck + Grounded Flared Retaining Walls
  // Zone A: Circle-to-South-Tangent Spandrel (phi in [0 .. phiNorth], zero vertical wall at circle seam)
  for (let i = 0; i < bridgeArcSegs; i++) {
    const p0 = (i / bridgeArcSegs) * phiNorth;
    const p1 = ((i + 1) / bridgeArcSegs) * phiNorth;
    const x0 = Math.sin(p0) * rOuter;
    const y0 = Math.cos(p0) * rOuter;
    const x1 = Math.sin(p1) * rOuter;
    const y1 = Math.cos(p1) * rOuter;

    const c0 = toBarrageLngLatZ(x0, y0, DECK_Z);
    const c1 = toBarrageLngLatZ(x1, y1, DECK_Z);
    const s0 = toBarrageLngLatZ(x0, yBot, DECK_Z);
    const s1 = toBarrageLngLatZ(x1, yBot, DECK_Z);

    const mix = (i + 0.5) / bridgeArcSegs;
    const deckCol: [number, number, number, number] = [
      Math.round(21 + mix * 2),
      Math.round(62 - mix * 7),
      68,
      255,
    ];
    quads.push(
      { ring: i === 0 ? [c0, s1, c1, c0] : closedQuad(c0, s0, s1, c1), color: deckCol },
      { ring: closedQuad(s0, s1, [s1[0], s1[1], 0], [s0[0], s0[1], 0]), color: [70, 22, 28, 255] },
    );
  }

  // Zone B: Concave Circular Fillet Sweep (phiNorth circle rim -> straight North dam parapet at xFilletC)
  const filletSegs = 8;
  const aFilletStart =
    Math.atan2(Math.cos(phiNorth) * rOuter - yFilletC, Math.sin(phiNorth) * rOuter - xFilletC) + Math.PI * 2;
  const aFilletEnd = Math.PI * 0.5;
  const filletNorthRim: Array<[number, number, number]> = [];
  for (let k = 0; k < filletSegs; k++) {
    const a0 = aFilletStart + (k / filletSegs) * (aFilletEnd - aFilletStart);
    const a1 = aFilletStart + ((k + 1) / filletSegs) * (aFilletEnd - aFilletStart);
    const nx0 = xFilletC + rFillet * Math.cos(a0);
    const ny0 = yFilletC + rFillet * Math.sin(a0);
    const nx1 = xFilletC + rFillet * Math.cos(a1);
    const ny1 = yFilletC + rFillet * Math.sin(a1);

    const n0 = toBarrageLngLatZ(nx0, ny0, DECK_Z);
    const n1 = toBarrageLngLatZ(nx1, ny1, DECK_Z);
    const s0 = toBarrageLngLatZ(nx0, yBot, DECK_Z);
    const s1 = toBarrageLngLatZ(nx1, yBot, DECK_Z);

    quads.push(
      { ring: closedQuad(n0, s0, s1, n1), color: [24, 52, 68, 255] },
      { ring: closedQuad([n0[0], n0[1], 0], [n1[0], n1[1], 0], n1, n0), color: [98, 34, 42, 255] },
      { ring: closedQuad(s0, s1, [s1[0], s1[1], 0], [s0[0], s0[1], 0]), color: [70, 22, 28, 255] },
    );
    filletNorthRim.push([n0[0], n0[1], DECK_Z + 0.35]);
    if (k === filletSegs - 1) filletNorthRim.push([n1[0], n1[1], DECK_Z + 0.35]);
  }

  // Zone C: Straight Marina South Seawall Wing (xFilletC -> alongWA, grounded solid z=0..8.0m)
  const wingN0 = toBarrageLngLatZ(xFilletC, yTop, DECK_Z);
  const wingN1 = toBarrageLngLatZ(alongWA, yTop, DECK_Z);
  const wingS0 = toBarrageLngLatZ(xFilletC, yBot, DECK_Z);
  const wingS1 = toBarrageLngLatZ(alongWA, yBot, DECK_Z);
  quads.push(
    { ring: closedQuad(wingN0, wingS0, wingS1, wingN1), color: [24, 52, 68, 255] },
    { ring: closedQuad([wingN0[0], wingN0[1], 0], [wingN1[0], wingN1[1], 0], wingN1, wingN0), color: [98, 34, 42, 255] },
    { ring: closedQuad(wingS0, wingS1, [wingS1[0], wingS1[1], 0], [wingS0[0], wingS0[1], 0]), color: [70, 22, 28, 255] },
  );

  // Zone D: Open-Water Dam Bridge Deck (alongWA -> alongEast, fascia z=6.0..8.0m)
  const spanN1 = toBarrageLngLatZ(alongEast, yTop, DECK_Z);
  const spanS1 = toBarrageLngLatZ(alongEast, yBot, DECK_Z);
  const spanNF0 = toBarrageLngLatZ(alongWA, yTop, 6.0);
  const spanNF1 = toBarrageLngLatZ(alongEast, yTop, 6.0);
  const spanSF0 = toBarrageLngLatZ(alongWA, yBot, 6.0);
  const spanSF1 = toBarrageLngLatZ(alongEast, yBot, 6.0);
  quads.push(
    { ring: closedQuad(wingN1, wingS1, spanS1, spanN1), color: [24, 52, 68, 255] },
    { ring: closedQuad(spanNF0, spanNF1, spanN1, wingN1), color: [96, 32, 40, 255] },
    { ring: closedQuad(wingS1, spanS1, spanSF1, spanSF0), color: [68, 22, 28, 255] },
  );

  // One continuous unbroken outer perimeter rib wrapping East Abutment -> North Fillet -> Spiral Roof -> South Tangent -> East Abutment
  const unifiedOuterRib: Array<[number, number, number]> = [
    [spanN1[0], spanN1[1], DECK_Z + 0.35],
    ...[...filletNorthRim].reverse(),
    ...spiralOuterRim.slice(1),
    [spanS1[0], spanS1[1], DECK_Z + 0.35],
  ];
  ribs.push({
    path: unifiedOuterRib,
    color: [86, 168, 194, 195],
    width: 1.2,
  });

  // Submerged Crest-Gate Weir Sill across open water channel (dams basin visibly below walkway)
  const waterSpanLen = alongWB - alongWA;
  pushPrismBoxFrame(
    quads,
    (BARRAGE_WATER_A[0] + BARRAGE_WATER_B[0]) * 0.5,
    (BARRAGE_WATER_A[1] + BARRAGE_WATER_B[1]) * 0.5,
    [0, 0],
    [fx, fy],
    [rx, ry],
    [0, 0, waterSpanLen * 0.5, 5.2],
    [0, 0, waterSpanLen * 0.5, 4.6],
    0,
    2.2,
    [32, 76, 98, 255],
    [72, 24, 30, 255],
    [52, 16, 22, 255],
  );

  // 10 Hydraulic Crest Gate Piers (spanning 9 open-water 33m gate bays strictly between West and East seawalls)
  for (let g = 0; g <= 9; g++) {
    const frac = g / 9;
    const pLon = BARRAGE_WATER_A[0] + (BARRAGE_WATER_B[0] - BARRAGE_WATER_A[0]) * frac;
    const pLat = BARRAGE_WATER_A[1] + (BARRAGE_WATER_B[1] - BARRAGE_WATER_A[1]) * frac;
    pushPrismBoxFrame(
      quads,
      pLon,
      pLat,
      [0, 0],
      [fx, fy],
      [rx, ry],
      [0, 0, 2.4, 8.8],
      [0, 0, 2.0, 7.8],
      0,
      10.4,
      [44, 94, 118, 255],
      [96, 32, 40, 255],
      [68, 22, 28, 255],
    );
  }

  // East Shoreline Abutment connecting Channel Dam cleanly into Marina East parkland
  const eastWingLen = alongEast - alongWB;
  pushPrismBoxFrame(
    quads,
    (BARRAGE_WATER_B[0] + BARRAGE_EAST_END[0]) * 0.5,
    (BARRAGE_WATER_B[1] + BARRAGE_EAST_END[1]) * 0.5,
    [0, 0],
    [fx, fy],
    [rx, ry],
    [0, 0, eastWingLen * 0.5 + 2.0, 7.5],
    [0, 0, eastWingLen * 0.5 + 1.5, 6.2],
    0,
    7.95,
    [98, 34, 42, 255],
    [86, 28, 36, 255],
    [62, 20, 26, 255],
  );
}

// --- 10. ESPLANADE - THEATRES ON THE BAY (FACETED TWIN GEODESIC DURIAN SHELLS) ---
function buildEsplanade(quads: MeshQuad3D[], ribs: LandmarkRibPath[]) {
  // Concert Hall Dome perched at zBase=12m on intact 13m OSM podium
  buildEllipticalDome(
    quads,
    ribs,
    103.85554,
    1.29021,
    36,
    46,
    27,
    22,
    [110, 122, 138, 255],
    [144, 192, 214, 200],
    7,
    22,
    1.5,
    12.0,
  );
  // Lyric Theatre Dome perched at zBase=12m
  buildEllipticalDome(
    quads,
    ribs,
    103.85519,
    1.28935,
    44,
    34,
    27,
    22,
    [104, 112, 128, 255],
    [144, 192, 214, 200],
    7,
    22,
    1.5,
    12.0,
  );
}

// --- 11. HELIX BRIDGE (EXACT VERIFIED OSM SHORELINE ALIGNMENT + GROUNDED ABUTMENTS, STATIC) ---
const HELIX_WAYPOINTS: Array<[number, number]> = [
  [103.86026, 1.28629], // South shoreline promenade (ArtScience / MBS waterfront)
  [103.86034, 1.28643],
  [103.86047, 1.28674],
  [103.86055, 1.28699],
  [103.86061, 1.28729],
  [103.86062, 1.28758],
  [103.86061, 1.28788],
  [103.86052, 1.28833],
  [103.86042, 1.28866],
  [103.86032, 1.28893], // North shoreline promenade (Marina Centre waterfront)
];

const HELIX_ARC: number[] = (() => {
  const arc = [0];
  for (let i = 1; i < HELIX_WAYPOINTS.length; i++) {
    const dx = (HELIX_WAYPOINTS[i][0] - HELIX_WAYPOINTS[i - 1][0]) * M_PER_DEG_LON;
    const dy = (HELIX_WAYPOINTS[i][1] - HELIX_WAYPOINTS[i - 1][1]) * M_PER_DEG_LAT;
    arc.push(arc[i - 1] + Math.hypot(dx, dy));
  }
  return arc;
})();

function sampleHelixCenterline(u: number): {
  lon: number;
  lat: number;
  fx: number;
  fy: number;
  lx: number;
  ly: number;
} {
  const clamped = Math.max(0, Math.min(1, u));
  const targetArc = clamped * HELIX_ARC[HELIX_ARC.length - 1];
  let idx = 0;
  while (idx < HELIX_ARC.length - 2 && HELIX_ARC[idx + 1] < targetArc) idx++;
  const segLen = Math.max(1e-4, HELIX_ARC[idx + 1] - HELIX_ARC[idx]);
  const f = (targetArc - HELIX_ARC[idx]) / segLen;
  const a = HELIX_WAYPOINTS[idx];
  const b = HELIX_WAYPOINTS[idx + 1];
  const lon = a[0] + (b[0] - a[0]) * f;
  const lat = a[1] + (b[1] - a[1]) * f;
  const dx = (b[0] - a[0]) * M_PER_DEG_LON;
  const dy = (b[1] - a[1]) * M_PER_DEG_LAT;
  const len = Math.hypot(dx, dy) || 1;
  const fx = dx / len;
  const fy = dy / len;
  // Left perpendicular (-fy, fx) points West into Marina Bay, away from Bayfront Ave Bridge
  return { lon, lat, fx, fy, lx: -fy, ly: fx };
}

function helixPoint(u: number, sideLeftM: number, z: number): [number, number, number] {
  const sp = sampleHelixCenterline(u);
  return [
    sp.lon + (sp.lx * sideLeftM) / M_PER_DEG_LON,
    sp.lat + (sp.ly * sideLeftM) / M_PER_DEG_LAT,
    z,
  ];
}

function buildHelixBridge(quads: MeshQuad3D[], ribs: LandmarkRibPath[]) {
  const steps = 40;
  const strandA: Array<[number, number, number]> = [];
  const strandB: Array<[number, number, number]> = [];

  // Grounded land approach abutments at BOTH south & north shores
  for (const uEnd of [0, 1]) {
    const sp = sampleHelixCenterline(uEnd);
    pushPrismBoxFrame(
      quads,
      sp.lon,
      sp.lat,
      [0, 0],
      [sp.fx, sp.fy],
      [sp.lx, sp.ly],
      [0, 0, 5.2, 4.2],
      [0, 0, 4.8, 3.6],
      0,
      1.2,
      [26, 60, 80, 255],
      [92, 32, 38, 255],
      [64, 20, 26, 255],
    );
  }

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const arch = Math.pow(Math.sin(u * Math.PI), 0.75);
    const zDeck = 0.4 + arch * 4.8;
    if (i < steps) {
      const uNext = (i + 1) / steps;
      const archNext = Math.pow(Math.sin(uNext * Math.PI), 0.75);
      const zNext = 0.4 + archNext * 4.8;

      const l0 = helixPoint(u, 3.2, zDeck);
      const r0 = helixPoint(u, -3.2, zDeck);
      const r1 = helixPoint(uNext, -3.2, zNext);
      const l1 = helixPoint(uNext, 3.2, zNext);

      const lb0 = helixPoint(u, 3.2, Math.max(0, zDeck - 1.1));
      const rb0 = helixPoint(u, -3.2, Math.max(0, zDeck - 1.1));
      const lb1 = helixPoint(uNext, 3.2, Math.max(0, zNext - 1.1));
      const rb1 = helixPoint(uNext, -3.2, Math.max(0, zNext - 1.1));

      quads.push(
        { ring: closedQuad(l0, r0, r1, l1), color: [20, 48, 66, 255] },
        { ring: closedQuad(lb0, l0, l1, lb1), color: [48, 72, 92, 255] },
        { ring: closedQuad(r0, rb0, rb1, r1), color: [36, 56, 74, 255] },
      );
    }

    // Double helix smoothly tapers down onto grounded abutment rails at both ends (zero floating ends)
    const phase = u * Math.PI * 2 * 6;
    const helixEnv = Math.sin(u * Math.PI);
    const rad = 0.4 + 3.4 * Math.pow(helixEnv, 0.55);
    const centerLift = 0.5 + 3.0 * Math.pow(helixEnv, 0.55);
    strandA.push(helixPoint(u, Math.cos(phase) * rad, zDeck + centerLift + Math.sin(phase) * rad));
    strandB.push(
      helixPoint(u, Math.cos(phase + Math.PI) * rad, zDeck + centerLift + Math.sin(phase + Math.PI) * rad),
    );
  }

  // 4 cantilevered viewing pods projecting west (+left) over Marina Bay water
  for (const podU of [0.24, 0.41, 0.59, 0.76]) {
    const zPod = 0.4 + Math.pow(Math.sin(podU * Math.PI), 0.75) * 4.8 + 0.18;
    const zBot = Math.max(0.2, zPod - 0.65);
    const p0 = helixPoint(podU - 0.025, 3.1, zPod);
    const p1 = helixPoint(podU - 0.015, 7.0, zPod);
    const p2 = helixPoint(podU + 0.015, 7.0, zPod);
    const p3 = helixPoint(podU + 0.025, 3.1, zPod);
    const b1 = helixPoint(podU - 0.015, 7.0, zBot);
    const b2 = helixPoint(podU + 0.015, 7.0, zBot);
    quads.push(
      { ring: closedQuad(p0, p1, p2, p3), color: [34, 82, 108, 255] },
      { ring: closedQuad(b1, p1, p2, b2), color: [24, 58, 78, 255] },
    );
  }

  ribs.push(
    { path: strandA, color: [96, 198, 228, 230], width: 1.35 },
    { path: strandB, color: [194, 82, 114, 225], width: 1.35 },
  );
}

// --- 12. MERLION PARK (TRUE SCULPTED MERLION SILHOUETTE + BAY WATER JET) ---
const MERLION_ORIGIN = { lon: 103.85451, lat: 1.28678 };
const MERLION_ROT = (-22 * Math.PI) / 180; // Faces ESE directly across Marina Bay toward MBS

function buildMerlionPark(quads: MeshQuad3D[], ribs: LandmarkRibPath[]) {
  const { lon, lat } = MERLION_ORIGIN;
  const fwd: [number, number] = [Math.cos(MERLION_ROT), Math.sin(MERLION_ROT)];
  const right: [number, number] = [-Math.sin(MERLION_ROT), Math.cos(MERLION_ROT)];

  // Stepped dark promontory viewing pier deck
  pushPrismBoxFrame(
    quads, lon, lat, [0, 0], fwd, right,
    [-4, 0, 12, 8], [-4, 0, 11, 7], 0, 2.8,
    [28, 62, 82, 255], [22, 48, 66, 255], [16, 36, 52, 255],
  );
  // 1. Sculpted wave pedestal (z = 2.8 -> 4.6m)
  pushPrismBoxFrame(
    quads, lon, lat, [0, 0], fwd, right,
    [-1.0, 0, 4.6, 3.8], [-0.5, 0, 3.8, 3.2], 2.8, 4.6,
    [76, 108, 128, 255], [58, 86, 104, 255], [40, 62, 78, 255],
  );
  // 2. Coiled curved fish-tail sweeping backward (-x)
  pushPrismBoxFrame(
    quads, lon, lat, [0, 0], fwd, right,
    [-2.4, 0, 2.8, 2.2], [-1.0, 0, 2.4, 2.1], 4.6, 7.2,
    [136, 154, 170, 255], [120, 136, 152, 255], [84, 98, 112, 255],
  );
  // 3. Gracefully S-curved upright fish torso arching forward (+x)
  pushPrismBoxFrame(
    quads, lon, lat, [0, 0], fwd, right,
    [-0.4, 0, 2.2, 2.2], [0.6, 0, 2.0, 2.0], 7.0, 10.8,
    [154, 174, 190, 255], [136, 154, 170, 255], [96, 110, 126, 255],
  );
  // 4. Radial flared lion mane ruff framing chest & neck (z = 10.4 -> 14.2m)
  pushPrismBoxFrame(
    quads, lon, lat, [0, 0], fwd, right,
    [0.6, 0, 2.6, 2.7], [0.3, 0, 2.9, 2.9], 10.4, 14.0,
    [176, 196, 212, 255], [156, 176, 194, 255], [112, 128, 144, 255],
  );
  // 5. Sculpted forward-projecting Lion Head & Open Snout facing ESE (+2.4m -> +3.8m)
  pushPrismBoxFrame(
    quads, lon, lat, [0, 0], fwd, right,
    [1.8, 0, 1.9, 1.7], [2.4, 0, 1.5, 1.3], 12.2, 14.6,
    [192, 212, 228, 255], [174, 194, 212, 255], [128, 144, 160, 255],
  );
  // Pier trim & lion crown crest fin (lifted cleanly above mesh)
  ribs.push(
    {
      path: [
        toLngLatZ(lon, lat, -14, -7, 3.1, MERLION_ROT),
        toLngLatZ(lon, lat, 7, -7, 3.1, MERLION_ROT),
        toLngLatZ(lon, lat, 7, 7, 3.1, MERLION_ROT),
        toLngLatZ(lon, lat, -14, 7, 3.1, MERLION_ROT),
      ],
      color: [98, 186, 218, 195],
      width: 1.2,
    },
    {
      path: [
        toLngLatZ(lon, lat, -4.6, 0, 4.8, MERLION_ROT),
        toLngLatZ(lon, lat, -2.0, 0, 7.6, MERLION_ROT),
        toLngLatZ(lon, lat, -1.6, 0, 11.4, MERLION_ROT),
        toLngLatZ(lon, lat, 0.2, 0, 14.5, MERLION_ROT),
        toLngLatZ(lon, lat, 3.1, 0, 14.8, MERLION_ROT),
      ],
      color: [164, 220, 240, 210],
      width: 1.1,
    },
  );
}

// --- 13. SINGAPORE INDOOR STADIUM (WATERTIGHT KENZO TANGE DIAMOND PITCHED ROOF) ---
const INDOOR_ORIGIN = { lon: 103.87425, lat: 1.30071 };

function buildIndoorStadium(quads: MeshQuad3D[], ribs: LandmarkRibPath[]) {
  const { lon, lat } = INDOOR_ORIGIN;
  const hx = 52;
  const hy = 72;

  const oct: Array<[number, number]> = [
    [hx, 0],
    [hx * 0.72, hy * 0.72],
    [0, hy],
    [-hx * 0.72, hy * 0.72],
    [-hx, 0],
    [-hx * 0.72, -hy * 0.72],
    [0, -hy],
    [hx * 0.72, -hy * 0.72],
  ];

  // Matte oxblood arena walls (z = 0..22m)
  for (let i = 0; i < oct.length; i++) {
    const a = oct[i];
    const b = oct[(i + 1) % oct.length];
    const lit = i < 4 ? [104, 34, 42, 255] : [70, 22, 28, 255];
    quads.push({
      ring: closedQuad(
        toLngLatZ(lon, lat, a[0], a[1], 0),
        toLngLatZ(lon, lat, b[0], b[1], 0),
        toLngLatZ(lon, lat, b[0] * 0.96, b[1] * 0.96, 22),
        toLngLatZ(lon, lat, a[0] * 0.96, a[1] * 0.96, 22),
      ),
      color: lit as [number, number, number, number],
    });
  }

  // Strictly flush coplanar 12-triangle diamond roof peaking at central crown (z = 48m, zero overhangs)
  const wallTop = oct.map(([x, y]) => toLngLatZ(lon, lat, x * 0.96, y * 0.96, 22));
  const apexN = toLngLatZ(lon, lat, 0, hy * 0.44, 42);
  const apexC = toLngLatZ(lon, lat, 0, 0, 48);
  const apexS = toLngLatZ(lon, lat, 0, -hy * 0.44, 42);

  const roofTris: Array<{
    tri: [[number, number, number], [number, number, number], [number, number, number]];
    color: [number, number, number, number];
  }> = [
    { tri: [wallTop[0], wallTop[1], apexC], color: [134, 52, 60, 255] },
    { tri: [wallTop[1], apexN, apexC], color: [126, 48, 56, 255] },
    { tri: [wallTop[1], wallTop[2], apexN], color: [118, 44, 52, 255] },
    { tri: [wallTop[2], wallTop[3], apexN], color: [98, 36, 44, 255] },
    { tri: [wallTop[3], apexC, apexN], color: [92, 32, 40, 255] },
    { tri: [wallTop[3], wallTop[4], apexC], color: [86, 30, 38, 255] },
    { tri: [wallTop[4], wallTop[5], apexC], color: [88, 30, 38, 255] },
    { tri: [wallTop[5], apexS, apexC], color: [94, 34, 42, 255] },
    { tri: [wallTop[5], wallTop[6], apexS], color: [100, 36, 44, 255] },
    { tri: [wallTop[6], wallTop[7], apexS], color: [120, 46, 54, 255] },
    { tri: [wallTop[7], apexC, apexS], color: [128, 48, 56, 255] },
    { tri: [wallTop[7], wallTop[0], apexC], color: [138, 54, 62, 255] },
  ];

  for (const { tri, color } of roofTris) {
    quads.push({ ring: [tri[0], tri[1], tri[2], tri[0]], color });
  }

  // Lifted steel-cerulean ridge & eaves architectural ribs (zero overhang, +0.45m offset)
  const liftZ = (p: [number, number, number]): [number, number, number] => [p[0], p[1], p[2] + 0.45];
  ribs.push(
    { path: [...wallTop, wallTop[0]].map(liftZ), color: [108, 190, 218, 200], width: 1.4 },
    { path: [wallTop[6], apexS, apexC, apexN, wallTop[2]].map(liftZ), color: [126, 206, 232, 220], width: 1.8 },
    { path: [wallTop[4], apexC, wallTop[0]].map(liftZ), color: [126, 206, 232, 210], width: 1.6 },
  );
}

// --- 14. SENTOSA CABLE CAR SKYWAY (GROUNDED RECEIVING STATIONS + ROOFTOP HARBOURFRONT T2 PENTHOUSE) ---
const CABLE_STATIONS: Array<{
  pos: [number, number, number];
  kind: 'terminal' | 'pylon';
}> = [
  { pos: [103.81932, 1.27120, 62], kind: 'terminal' }, // Mount Faber Peak Receiving Terminal
  { pos: [103.81908, 1.26483, 71], kind: 'pylon' },    // HarbourFront Tower 2 Rooftop Penthouse (atop 66m roof)
  { pos: [103.81761, 1.25496, 58], kind: 'terminal' }, // Sentosa Imbiah Receiving Terminal
];

function cableAxisAt(u: number): { fx: number; fy: number; nx: number; ny: number } {
  const idx = u <= 0.42 ? 0 : 1;
  const a = CABLE_STATIONS[idx].pos;
  const b = CABLE_STATIONS[idx + 1].pos;
  const dx = (b[0] - a[0]) * M_PER_DEG_LON;
  const dy = (b[1] - a[1]) * M_PER_DEG_LAT;
  const len = Math.hypot(dx, dy) || 1;
  const fx = dx / len;
  const fy = dy / len;
  return { fx, fy, nx: -fy, ny: fx };
}

function cableWayPoint(u: number, sideOffM = 0): [number, number, number] {
  let pt: [number, number, number];
  if (u <= 0.42) {
    const f = u / 0.42;
    const a = CABLE_STATIONS[0].pos;
    const b = CABLE_STATIONS[1].pos;
    const sag = Math.sin(f * Math.PI) * 5.2;
    pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f - sag];
  } else {
    const f = (u - 0.42) / 0.58;
    const a = CABLE_STATIONS[1].pos;
    const b = CABLE_STATIONS[2].pos;
    const sag = Math.sin(f * Math.PI) * 10.0;
    pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f - sag];
  }
  if (sideOffM === 0) return pt;
  const { nx, ny } = cableAxisAt(u);
  return [
    pt[0] + (nx * sideOffM) / M_PER_DEG_LON,
    pt[1] + (ny * sideOffM) / M_PER_DEG_LAT,
    pt[2],
  ];
}

function buildSentosaCableCar(quads: MeshQuad3D[], ribs: LandmarkRibPath[]) {
  for (let i = 0; i < CABLE_STATIONS.length; i++) {
    const st = CABLE_STATIONS[i];
    const [lon, lat, h] = st.pos;
    const uSample = i === 0 ? 0 : i === 1 ? 0.42 : 1;
    const { fx, fy, nx, ny } = cableAxisAt(uSample);

    if (st.kind === 'terminal') {
      // Grounded structural hilltop / station core shaft (z = 0 -> h-10)
      pushPrismBoxFrame(
        quads, lon, lat, [0, 0], [fx, fy], [nx, ny],
        [0, 0, 7.8, 9.0], [0, 0, 5.8, 6.8], 0, h - 10,
        [98, 34, 42, 255], [88, 30, 38, 255], [60, 18, 24, 255],
      );
      // Cantilevered upper Receiving Terminal Station Hall (z = h-10 -> h)
      pushPrismBoxFrame(
        quads, lon, lat, [0, 0], [fx, fy], [nx, ny],
        [0, 0, 10.5, 8.8], [0, 0, 9.6, 8.0], h - 10, h,
        [44, 114, 146, 255], [122, 46, 54, 255], [82, 28, 34, 255],
      );
    } else {
      // Rooftop Cable Car Station Penthouse & Bullwheel Housing seated cleanly atop HarbourFront Tower 2's 66m roof
      pushPrismBoxFrame(
        quads, lon, lat, [0, 0], [fx, fy], [nx, ny],
        [0, 0, 6.2, 5.4], [0, 0, 5.4, 4.6], 65.5, h,
        [38, 84, 108, 255], [88, 28, 34, 255], [62, 19, 24, 255],
      );
    }

    // Lateral bullwheel & receiving gantry crossbar anchored directly on station top
    const barHalfW = st.kind === 'pylon' ? 4.2 : 5.2;
    const pLeft: [number, number, number] = [
      lon - (nx * barHalfW) / M_PER_DEG_LON,
      lat - (ny * barHalfW) / M_PER_DEG_LAT,
      h + 0.45,
    ];
    const pRight: [number, number, number] = [
      lon + (nx * barHalfW) / M_PER_DEG_LON,
      lat + (ny * barHalfW) / M_PER_DEG_LAT,
      h + 0.45,
    ];
    ribs.push({ path: [pLeft, pRight], color: [118, 204, 232, 230], width: 2.0 });
  }

  // Twin parallel catenary cables anchored cleanly inside all 3 station gantries
  for (const sideOffM of [-2.4, 2.4]) {
    const cablePts: Array<[number, number, number]> = [];
    for (let i = 0; i <= 40; i++) {
      cablePts.push(cableWayPoint(i / 40, sideOffM));
    }
    ribs.push({ path: cablePts, color: [108, 190, 218, 195], width: 1.2 });
  }
}

// --- 15. THE INTERLACE (31-BAR STACKED 60° HEXAGONAL COMPLEX — STRICT PARCEL FIT & OXBLOOD PALETTE) ---
const INTERLACE_ORIGIN = { lon: 103.80350, lat: 1.28208 };
const INTERLACE_ROT = (10 * Math.PI) / 180;
const INTERLACE_SIDE_M = 44;
const INTERLACE_TIERS: Array<Array<[[number, number], [number, number]]>> = [
  // Tier 0 (12 ground-anchored bars, z = 0..15m)
  [
    [[1, -2], [2, -2]], [[2, 1], [1, 1]], [[-1, 1], [-2, 2]], [[0, -1], [-1, 0]],
    [[-1, -2], [0, -2]], [[-3, 2], [-3, 1]], [[0, -1], [-1, -1]], [[1, 1], [1, 0]],
    [[1, 0], [2, -1]], [[0, -3], [1, -3]], [[1, 0], [2, 0]], [[0, 1], [1, 0]],
  ],
  // Tier 1 (10 bridging bars resting on Tier 0 nodes, z = 15..30m)
  [
    [[-1, 1], [0, 1]], [[2, 0], [2, 1]], [[-2, 2], [-3, 2]], [[0, -2], [0, -1]],
    [[-1, -1], [-1, -2]], [[1, -3], [1, -2]], [[2, -2], [2, -1]], [[-1, 0], [-1, 1]],
    [[-1, -2], [0, -3]], [[0, -1], [1, -2]],
  ],
  // Tier 2 (6 bridging bars resting on Tier 1 nodes, z = 30..45m)
  [
    [[0, -1], [-1, 0]], [[-1, 1], [-2, 2]], [[-1, -2], [0, -2]],
    [[0, -3], [1, -3]], [[1, -2], [2, -2]], [[0, -1], [-1, -1]],
  ],
  // Tier 3 (3 crown bars resting on Tier 2 nodes, z = 45..60m)
  [
    [[-1, 0], [-1, 1]], [[0, -2], [0, -1]], [[-1, -1], [-1, -2]],
  ],
];

const INTERLACE_MEAN_XY: [number, number] = (() => {
  const seen = new Set<string>();
  let sx = 0;
  let sy = 0;
  let cnt = 0;
  const c = Math.cos(INTERLACE_ROT);
  const s = Math.sin(INTERLACE_ROT);
  for (const tier of INTERLACE_TIERS) {
    for (const bar of tier) {
      for (const [u, v] of bar) {
        const k = `${u},${v}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const rx = INTERLACE_SIDE_M * (u + 0.5 * v);
        const ry = INTERLACE_SIDE_M * (Math.sqrt(3) * 0.5 * v);
        sx += rx * c - ry * s;
        sy += rx * s + ry * c;
        cnt++;
      }
    }
  }
  return cnt > 0 ? [sx / cnt, sy / cnt] : [0, 0];
})();

function interlaceNodeXY(u: number, v: number): [number, number] {
  const rx = INTERLACE_SIDE_M * (u + 0.5 * v);
  const ry = INTERLACE_SIDE_M * (Math.sqrt(3) * 0.5 * v);
  const c = Math.cos(INTERLACE_ROT);
  const s = Math.sin(INTERLACE_ROT);
  return [rx * c - ry * s - INTERLACE_MEAN_XY[0], rx * s + ry * c - INTERLACE_MEAN_XY[1]];
}

function buildTheInterlace(quads: MeshQuad3D[], _ribs: LandmarkRibPath[]) {
  const { lon, lat } = INTERLACE_ORIGIN;

  // Exact desaturated matte Oxblood stops aligned seamlessly with surrounding SG buildings
  const tierColors: Array<{
    top: [number, number, number, number];
    lit: [number, number, number, number];
    dark: [number, number, number, number];
  }> = [
    { top: [72, 22, 28, 255], lit: [62, 19, 25, 255], dark: [42, 13, 17, 255] },
    { top: [82, 26, 32, 255], lit: [72, 22, 28, 255], dark: [48, 15, 20, 255] },
    { top: [92, 29, 35, 255], lit: [80, 25, 31, 255], dark: [54, 17, 22, 255] },
    { top: [102, 33, 40, 255], lit: [88, 28, 34, 255], dark: [60, 19, 24, 255] },
  ];

  // Track highest tier at each structural node for grounded vertical elevator core columns
  const nodeMaxZ = new Map<string, { xy: [number, number]; zMax: number }>();

  for (let t = 0; t < INTERLACE_TIERS.length; t++) {
    const z0 = t * 15;
    const z1 = z0 + 15;
    const col = tierColors[t];

    for (const [nodeA, nodeB] of INTERLACE_TIERS[t]) {
      const xyA = interlaceNodeXY(nodeA[0], nodeA[1]);
      const xyB = interlaceNodeXY(nodeB[0], nodeB[1]);

      for (const [nd, xy] of [[nodeA, xyA], [nodeB, xyB]] as const) {
        const nk = `${nd[0]},${nd[1]}`;
        const prev = nodeMaxZ.get(nk);
        if (!prev || z1 > prev.zMax) nodeMaxZ.set(nk, { xy: [xy[0], xy[1]], zMax: z1 });
      }

      const dx = xyB[0] - xyA[0];
      const dy = xyB[1] - xyA[1];
      const len = Math.hypot(dx, dy) || 1;
      const fx = dx / len;
      const fy = dy / len;
      const rx = -fy;
      const ry = fx;
      const midM: [number, number] = [(xyA[0] + xyB[0]) * 0.5, (xyA[1] + xyB[1]) * 0.5];
      const halfL = len * 0.5 + 5.5;
      const halfW = 6.2;

      pushPrismBoxFrame(
        quads, lon, lat, midM, [fx, fy], [rx, ry],
        [0, 0, halfL, halfW], [0, 0, halfL, halfW], z0, z1,
        col.top, col.lit, col.dark,
      );
    }
  }

  // Grounded structural elevator/stair cores in matching dark matte Oxblood down to z = 0
  for (const { xy, zMax } of nodeMaxZ.values()) {
    pushPrismBoxFrame(
      quads, lon, lat, xy, [1, 0], [0, 1],
      [0, 0, 4.0, 4.0], [0, 0, 3.8, 3.8], 0, zMax - 0.5,
      [60, 19, 24, 255], [52, 16, 21, 255], [42, 13, 17, 255],
    );
  }
}

export function buildStaticLandmarks(): StaticLandmarksData {
  const quads: MeshQuad3D[] = [];
  const ribs: LandmarkRibPath[] = [];
  const columns: LandmarkColumn[] = [];

  buildMarinaBaySands(quads, ribs);
  buildArtScienceMuseum(quads, ribs);
  buildSingaporeFlyer(quads, ribs);
  buildGardensByTheBay(quads, ribs);
  buildNationalStadium(quads, ribs);
  buildJewelChangi(quads, ribs);
  buildMandaiZoo(quads, ribs);
  buildUniversalStudios(quads, ribs);
  buildMarinaBarrage(quads, ribs);
  buildEsplanade(quads, ribs);
  buildHelixBridge(quads, ribs);
  buildMerlionPark(quads, ribs);
  buildIndoorStadium(quads, ribs);
  buildSentosaCableCar(quads, ribs);
  buildTheInterlace(quads, ribs);

  return { quads, ribs, columns };
}

// --- REAL-TIME LANDMARK ANIMATOR (NON-CLIPPING CONFINED EFFECTS) ---
export function createLandmarkAnimator(): LandmarkAnimator {
  const flyerSpokes: DynamicLineSegment[] = Array.from({ length: 28 }, () => ({
    source: [FLYER_ORIGIN.lon, FLYER_ORIGIN.lat, FLYER_HUB_Z],
    target: [FLYER_ORIGIN.lon, FLYER_ORIGIN.lat, FLYER_HUB_Z],
    color: [98, 174, 204, 150],
  }));

  const stadiumBeams: DynamicLineSegment[] = Array.from({ length: 4 }, () => ({
    source: [STADIUM_ORIGIN.lon, STADIUM_ORIGIN.lat, 4],
    target: [STADIUM_ORIGIN.lon, STADIUM_ORIGIN.lat, 46],
    color: [116, 198, 224, 145],
  }));

  const stadiumRings: Array<{
    path: Array<[number, number, number]>;
    color: [number, number, number, number];
  }> = [
    { path: [], color: [110, 205, 224, 185] },
    { path: [], color: [185, 92, 102, 165] },
  ];

  const ussGlobeRing: Array<{
    path: Array<[number, number, number]>;
    color: [number, number, number, number];
  }> = [{ path: [], color: [182, 236, 255, 225] }];

  // 4 Merlion water paths + 18 Marina Barrage spillway paths = 22 continuous water paths
  const waterStreams: DynamicPathItem[] = Array.from({ length: 22 }, () => ({
    path: [],
    color: [120, 214, 240, 200],
    width: 1.4,
  }));

  // 28 Flyer + 18 Supertree + 24 Jewel + 18 Mandai + 6 MBS Pool + 16 USS + 10 Cable Car + 1 ATC = 121 pulses
  const pulses: DynamicPoint[] = [];
  for (let i = 0; i < 28; i++) {
    pulses.push({ pos: [0, 0, 0], color: [176, 236, 255, 240], radius: 4.2 });
  }
  for (let i = 0; i < SUPERTREE_COORDS.length; i++) {
    pulses.push({ pos: [0, 0, 0], color: [110, 212, 208, 195], radius: 3.6 });
  }
  for (let i = 0; i < 24; i++) {
    pulses.push({ pos: [0, 0, 0], color: [130, 218, 245, 210], radius: 3.0 });
  }
  for (let i = 0; i < 18; i++) {
    const warm = i % 2 === 0;
    pulses.push({
      pos: [0, 0, 0],
      color: warm ? [220, 170, 108, 185] : [108, 204, 168, 180],
      radius: 3.2,
    });
  }
  for (let i = 0; i < 6; i++) {
    pulses.push({ pos: [0, 0, 0], color: [110, 210, 238, 180], radius: 3.0 });
  }
  // USS: 3 Human coaster cars + 3 Cylon coaster cars
  for (let i = 0; i < 3; i++) {
    pulses.push({ pos: [0, 0, 0], color: [255, 118, 124, 245], radius: 3.2 - i * 0.4 });
  }
  for (let i = 0; i < 3; i++) {
    pulses.push({ pos: [0, 0, 0], color: [136, 232, 255, 245], radius: 3.2 - i * 0.4 });
  }
  // USS: 5 Far Far Away Castle spire beacons + 5 Lagoon Lake Spectacular fountain sparkles
  for (let i = 0; i < 5; i++) {
    pulses.push({ pos: [0, 0, 0], color: [148, 224, 245, 215], radius: 2.2 });
  }
  for (let i = 0; i < 5; i++) {
    pulses.push({ pos: [0, 0, 0], color: [112, 212, 226, 195], radius: 2.8 });
  }
  // Sentosa Cable Car: 10 slow gliding cabins (5 outbound cyan, 5 inbound coral)
  for (let i = 0; i < 10; i++) {
    pulses.push({
      pos: [0, 0, 0],
      color: i % 2 === 0 ? [132, 220, 244, 240] : [218, 104, 112, 235],
      radius: 3.2,
    });
  }
  // Changi ATC Control Tower radar crown pulse
  pulses.push({ pos: [0, 0, 0], color: [118, 220, 242, 225], radius: 4.5 });

  const update = (timeSec: number, elevationScale: number) => {
    const s = elevationScale;
    let pIdx = 0;

    // 1. Spinning Singapore Flyer
    const omega = (Math.PI * 2) / 34;
    const baseAngle = timeSec * omega;
    const hub = toLngLatZ(FLYER_ORIGIN.lon, FLYER_ORIGIN.lat, 0, 0, FLYER_HUB_Z * s, FLYER_WHEEL_ROT);

    for (let i = 0; i < 28; i++) {
      const ang = baseAngle + (i / 28) * Math.PI * 2;
      const rim = flyerWheelPoint(ang, FLYER_R, 0);
      const scaledRim: [number, number, number] = [rim[0], rim[1], rim[2] * s];

      flyerSpokes[i].source = hub;
      flyerSpokes[i].target = scaledRim;

      pulses[pIdx].pos = scaledRim;
      pIdx++;
    }

    // 2. Supertree breathing canopy cores (lifted cleanly above beveled funnel crown so zero Z-clipping)
    for (let i = 0; i < SUPERTREE_COORDS.length; i++) {
      const st = SUPERTREE_COORDS[i];
      const wave = 0.5 + 0.5 * Math.sin(timeSec * 1.4 + i * 0.55);
      pulses[pIdx].pos = [st.lon, st.lat, (st.h + 2.6) * s];
      pulses[pIdx].color = [
        Math.round(80 + wave * 65),
        Math.round(182 + wave * 45),
        Math.round(185 + wave * 45),
        Math.round(120 + wave * 110),
      ];
      pulses[pIdx].radius = 3.0 + wave * 1.4;
      pIdx++;
    }

    // 3. Jewel Rain Vortex droplets strictly inside oculus (r: 2..7m, z: 2..32m)
    for (let i = 0; i < 24; i++) {
      const fall = ((timeSec * 0.42 + i / 24) % 1 + 1) % 1;
      const ang = i * 2.399 + timeSec * 0.6;
      const rad = 2 + (1 - fall) * 5;
      const z = (32 - fall * 30) * s;
      pulses[pIdx].pos = toLngLatZ(
        JEWEL_ORIGIN.lon,
        JEWEL_ORIGIN.lat,
        Math.cos(ang) * rad,
        Math.sin(ang) * rad,
        z,
      );
      pulses[pIdx].color = [132, 220, 245, Math.round((1 - fall * 0.65) * 220)];
      pIdx++;
    }

    // 4. Mandai Zoo low-altitude firefly motes strictly inside boardwalk (<= 86m)
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + timeSec * (0.05 + (i % 3) * 0.015);
      const radX = 64 + Math.sin(i * 1.9 + timeSec * 0.3) * 18;
      const radY = 44 + Math.cos(i * 2.1 + timeSec * 0.25) * 12;
      const z = (3.5 + Math.sin(timeSec * 1.2 + i) * 1.5) * s;
      pulses[pIdx].pos = toLngLatZ(
        MANDAI_ORIGIN.lon,
        MANDAI_ORIGIN.lat,
        Math.cos(ang) * radX,
        Math.sin(ang) * radY,
        z,
      );
      pIdx++;
    }

    // 5. MBS Infinity Pool water shimmer (on SkyPark surface)
    for (let i = 0; i < 6; i++) {
      const sPool = -0.68 + (i / 5) * 1.36;
      const nPool = -10.5 + Math.sin(timeSec * 1.6 + i) * 2.5;
      const p = mbsPoint(sPool, nPool, 202.2 * s);
      const wave = 0.5 + 0.5 * Math.sin(timeSec * 2.0 + i * 1.1);
      pulses[pIdx].pos = p;
      pulses[pIdx].color = [110, 210, 238, Math.round(135 + wave * 90)];
      pulses[pIdx].radius = 2.6 + wave * 1.1;
      pIdx++;
    }

    // 6. National Stadium interior pulsing rings & sweeping beams (STRICTLY inside oculus)
    for (let rIdx = 0; rIdx < 2; rIdx++) {
      const phase = ((timeSec * 0.35 + rIdx * 0.5) % 1 + 1) % 1;
      const rx = 16 + phase * 28;
      const ry = 11 + phase * 17;
      const z = (1.5 + phase * 4.0) * s;
      const ringPts: Array<[number, number, number]> = [];
      for (let k = 0; k <= 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        ringPts.push(
          toLngLatZ(
            STADIUM_ORIGIN.lon,
            STADIUM_ORIGIN.lat,
            Math.cos(a) * rx,
            Math.sin(a) * ry,
            z,
            STADIUM_ROT,
          ),
        );
      }
      stadiumRings[rIdx].path = ringPts;
      stadiumRings[rIdx].color =
        rIdx === 0
          ? [108, 206, 224, Math.round((1 - phase) * 205)]
          : [192, 92, 102, Math.round((1 - phase) * 190)];
    }

    for (let bIdx = 0; bIdx < 4; bIdx++) {
      const sweep = timeSec * 0.75 + (bIdx * Math.PI) / 2;
      const src = toLngLatZ(
        STADIUM_ORIGIN.lon,
        STADIUM_ORIGIN.lat,
        Math.cos(sweep) * 18,
        Math.sin(sweep) * 12,
        4 * s,
        STADIUM_ROT,
      );
      const dst = toLngLatZ(
        STADIUM_ORIGIN.lon,
        STADIUM_ORIGIN.lat,
        Math.cos(sweep + 0.35) * 28,
        Math.sin(sweep + 0.35) * 18,
        48 * s,
        STADIUM_ROT,
      );
      stadiumBeams[bIdx].source = src;
      stadiumBeams[bIdx].target = dst;
    }

    // 7. Universal Studios Singapore: Dueling Coasters + Castle Spires + Lake Spectacular + Globe Belt
    const uHuman = ((timeSec * 0.14) % 1 + 1) % 1;
    const uCylon = ((timeSec * 0.15 + 0.42) % 1 + 1) % 1;
    for (let i = 0; i < 3; i++) {
      const pH = coasterCurvePoint(false, ((uHuman - i * 0.016) % 1 + 1) % 1);
      pulses[pIdx].pos = [pH[0], pH[1], pH[2] * s];
      pIdx++;
    }
    for (let i = 0; i < 3; i++) {
      const pC = coasterCurvePoint(true, ((uCylon - i * 0.016) % 1 + 1) % 1);
      pulses[pIdx].pos = [pC[0], pC[1], pC[2] * s];
      pIdx++;
    }

    const cRot = (40 * Math.PI) / 180;
    const castleSpireTips: Array<[number, number, number]> = [
      [0, 0, 48.5],
      [-16, -13, 34.5],
      [16, -13, 34.5],
      [-16, 13, 32.5],
      [16, 13, 36.5],
    ];
    for (let i = 0; i < 5; i++) {
      const [dx, dy, z] = castleSpireTips[i];
      const glint = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(timeSec * 2.1 + i * 1.3));
      pulses[pIdx].pos = toLngLatZ(USS_CASTLE_ORIGIN.lon, USS_CASTLE_ORIGIN.lat, dx, dy, z * s, cRot);
      pulses[pIdx].color = [142, 220, 242, Math.round(glint * 225)];
      pIdx++;
    }

    // Lake Hollywood Spectacular fountain pulses strictly inside central lagoon water
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + timeSec * 0.35;
      const spray = 0.5 + 0.5 * Math.sin(timeSec * 2.6 + i * 1.1);
      pulses[pIdx].pos = toLngLatZ(
        USS_LAGOON_ORIGIN.lon,
        USS_LAGOON_ORIGIN.lat,
        Math.cos(ang) * 18,
        Math.sin(ang) * 11,
        (1.2 + spray * 3.2) * s,
      );
      pulses[pIdx].color = [108, 212, 232, Math.round(115 + spray * 110)];
      pIdx++;
    }

    // Rotating tilted equatorial orbit belt around the Universal Globe
    const beltPts: Array<[number, number, number]> = [];
    const beltTilt = 0.32;
    const beltSpin = timeSec * 0.65;
    for (let k = 0; k <= 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const xLocal = Math.cos(a) * 10.2;
      const yLocal = Math.sin(a) * 10.2;
      const yTilted = yLocal * Math.cos(beltTilt);
      const zLocal = yLocal * Math.sin(beltTilt);
      const rx = xLocal * Math.cos(beltSpin) - yTilted * Math.sin(beltSpin);
      const ry = xLocal * Math.sin(beltSpin) + yTilted * Math.cos(beltSpin);
      beltPts.push(toLngLatZ(USS_GLOBE_ORIGIN.lon, USS_GLOBE_ORIGIN.lat, rx, ry, (14.0 + zLocal) * s));
    }
    ussGlobeRing[0].path = beltPts;

    // 8. Merlion Park: Smooth Parabolic Jet Stream + Mist Envelope + 2 Expanding Bay Ripples
    const merOuterArc: Array<[number, number, number]> = [];
    const merCoreArc: Array<[number, number, number]> = [];
    for (let i = 0; i <= 21; i++) {
      const f = i / 21;
      const distM = 3.4 + f * 23.6;
      const zJet = 12.9 * (1 - f * f) + 0.35 * f;
      const jitter = Math.sin(f * Math.PI * 4 - timeSec * 5.5) * 0.14 * f;
      merOuterArc.push(
        toLngLatZ(MERLION_ORIGIN.lon, MERLION_ORIGIN.lat, distM, jitter, zJet * s, MERLION_ROT),
      );
      merCoreArc.push(
        toLngLatZ(MERLION_ORIGIN.lon, MERLION_ORIGIN.lat, distM, 0, zJet * s, MERLION_ROT),
      );
    }
    const corePulse = 0.72 + 0.28 * Math.sin(timeSec * 3.2);
    waterStreams[0] = { path: merOuterArc, color: [102, 206, 236, 115], width: 1.9 };
    waterStreams[1] = {
      path: merCoreArc,
      color: [168, 234, 252, Math.round(corePulse * 235)],
      width: 0.85,
    };

    for (let rIdx = 0; rIdx < 2; rIdx++) {
      const phase = ((timeSec * 0.55 + rIdx * 0.5) % 1 + 1) % 1;
      const rad = 1.6 + phase * 9.9;
      const ring: Array<[number, number, number]> = [];
      for (let k = 0; k <= 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        ring.push(
          toLngLatZ(
            MERLION_ORIGIN.lon,
            MERLION_ORIGIN.lat,
            27 + Math.cos(a) * rad,
            Math.sin(a) * rad * 0.78,
            0.35 * s,
            MERLION_ROT,
          ),
        );
      }
      waterStreams[2 + rIdx] = {
        path: ring,
        color: [128, 222, 246, Math.round((1 - phase) * 185)],
        width: 0.85,
      };
    }

    // 9. Marina Barrage: 9 Open-Water Wide Crest-Gate Weir Spillways + 9 Seaward Whitewater Foam Ripples
    for (let g = 0; g < 9; g++) {
      const arc: Array<[number, number, number]> = [];
      for (let k = 0; k <= 11; k++) {
        const f = k / 11;
        const sideM = 8.0 + f * 16.0;
        const zFlow = (1.9 * (1 - f * f) + 0.35 * f) * s;
        arc.push(barrageGatePoint(g, sideM, zFlow));
      }
      const shimmer = 0.65 + 0.35 * Math.sin(timeSec * 2.8 - g * 0.75);
      waterStreams[4 + g] = {
        path: arc,
        color: [76, 178, 210, Math.round(shimmer * 145)],
        width: 8.5,
      };

      const phase = ((timeSec * 0.45 + g * 0.14) % 1 + 1) % 1;
      const foamSide = 13.0 + phase * 14.0;
      const ripple: Array<[number, number, number]> = [];
      for (let m = -2; m <= 2; m++) {
        const gFrac = g + m * 0.16;
        const bulge = Math.cos((m / 2) * (Math.PI / 2)) * 2.2;
        ripple.push(barrageGatePoint(gFrac, foamSide + bulge, 0.35 * s));
      }
      waterStreams[13 + g] = {
        path: ripple,
        color: [138, 224, 248, Math.round((1 - phase) * 185)],
        width: 1.8,
      };
    }

    // 10. Sentosa Cable Car: 10 slow gliding cabins smoothly riding twin catenary alignment
    for (let i = 0; i < 10; i++) {
      const isReturn = i % 2 === 1;
      const rawU = ((timeSec * 0.008 + Math.floor(i / 2) * 0.2) % 1 + 1) % 1;
      const u = isReturn ? 1 - rawU : rawU;
      const sideOffM = isReturn ? 2.4 : -2.4;
      const cp = cableWayPoint(u, sideOffM);
      pulses[pIdx].pos = [cp[0], cp[1], (cp[2] - 1.5) * s];
      pIdx++;
    }

    // 11. Changi ATC Control Tower radar crown pulse
    const atcSweep = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(timeSec * 2.8));
    pulses[pIdx].pos = [103.98933, 1.35916, 83 * s];
    pulses[pIdx].color = [118, 222, 246, Math.round(atcSweep * 235)];
    pIdx++;
  };

  update(0, 1);

  return {
    flyerSpokes,
    stadiumBeams,
    pulses,
    stadiumRings,
    ussGlobeRing,
    waterStreams,
    update,
  };
}
