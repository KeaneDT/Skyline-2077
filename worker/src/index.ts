export interface Env {
  LTA_ACCOUNT_KEY: string;
  ALLOWED_ORIGINS?: string;
  CACHE_TTL_SECONDS?: string;
}

const ROUTES: Record<string, string> = {
  '/incidents': 'https://datamall2.mytransport.sg/ltaodataservice/TrafficIncidents',
  '/speed-bands': 'https://datamall2.mytransport.sg/ltaodataservice/v3/TrafficSpeedBands',
  '/train-alerts': 'https://datamall2.mytransport.sg/ltaodataservice/TrainServiceAlerts',
};

function isAllowedOrigin(origin: string | null, allowedList: string): string | null {
  if (!origin) return null;
  const patterns = allowedList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const p of patterns) {
    if (p === origin) return origin;
    if (p.startsWith('https://*.')) {
      const suffix = p.slice('https://*'.length);
      if (origin.startsWith('https://') && origin.endsWith(suffix)) return origin;
    }
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const requestOrigin = request.headers.get('Origin');
    const allowedOrigin = isAllowedOrigin(
      requestOrigin,
      env.ALLOWED_ORIGINS ?? 'http://localhost:5173',
    );
    if (requestOrigin && !allowedOrigin) {
      return Response.json({ error: 'Origin not allowed' }, { status: 403 });
    }

    const corsHeaders: Record<string, string> = {
      ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== 'GET') {
      return new Response('Method Not Allowed', { status: 405, headers: corsHeaders });
    }

    const url = new URL(request.url);

    // Public, key-free MSS weather.gov.sg 50km/240km radar PNG proxy (avoids browser CORS blocks on GitHub Pages)
    if (url.pathname.startsWith('/mss-radar/')) {
      const subPath = url.pathname.slice('/mss-radar/'.length);
      const valid50 = /^50km\/v2\/dpsri_70km_\d{16}dBR\.dpsri\.png$/.test(subPath);
      const valid240 = /^240km\/dpsri_240km_\d{16}dBR\.dpsri\.png$/.test(subPath);
      if (!valid50 && !valid240) {
        return Response.json({ error: 'Invalid radar path' }, { status: 400, headers: corsHeaders });
      }
      const cache = caches.default;
      const cacheKey = new Request(url.toString(), { method: 'GET' });
      const cached = await cache.match(cacheKey);
      if (cached) {
        const hit = new Response(cached.body, cached);
        for (const [k, v] of Object.entries(corsHeaders)) hit.headers.set(k, v);
        return hit;
      }
      const mssRes = await fetch(`https://www.weather.gov.sg/files/rainarea/${subPath}`);
      const buf = await mssRes.arrayBuffer();
      const out = new Response(buf, {
        status: mssRes.status,
        headers: {
          ...corsHeaders,
          'Content-Type': mssRes.headers.get('Content-Type') ?? 'image/png',
          'Cache-Control': mssRes.ok ? 'public, max-age=600' : 'public, max-age=30',
        },
      });
      if (mssRes.ok) ctx.waitUntil(cache.put(cacheKey, out.clone()));
      return out;
    }

    const upstream = ROUTES[url.pathname];
    if (!upstream) {
      return Response.json({ error: 'Not Found' }, { status: 404, headers: corsHeaders });
    }

    if (!env.LTA_ACCOUNT_KEY) {
      return Response.json(
        { error: 'LTA_ACCOUNT_KEY secret is not configured on this Worker.' },
        { status: 503, headers: corsHeaders },
      );
    }

    const ttl = Math.max(30, Number(env.CACHE_TTL_SECONDS ?? '120') || 120);
    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: 'GET' });
    const cached = await cache.match(cacheKey);
    if (cached) {
      const hit = new Response(cached.body, cached);
      for (const [k, v] of Object.entries(corsHeaders)) hit.headers.set(k, v);
      return hit;
    }

    const ltaRes = await fetch(upstream, {
      headers: {
        AccountKey: env.LTA_ACCOUNT_KEY,
        accept: 'application/json',
      },
    });
    const body = await ltaRes.text();
    const out = new Response(body, {
      status: ltaRes.status,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${ttl}`,
      },
    });

    if (ltaRes.ok) {
      ctx.waitUntil(cache.put(cacheKey, out.clone()));
    }
    return out;
  },
};
