export interface ChangiPlaneQuad {
  ring: Array<[number, number, number]>;
  color: [number, number, number, number];
}

export interface ChangiShadowQuad {
  ring: Array<[number, number, number]>;
}

export interface ChangiFlightTrail {
  path: Array<[number, number, number]>;
  color: [number, number, number, number];
}

export interface ChangiBeaconPoint {
  pos: [number, number, number];
  color: [number, number, number, number];
  radius: number;
}

export interface ChangiFlightSystem {
  planes: ChangiPlaneQuad[];
  shadows: ChangiShadowQuad[];
  trails: ChangiFlightTrail[];
  beacons: ChangiBeaconPoint[];
  update: (timeSec: number, elevationScale: number) => void;
}

const M_PER_DEG_LON = 111320;
const M_PER_DEG_LAT = 110574;

// Verified OpenFreeMap Changi Runways
const RWY_02L_ORIGIN: [number, number] = [103.97746, 1.34895];
const RWY_02L_END: [number, number] = [103.9915, 1.38223];

const RWY_02C_ORIGIN: [number, number] = [103.98497, 1.3288];
const RWY_02C_END: [number, number] = [103.99896, 1.36195];

function makeFrame(origin: [number, number], end: [number, number]) {
  const dx = (end[0] - origin[0]) * M_PER_DEG_LON;
  const dy = (end[1] - origin[1]) * M_PER_DEG_LAT;
  const len = Math.hypot(dx, dy);
  const fx = dx / len;
  const fy = dy / len;
  // Right perpendicular points ESE (+R = east of runway, -R = west of runway)
  const rx = fy;
  const ry = -fx;

  const toLonLat = (sM: number, rightM: number): [number, number] => [
    origin[0] + (fx * sM + rx * rightM) / M_PER_DEG_LON,
    origin[1] + (fy * sM + ry * rightM) / M_PER_DEG_LAT,
  ];
  return { origin, len, fx, fy, rx, ry, toLonLat };
}

const FRAME_02L = makeFrame(RWY_02L_ORIGIN, RWY_02L_END);
const FRAME_02C = makeFrame(RWY_02C_ORIGIN, RWY_02C_END);

interface Waypoint {
  t: number; // 0..1 normalized within 96s ATC cycle
  s: number; // meters along runway axis
  r: number; // meters perpendicular right (+ = ESE, - = WNW)
  z: number; // altitude meters
}

function evalWaypoints(wps: Waypoint[], u: number): {
  s: number;
  r: number;
  z: number;
  ds: number;
  dr: number;
  dz: number;
  tangentLen: number;
} {
  let i = 0;
  while (i < wps.length - 2 && wps[i + 1].t < u) i++;
  const a = wps[i];
  const b = wps[i + 1];
  const span = Math.max(1e-5, b.t - a.t);
  const f = Math.max(0, Math.min(1, (u - a.t) / span));

  // Smooth hermite-like ease on takeoff/landing segments when marked by closely placed knots
  const s = a.s + (b.s - a.s) * f;
  const r = a.r + (b.r - a.r) * f;
  const z = a.z + (b.z - a.z) * f;

  const ds = b.s - a.s;
  const dr = b.r - a.r;
  const dz = b.z - a.z;
  return { s, r, z, ds, dr, dz, tangentLen: Math.hypot(ds, dr) };
}

// Arrival schedule along 02L (approach from SSW -> rollout -> Taxiway W -> Terminal 3/1 Gate)
function makeArrivalWaypoints(gateS: number): Waypoint[] {
  const exitS = Math.min(2850, gateS + 300);
  return [
    { t: 0.0, s: -3200, r: 0, z: 215 }, // Final approach on ILS 02L glidepath
    { t: 0.34, s: 320, r: 0, z: 1.0 },  // Touchdown past 02L threshold
    { t: 0.44, s: 1200, r: 0, z: 1.0 },
    { t: 0.54, s: 2050, r: 0, z: 1.0 }, // High-speed rollout deceleration
    { t: 0.62, s: Math.min(2550, exitS - 250), r: 140, z: 1.0 }, // Rapid exit onto Taxiway W
    { t: 0.72, s: exitS, r: 245, z: 1.0 }, // Taxiway W parallel roll
    { t: 0.85, s: gateS, r: 245, z: 1.0 }, // Turn in to Terminal 3/1 apron
    { t: 0.94, s: gateS, r: 425, z: 1.0 }, // Gate stand
    { t: 1.0, s: gateS, r: 425, z: 1.0 },
  ];
}

// Departure schedule along 02C (Terminal 2/4 Gate -> Taxiway E -> Lineup 02C -> Takeoff climb over sea)
function makeDepartureWaypoints(gateS: number): Waypoint[] {
  return [
    { t: 0.0, s: gateS, r: -410, z: 1.0 },   // Parked / pushback from Terminal 2 / 4 gate
    { t: 0.08, s: gateS, r: -245, z: 1.0 },  // Enter Taxiway E
    { t: 0.38, s: 520, r: -245, z: 1.0 },    // Taxi SSW along Taxiway E toward 02C threshold
    { t: 0.45, s: 140, r: -160, z: 1.0 },    // Turn into holding bay
    { t: 0.50, s: 140, r: 0, z: 1.0 },       // Line up & hold on Runway 02C
    { t: 0.54, s: 160, r: 0, z: 1.0 },       // Brake release
    { t: 0.60, s: 650, r: 0, z: 1.0 },       // Takeoff roll accelerating
    { t: 0.67, s: 1650, r: 0, z: 1.2 },      // Vr / Rotate!
    { t: 0.75, s: 2950, r: 0, z: 68 },       // Initial climb over runway end
    { t: 1.0, s: 7200, r: 0, z: 295 },       // Climb out NNE over Singapore Strait
  ];
}

interface ScheduledFlight {
  frame: typeof FRAME_02L;
  waypoints: Waypoint[];
  phaseOffset: number;
  kind: 'arrival' | 'departure';
}

const CYCLE_SEC = 96;

const FLIGHT_SCHEDULE: ScheduledFlight[] = [
  { frame: FRAME_02L, waypoints: makeArrivalWaypoints(2150), phaseOffset: 0.0, kind: 'arrival' },
  { frame: FRAME_02L, waypoints: makeArrivalWaypoints(2600), phaseOffset: 0.33, kind: 'arrival' },
  { frame: FRAME_02L, waypoints: makeArrivalWaypoints(1780), phaseOffset: 0.66, kind: 'arrival' },
  { frame: FRAME_02C, waypoints: makeDepartureWaypoints(2950), phaseOffset: 0.14, kind: 'departure' },
  { frame: FRAME_02C, waypoints: makeDepartureWaypoints(1950), phaseOffset: 0.48, kind: 'departure' },
  { frame: FRAME_02C, waypoints: makeDepartureWaypoints(950), phaseOffset: 0.81, kind: 'departure' },
];

export function createChangiFlightSystem(): ChangiFlightSystem {
  // Each aircraft = 3 quads (fuselage, swept wings, crimson tailfin) -> 18 plane quads
  const planes: ChangiPlaneQuad[] = [];
  const shadows: ChangiShadowQuad[] = [];
  const trails: ChangiFlightTrail[] = [];

  for (let i = 0; i < FLIGHT_SCHEDULE.length; i++) {
    planes.push(
      { ring: [], color: [204, 228, 242, 255] },
      { ring: [], color: [174, 206, 224, 255] },
      { ring: [], color: [218, 86, 94, 255] },
    );
    shadows.push({ ring: [] });
    trails.push({
      path: [],
      color: FLIGHT_SCHEDULE[i].kind === 'arrival' ? [98, 196, 224, 150] : [220, 118, 108, 150],
    });
  }

  // Runway 02L & 02C threshold + midfield guide strobes
  const beacons: ChangiBeaconPoint[] = [];
  const strobeCoords: Array<{ pt: [number, number]; col: [number, number, number, number] }> = [
    { pt: FRAME_02L.toLonLat(0, -18), col: [110, 214, 198, 200] },
    { pt: FRAME_02L.toLonLat(0, 18), col: [110, 214, 198, 200] },
    { pt: FRAME_02C.toLonLat(0, -18), col: [224, 122, 104, 200] },
    { pt: FRAME_02C.toLonLat(0, 18), col: [224, 122, 104, 200] },
  ];
  for (const st of strobeCoords) {
    beacons.push({ pos: [st.pt[0], st.pt[1], 1.5], color: st.col, radius: 5.5 });
  }

  const update = (timeSec: number, elevationScale: number) => {
    const sScale = elevationScale;

    for (let fIdx = 0; fIdx < FLIGHT_SCHEDULE.length; fIdx++) {
      const fl = FLIGHT_SCHEDULE[fIdx];
      const u = ((timeSec / CYCLE_SEC + fl.phaseOffset) % 1 + 1) % 1;
      const st = evalWaypoints(fl.waypoints, u);

      // Compute world forward tangent (hx, hy) from runway-local tangent (ds, dr)
      let hx = fl.frame.fx * st.ds + fl.frame.rx * st.dr;
      let hy = fl.frame.fy * st.ds + fl.frame.ry * st.dr;
      const hLen = Math.hypot(hx, hy);
      if (hLen < 0.05) {
        hx = fl.frame.fx;
        hy = fl.frame.fy;
      } else {
        hx /= hLen;
        hy /= hLen;
      }
      const rx = hy;
      const ry = -hx;

      const [cLon, cLat] = fl.frame.toLonLat(st.s, st.r);
      const zCenter = st.z * sScale;
      const pitchSlope = st.tangentLen > 1 ? Math.max(-0.18, Math.min(0.24, st.dz / st.tangentLen)) : 0;

      const toWorld = (fwdM: number, sideM: number, upM: number): [number, number, number] => [
        cLon + (hx * fwdM + rx * sideM) / M_PER_DEG_LON,
        cLat + (hy * fwdM + ry * sideM) / M_PER_DEG_LAT,
        Math.max(0.4, zCenter + (upM + fwdM * pitchSlope) * sScale),
      ];

      // 1. Sleek 44m Widebody Fuselage Diamond-Quad
      const pBase = fIdx * 3;
      const nose = toWorld(24, 0, 1.8);
      const fL = toWorld(5, -3.4, 2.2);
      const fR = toWorld(5, 3.4, 2.2);
      const tail = toWorld(-22, 0, 2.4);
      planes[pBase].ring = [nose, fR, tail, fL, nose];

      // 2. Swept Main Wings
      const wRootF = toWorld(7, 0, 1.5);
      const wTipR = toWorld(-11, 23, 2.2);
      const wRootA = toWorld(-7, 0, 1.5);
      const wTipL = toWorld(-11, -23, 2.2);
      planes[pBase + 1].ring = [wRootF, wTipR, wRootA, wTipL, wRootF];

      // 3. Elevated Vertical Tailfin (crimson airline livery accent)
      const tfF = toWorld(-12, 0, 2.4);
      const tfTop = toWorld(-23, 0, 10.5);
      const tfAft = toWorld(-21, 0, 2.4);
      const tfSide = toWorld(-17, 1.1, 2.4);
      planes[pBase + 2].ring = [tfF, tfTop, tfAft, tfSide, tfF];

      // 4. Projected Ground Shadow when airborne (or tight footprint shadow on tarmac)
      const shOffLon = (zCenter * 0.42) / M_PER_DEG_LON;
      const shOffLat = -(zCenter * 0.42) / M_PER_DEG_LAT;
      const sh = (fwdM: number, sideM: number): [number, number, number] => [
        cLon + (hx * fwdM + rx * sideM) / M_PER_DEG_LON + shOffLon,
        cLat + (hy * fwdM + ry * sideM) / M_PER_DEG_LAT + shOffLat,
        0.35,
      ];
      shadows[fIdx].ring = [sh(22, 0), sh(-9, 20), sh(-20, 0), sh(-9, -20), sh(22, 0)];

      // 5. Trailing Vector Wake while airborne or rolling fast on runway
      if (st.z > 2.5 || (u > 0.56 && u < 0.78 && fl.kind === 'departure') || (u > 0.25 && u < 0.5 && fl.kind === 'arrival')) {
        const trailPts: Array<[number, number, number]> = [];
        for (let tStep = 0; tStep < 6; tStep++) {
          const tu = ((u - tStep * 0.014) % 1 + 1) % 1;
          // Don't wrap trail across cycle boundary jump
          if (u - tStep * 0.014 < 0) break;
          const pst = evalWaypoints(fl.waypoints, tu);
          const [tlon, tlat] = fl.frame.toLonLat(pst.s, pst.r);
          trailPts.push([tlon, tlat, Math.max(0.8, (pst.z + 1.5) * sScale)]);
        }
        trails[fIdx].path = trailPts.length >= 2 ? trailPts : [];
      } else {
        trails[fIdx].path = [];
      }
    }

    // Subtle synchronized approach/departure threshold pulse
    const pulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(timeSec * 3.0));
    for (let i = 0; i < beacons.length; i++) {
      beacons[i].color[3] = Math.round(pulse * 215);
      beacons[i].pos[2] = 1.5 * sScale;
    }
  };

  update(0, 1);

  return {
    planes,
    shadows,
    trails,
    beacons,
    update,
  };
}
