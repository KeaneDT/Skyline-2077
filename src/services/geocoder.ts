export interface SgLocationResult {
  id: string;
  name: string;
  address: string;
  roadName: string;
  postalCode?: string;
  lat: number;
  lng: number;
}

interface PhotonFeature {
  geometry: {
    coordinates: [number, number];
  };
  properties: {
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    district?: string;
    city?: string;
    countrycode?: string;
  };
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

interface NominatimItem {
  place_id: number;
  name?: string;
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    road?: string;
    postcode?: string;
    suburb?: string;
  };
}

export async function searchSingaporeLocations(
  query: string,
  signal?: AbortSignal,
): Promise<SgLocationResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  // 1. Primary: Photon (fast, keyless, CORS-friendly, supports landmarks, MRT & postal codes)
  try {
    const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(
      trimmed,
    )}&lat=1.3521&lon=103.8198&limit=10&bbox=103.55,1.14,104.12,1.49`;
    const res = await fetch(photonUrl, { signal });
    if (res.ok) {
      const data: PhotonResponse = await res.json();
      const seen = new Set<string>();
      const mapped: SgLocationResult[] = [];

      for (const feat of data.features ?? []) {
        const [lng, lat] = feat.geometry.coordinates;
        const p = feat.properties;
        if (p.countrycode && p.countrycode.toUpperCase() !== 'SG') continue;

        const name =
          p.name ||
          [p.housenumber, p.street].filter(Boolean).join(' ') ||
          p.postcode ||
          'SINGAPORE LOCATION';
        const addrParts = [
          p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street,
          p.district,
          p.postcode ? `S(${p.postcode})` : undefined,
        ].filter(Boolean);
        const address = addrParts.join(', ') || 'Singapore';

        const dedupKey = `${name.toLowerCase()}|${lat.toFixed(3)}|${lng.toFixed(3)}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);

        mapped.push({
          id: `${p.osm_id ?? mapped.length}-${lat.toFixed(5)}`,
          name,
          address,
          roadName: p.street || p.district || 'SINGAPORE GRID',
          postalCode: p.postcode,
          lat,
          lng,
        });

        if (mapped.length >= 6) break;
      }

      if (mapped.length > 0) return mapped;
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    // Fall through to Nominatim backup
  }

  // 2. Fallback: Nominatim (restricted to Singapore)
  const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
    trimmed,
  )}&countrycodes=sg&format=jsonv2&addressdetails=1&limit=6`;
  const nomRes = await fetch(nomUrl, { signal });
  if (!nomRes.ok) {
    throw new Error(`Location search failed (${nomRes.status})`);
  }

  const nomItems: NominatimItem[] = await nomRes.json();
  return nomItems.map((item) => {
    const lat = Number.parseFloat(item.lat);
    const lng = Number.parseFloat(item.lon);
    return {
      id: `nom-${item.place_id}`,
      name: item.name || item.display_name.split(',')[0] || 'SINGAPORE LOCATION',
      address: item.display_name,
      roadName: item.address?.road || item.address?.suburb || 'SINGAPORE GRID',
      postalCode: item.address?.postcode,
      lat,
      lng,
    };
  });
}
