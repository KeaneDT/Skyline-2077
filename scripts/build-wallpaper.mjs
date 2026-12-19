import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'dist-wallpaper');
const PREVIEW_SRC = path.join(ROOT, 'docs', 'screenshots', 'hero-cbd-3d.png');
const PREVIEW_DEST = path.join(OUT_DIR, 'preview.png');

if (!fs.existsSync(OUT_DIR)) {
  console.error('dist-wallpaper/ does not exist. Run Vite wallpaper build first.');
  process.exit(1);
}

// 1. Copy clean preview thumbnail for Wallpaper Engine library
if (fs.existsSync(PREVIEW_SRC)) {
  fs.copyFileSync(PREVIEW_SRC, PREVIEW_DEST);
}

// Load optional gitignored personal dataterms strictly for private local Wallpaper Engine project.json
let personalVistaOptions = [];
const personalPath = path.join(ROOT, 'personal-dataterms.local.json');
if (fs.existsSync(personalPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(personalPath, 'utf8'));
    if (Array.isArray(parsed)) {
      personalVistaOptions = parsed
        .filter((d) => d && typeof d.id === 'string' && typeof d.label === 'string')
        .map((d) => ({ label: d.label, value: d.id }));
    }
  } catch {
    personalVistaOptions = [];
  }
}

// 2. Write lean Wallpaper Engine project.json (private local web wallpaper)
const project = {
  file: 'index.html',
  general: {
    supportsaudioprocessing: false,
    properties: {
      schemecolor: {
        order: 0,
        text: 'ui_browse_properties_scheme_color',
        type: 'color',
        value: '0.37 0.64 0.76',
      },
      vista: {
        index: 0,
        order: 1,
        text: 'Vista Preset',
        type: 'combo',
        value: 'marina-bay',
        options: [
          ...personalVistaOptions,
          { label: 'Marina Bay // CBD', value: 'marina-bay' },
          { label: 'Gardens & Flyer', value: 'gardens-flyer' },
          { label: 'Marina Barrage', value: 'marina-barrage' },
          { label: 'Sports Hub // Stadium', value: 'sports-hub' },
          { label: 'Changi // Jewel', value: 'changi' },
          { label: 'Universal Studios', value: 'uss' },
          { label: 'Island Overview', value: 'overview' },
        ],
      },
      map_mode: {
        index: 0,
        order: 2,
        text: 'Map Mode',
        type: 'combo',
        value: 'city',
        options: [
          { label: 'City 3D Grid', value: 'city' },
          { label: 'MRT Holo-Rail', value: 'mrt' },
        ],
      },
      camera_angle: {
        index: 0,
        order: 3,
        text: 'Camera Angle',
        type: 'combo',
        value: 'isometric',
        options: [
          { label: '3D Angled', value: 'isometric' },
          { label: 'Top-Down 2D', value: 'topdown' },
        ],
      },
      weather_clouds: {
        order: 4,
        text: 'Live Weather Clouds',
        type: 'bool',
        value: true,
      },
      traffic_pulse: {
        order: 5,
        text: 'Traffic Flow Pulse',
        type: 'bool',
        value: true,
      },
      quality: {
        index: 0,
        order: 6,
        text: 'Performance Profile',
        type: 'combo',
        value: 'auto',
        options: [
          { label: 'Auto (Recommended)', value: 'auto' },
          { label: 'HD (Full 137K Buildings)', value: 'high' },
          { label: 'ECO (Lightweight LOD)', value: 'eco' },
        ],
      },
    },
  },
  preview: 'preview.png',
  title: 'SKYLINE // SG-2077',
  description:
    'Interactive 3D Singapore tactical map live wallpaper (private local build). Full pan/zoom/click, NETCAMs, MRT Holo-Rail, weather radar, FPS-paced for low GPU usage.',
  type: 'web',
  visibility: 'private',
};

fs.writeFileSync(
  path.join(OUT_DIR, 'project.json'),
  `${JSON.stringify(project, null, 2)}\n`,
  'utf8',
);

// 3. Calculate total package size for quick verification
let totalBytes = 0;
let fileCount = 0;
function tally(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      tally(full);
    } else {
      totalBytes += fs.statSync(full).size;
      fileCount += 1;
    }
  }
}
tally(OUT_DIR);

// Verify index.html has no module/crossorigin attributes that break file:// in CEF
const html = fs.readFileSync(path.join(OUT_DIR, 'index.html'), 'utf8');
if (/type="module"/i.test(html) || /\bcrossorigin\b/i.test(html)) {
  console.error('ERROR: dist-wallpaper/index.html still contains type="module" or crossorigin.');
  process.exit(1);
}

console.log(
  `WALLPAPER PACKAGE READY: dist-wallpaper/ (${fileCount} files, ${(totalBytes / (1024 * 1024)).toFixed(2)} MB, CEF file:// safe).`,
);
console.log(
  'Import in Wallpaper Engine: copy dist-wallpaper/ into "Wallpaper Engine\\projects\\myprojects\\skyline-sg-2077\\" or open dist-wallpaper/index.html in Wallpaper Editor.',
);
