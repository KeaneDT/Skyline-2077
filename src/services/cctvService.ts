export interface NetcamCamera {
  id: string;
  expressway: string;
  label: string;
  imageUrl: string;
  lng: number;
  lat: number;
  timestampSgt: string;
  width: number;
  height: number;
}

interface TrafficImagesResponse {
  items?: Array<{
    timestamp?: string;
    cameras?: Array<{
      camera_id: string;
      image: string;
      timestamp: string;
      location: { latitude: number; longitude: number };
      image_metadata?: { width?: number; height?: number };
    }>;
  }>;
}

let cachedCams: NetcamCamera[] | null = null;
let cachedCamsAtMs = 0;
let inFlightCams: Promise<NetcamCamera[]> | null = null;

function resolveExpressway(cameraId: string): string {
  const prefix = cameraId.slice(0, 2);
  switch (prefix) {
    case '10':
      return 'KPE / ECP';
    case '11':
      return 'TPE / SLE';
    case '15':
      return 'MCE / ECP';
    case '17':
      return 'CTE CORRIDOR';
    case '27':
      return 'BKE / WOODLANDS';
    case '37':
      return 'ECP / MARINA';
    case '47':
      return 'AYE / TUAS';
    case '57':
      return 'ECP EAST COAST';
    case '67':
      return 'PIE CORRIDOR';
    case '77':
      return 'TPE CORRIDOR';
    case '87':
      return 'KJE CORRIDOR';
    case '97':
      return 'SLE CORRIDOR';
    default:
      return 'EXPRESSWAY NETCAM';
  }
}

function formatSgtTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'LIVE SGT';
  const sgt = new Date(ms + 8 * 3600000);
  const hh = String(sgt.getUTCHours()).padStart(2, '0');
  const mm = String(sgt.getUTCMinutes()).padStart(2, '0');
  const ss = String(sgt.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} SGT`;
}

export async function fetchNetcamCameras(forceRefresh = false): Promise<NetcamCamera[]> {
  if (!forceRefresh && cachedCams && Date.now() - cachedCamsAtMs < 45_000) {
    return cachedCams;
  }
  if (inFlightCams) {
    return inFlightCams;
  }

  inFlightCams = (async () => {
    const res = await fetch('https://api.data.gov.sg/v1/transport/traffic-images');
    if (!res.ok) {
      throw new Error(`Traffic images API failed (${res.status})`);
    }
    const json = (await res.json()) as TrafficImagesResponse;
    const rawCams = json.items?.[0]?.cameras ?? [];

    const parsed = rawCams
      .filter(
        (c) =>
          Boolean(c.camera_id) &&
          Boolean(c.image) &&
          Number.isFinite(c.location?.longitude) &&
          Number.isFinite(c.location?.latitude),
      )
      .map((c) => {
        const expressway = resolveExpressway(c.camera_id);
        return {
          id: c.camera_id,
          expressway,
          label: `CAM ${c.camera_id} // ${expressway}`,
          imageUrl: c.image,
          lng: c.location.longitude,
          lat: c.location.latitude,
          timestampSgt: formatSgtTimestamp(c.timestamp),
          width: c.image_metadata?.width ?? 1920,
          height: c.image_metadata?.height ?? 1080,
        };
      });

    cachedCams = parsed;
    cachedCamsAtMs = Date.now();
    return parsed;
  })().finally(() => {
    inFlightCams = null;
  });

  return inFlightCams;
}
