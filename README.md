# SKYLINE // SG-2077

[![Deploy to GitHub Pages](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-5ea3c2?style=flat-square&logo=github)](https://keanedt.github.io/Skyline-2077/)
[![Zero Paid APIs](https://img.shields.io/badge/Cost-%240.00%20Free%20Stack-b54d5e?style=flat-square)](README.md#zero-key-leak-security--optional-lta-proxy)
[![React + MapLibre + deck.gl](https://img.shields.io/badge/Engine-React%2019%20%C2%B7%20MapLibre%20%C2%B7%20deck.gl-060b16?style=flat-square)](README.md#architecture--tech-stack)

An interactive **Cyberpunk 2077–inspired 3D tactical map of Singapore** rendered in matte **Oxblood × Nocturne × Cerulean** with always-loaded 3D city massing, sculpted landmarks, elevated box-girder expressways, a dedicated **MRT Holo-Rail** view, real-time **50 km / 240 km weather radar volumetric clouds**, and zoom-clustered **expressway live CCTV cameras** — running smoothly at **130–144 FPS** on a 100% free stack.

![SKYLINE SG-2077 Marina Bay & CBD 3D Tactical View](docs/screenshots/hero-cbd-3d.png)

---

## Core Features

### 1. Singapore-Only 3D City Grid & Sculpted Landmarks
- **Always-Loaded City Massing:** `137,178` extruded 3D Singapore buildings packed into a binary buffer ([`sg-buildings.bin`](public/data/sg-buildings.bin)) with zero pop-in or tile flicker when panning or zooming, surrounded by an outer island isolation mask.
- **3D Expressways, Viaducts & Traffic Pulse:** Multi-level box-girder highway bridges, sun-offset shadows, plinths, and piers ([`sg-highways-3d.json`](public/data/sg-highways-3d.json)) paired with animated cerulean/crimson traffic streaks.
- **Bespoke 3D Landmarks (Always On):**
  - **Marina Bay Sands** & **ArtScience Museum** · **Singapore Flyer** (rotating wheel spokes) · **Gardens by the Bay** (Cloud Forest & Flower Dome + Supertrees) · **Marina Barrage** (monolithic dam + crest-gate spillways)
  - **National Stadium** (dome + animated beacon beams) · **Changi Airport / Jewel** (scheduled live taxiing, takeoff & landing flights) · **Merlion Park** · **Universal Studios Singapore** · **Mandai Zoo** · **The Interlace** · **Helix Bridge** · **Sentosa Cable Car**
- **Bio-Hex Greenery:** Linked polyhex greenbelt canopy across nature reserves and parks ([`sg-nature.json`](public/data/sg-nature.json)) with zero building or water clipping.

### 2. Live MSS Weather Radar, 3D Volumetric Clouds & Cyber-Rain
![Volumetric 3D Weather Clouds & Radar Timeline](docs/screenshots/weather-clouds-overview.png)
- **Official Live Radar + Borderless Apron:** Pulls rolling 2-hour 5-minute 50 km rainfall radar frames from **Meteorological Service Singapore (`weather.gov.sg`)** blended across a 5 km apron into 240 km regional frames (with automatic **RainViewer** fallback on static hosts), fused with `data.gov.sg` air temperature, wind speed/direction, and station rainfall.
- **Rain-Only Volumetric Raymarching:** Custom WebGL2 `MapLibre` layer ([`volumetricCloudsLayer.ts`](src/map/volumetricCloudsLayer.ts)) rendering fluffy 3D clouds **only where actual rain is detected**, colored on the official MSS light-to-heavy scale with subtle slow lightning in severe cores and automatic close-zoom clearance (`z >= 14.5`) so streets remain crystal-clear underneath.
- **Intensity-Scaled Cyber-Rain & Scrubber:** Rainfall streaks drop directly beneath active rain cells inside the embedded **`WEATHER RADAR`** panel in the `MENU` drawer with Play/Pause, `1X / 2X` playback, and `LIVE` snap.

### 3. Zoom-Clustered Expressway `NETCAM` CCTV & Enlarged Monitor
![Zoom-Clustered NETCAM Split & Live Feed](docs/screenshots/netcam-live-feed.png)
- **Spring-Animated Cluster Hubs:** Elevated holographic camera pins smoothly merge nearby expressway cameras into chamfered `xN` cluster hubs when zoomed out and spring apart with transient docking holo-beams when zoomed in or clicked ([`netcamClusters.ts`](src/map/netcamClusters.ts)).
- **Live Snapshot Monitor:** Selecting any camera opens an enlarged bottom-right viewfinder card displaying live expressway snapshots, SGT timestamp, and sector coordinates.

### 4. Dedicated MRT Holo-Rail Map (`[R]`) & Camera Modes (`[M]`)
![MRT Holo-Rail Dedicated Transit Overlay](docs/screenshots/mrt-holorail.png)
- **MRT Holo-Rail (`[R]` or top-right Train icon):** Dims the 3D city backdrop to `16%` and overlays Singapore's color-coded MRT & LRT lines (**NSL, EWL, NEL, CCL, DTL, TEL, LRT**), interchange hubs, live animated train pulses, and an interactive bottom filter bar.
- **Fixed Views (`[M]`):** Smoothly morphs camera pitch and 3D building extrusion height (`1 -> 0`) between **3D Angled (`54°`)** and **Top-Down 2D (`0°`)**.
- **Singapore Address / Postal / MRT Search:** Free multi-provider geocoder constrained to Singapore (`Photon` + `Nominatim` + local MRT/sector matching) in `TopBar`.

---

## Controls & Shortcuts

| Control / Key | Action |
|---|---|
| `MENU` (top-left) | Toggle `FILTER: CUSTOM` layer switches, `DATATERMS // JUMP` quick-travel presets, and `WEATHER RADAR` playback |
| `R` / City & MRT icons | Switch between **City 3D Grid** and **MRT Holo-Rail** modes |
| `M` / Camera button | Morph between **3D Angled** (`54°`) and **Top-Down 2D** (`0°`) |
| Click Cluster Hub (`xN`) | Smoothly fly in and split the cluster into individual `NETCAM` cameras |
| Click Camera / Station / Building | Inspect live feed, interchange lines, or building height in the bottom-right panel |
| `(i)` icon (bottom-right) | Open **DATA SOURCES // CREDITS** overlay |
| `HD` / `ECO` pill (top-right) | Switch between full `137K`-building HD mode and lightweight `ECO` LOD (auto-enabled on software WebGL / low-FPS devices) |

---

## Architecture & Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons
- **3D Rendering:** MapLibre GL JS (`^5.5.0`) + deck.gl (`^9.4.2`) + custom WebGL2 raymarched clouds layer + always-on scanlines
- **Asset Build & QA Pipeline (`scripts/`):**
  - [`build-sg-assets.mjs`](scripts/build-sg-assets.mjs) & [`build-sg-infra.mjs`](scripts/build-sg-infra.mjs) — pre-process Singapore buildings (`sg-buildings.bin`), elevated bridges/pylons, and Bio-Hex parks
  - [`audit-skyline-3d.mjs`](scripts/audit-skyline-3d.mjs) — `27`-check 3D geometry & landmark integrity audit (`0` defects required)
  - [`check-secrets.mjs`](scripts/check-secrets.mjs) — automated workspace, `dist/` bundle, and Git index secret/PII scanner

---

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. In local dev, [`vite.config.ts`](vite.config.ts) proxies `/mss-radar/*` cleanly to `https://www.weather.gov.sg/files/rainarea/*` so live MSS radar imagery loads without extra setup.

### Quality & Security Verification
```bash
npx tsc --noEmit
npm run build
npm run audit:3d
npm run check:secrets
```

---

## GitHub Pages Deployment (Free)

This repository includes [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):
1. Push to `main`.
2. In your GitHub repo, open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. The workflow runs `npm run audit:3d`, `npm run check:secrets` (both before and after building `dist/`), and publishes automatically.

## Private Wallpaper Engine Build (Optional)

Build a full-featured, interactive, `file://`-safe Web Wallpaper bundle optimized for desktop efficiency (`MENU` collapsed by default for a clean desktop view, full pan/zoom/click/NETCAM/MRT/weather support, Wallpaper Engine FPS-cap pacing, `powerPreference: 'default'`, and capped `1.25×` DPR):

```bash
npm run build:wallpaper
```

Copy `dist-wallpaper/` into `Wallpaper Engine\projects\myprojects\skyline-sg-2077\` (or open `dist-wallpaper/index.html` in Wallpaper Engine's **Wallpaper Editor**). Set your preferred **FPS Limit** (`24–30 FPS` recommended) in Wallpaper Engine for ultra-low GPU & battery use.

---

## Zero-Key-Leak Security & Optional LTA Proxy

- **Zero Secrets in Git or Client JS:** No `.env`, API tokens, or credentials are stored in this repository. All core features (3D Singapore city, weather radar, Cyber-Rain, MRT Holo-Rail, search, and `data.gov.sg` traffic cameras) run **100% key-free**.
- **Optional LTA DataMall Proxy ([`worker/`](worker/README.md)):** If you also want live LTA `TrafficIncidents` / `TrafficSpeedBands` / `TrainServiceAlerts` plus key-free `/mss-radar/*` CORS proxying in production:
  - Keep your LTA DataMall `AccountKey` exclusively inside Cloudflare's encrypted secret store via `npx wrangler secret put LTA_ACCOUNT_KEY` — **never** in `.env`, `wrangler.toml`, or any `VITE_*` key/secret variable.
  - Set `ALLOWED_ORIGINS` in [`worker/wrangler.toml`](worker/wrangler.toml) to your exact origin (disallowed browser origins receive HTTP `403`).
  - Point `VITE_LTA_PROXY_URL` (in local `.env.local` or GitHub Actions repository Variables) at your deployed Worker URL.

---

## Credits & Data Attributions

- **Visual Inspiration:** UI palette, angled isometric tactical city framing, and HUD ergonomics inspired by **Cyberpunk 2077** (*CD PROJEKT RED*).
- **Base Map, Vector Roads & 3D Building Footprints:** [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors & [OpenFreeMap](https://openfreemap.org/).
- **Singapore Rail & Boundary Datasets:** MRT/LRT geometry & station metadata adapted from [cheeaun/sgraildata](https://github.com/cheeaun/sgraildata); Singapore coastline & planning areas adapted from [yinshanyang/singapore](https://github.com/yinshanyang/singapore).
- **Live Weather Radar & Ambient Telemetry:** Meteorological Service Singapore ([`weather.gov.sg`](https://www.weather.gov.sg/weather-rain-area-50km/)), [RainViewer Public API](https://www.rainviewer.com/api.html), and Singapore Open Data ([`data.gov.sg`](https://data.gov.sg/)).
- **Traffic Cameras, Transit Alerts & Geocoding:** LTA DataMall ([`datamall.lta.gov.sg`](https://datamall.lta.gov.sg/)), [`data.gov.sg`](https://data.gov.sg/), [OneMap SG](https://www.onemap.gov.sg/), [Photon by Komoot](https://photon.komoot.io/), and [Nominatim](https://nominatim.org/).
- **Open-Source Libraries & Typography:** [MapLibre GL JS](https://maplibre.org/), [deck.gl](https://deck.gl/), [Tailwind CSS](https://tailwindcss.com/), [Lucide Icons](https://lucide.dev/), and Google Fonts (*Orbitron*, *Rajdhani*, *Share Tech Mono*).
