# Free Cloudflare Worker Proxy for LTA DataMall & Official MSS Radar

This optional Worker keeps your LTA DataMall `AccountKey` 100% off GitHub and out of browser JavaScript bundles while also proxying official `weather.gov.sg` 50 km / 240 km radar PNGs with CORS headers on Cloudflare's free tier (100,000 requests/day, zero credit card required).

## Setup
1. Register a free LTA DataMall API AccountKey at https://datamall.lta.gov.sg/
2. Install Wrangler and authenticate:
   ```bash
   npx wrangler login
   ```
3. Store your LTA AccountKey as an **encrypted Worker secret** (never commit it to any file):
   ```bash
   cd worker
   npx wrangler secret put LTA_ACCOUNT_KEY
   ```
4. Set `ALLOWED_ORIGINS` in `worker/wrangler.toml` to include `http://localhost:5173` and your exact `https://<your-github-username>.github.io` origin (avoid wildcard origins so other sites cannot consume your quota).
5. Deploy:
   ```bash
   npx wrangler deploy
   ```
6. Put the deployed Worker URL into your local `.env.local` or GitHub Pages build environment variable:
   ```env
   VITE_LTA_PROXY_URL=https://skyline-lta-proxy.<your-subdomain>.workers.dev
   ```
