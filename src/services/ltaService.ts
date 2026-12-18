export interface LtaIncident {
  id: string;
  type: string;
  message: string;
  lng: number;
  lat: number;
  severity: 'high' | 'medium';
}

export interface MrtServiceAlert {
  status: number;
  affectedLines: string[];
  message: string;
}

export interface LtaLiveFeed {
  configured: boolean;
  connected: boolean;
  incidents: LtaIncident[];
  trainAlerts: MrtServiceAlert | null;
}

interface RawIncidentsPayload {
  value?: Array<{
    Type?: string;
    Latitude?: number;
    Longitude?: number;
    Message?: string;
  }>;
}

interface RawTrainAlertsPayload {
  value?: {
    Status?: number;
    AffectedSegments?: Array<{ Line?: string }>;
    Message?: Array<{ Content?: string }>;
  };
}

export function isLtaProxyConfigured(): boolean {
  const raw = (import.meta.env.VITE_LTA_PROXY_URL as string | undefined)?.trim();
  return Boolean(raw);
}

export async function fetchLtaLiveFeed(signal?: AbortSignal): Promise<LtaLiveFeed> {
  const baseUrl = (import.meta.env.VITE_LTA_PROXY_URL as string | undefined)?.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    return {
      configured: false,
      connected: false,
      incidents: [],
      trainAlerts: null,
    };
  }

  try {
    const [incRes, trainRes] = await Promise.all([
      fetch(`${baseUrl}/incidents`, { signal }),
      fetch(`${baseUrl}/train-alerts`, { signal }),
    ]);

    const incidents: LtaIncident[] = [];
    if (incRes.ok) {
      const incJson = (await incRes.json()) as RawIncidentsPayload;
      for (const [idx, item] of (incJson.value ?? []).entries()) {
        if (!Number.isFinite(item.Longitude) || !Number.isFinite(item.Latitude)) continue;
        const type = (item.Type ?? 'INCIDENT').toUpperCase();
        incidents.push({
          id: `lta-inc-${idx}-${item.Latitude?.toFixed(4)}-${item.Longitude?.toFixed(4)}`,
          type,
          message: item.Message ?? 'Active traffic advisory reported.',
          lng: item.Longitude as number,
          lat: item.Latitude as number,
          severity: type.includes('ACCIDENT') || type.includes('ROADBLOCK') ? 'high' : 'medium',
        });
      }
    }

    let trainAlerts: MrtServiceAlert | null = null;
    if (trainRes.ok) {
      const trJson = (await trainRes.json()) as RawTrainAlertsPayload;
      if (trJson.value && typeof trJson.value.Status === 'number') {
        trainAlerts = {
          status: trJson.value.Status,
          affectedLines: (trJson.value.AffectedSegments ?? [])
            .map((s) => s.Line ?? '')
            .filter(Boolean),
          message: trJson.value.Message?.map((m) => m.Content ?? '').filter(Boolean).join(' ') ?? '',
        };
      }
    }

    return {
      configured: true,
      connected: incRes.ok || trainRes.ok,
      incidents,
      trainAlerts,
    };
  } catch {
    return {
      configured: true,
      connected: false,
      incidents: [],
      trainAlerts: null,
    };
  }
}
