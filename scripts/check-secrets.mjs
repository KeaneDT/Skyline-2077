import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const SKIP_DIRS = new Set(['node_modules', '.git', '.wrangler', 'dist', 'dist-wallpaper']);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.toml',
  '.yml',
  '.yaml',
  '.md',
  '.css',
  '.html',
  '.txt',
  '.example',
]);

const FORBIDDEN_FILE_PATTERNS = [
  /^\.env(\..+)?$/i,
  /^\.dev\.vars$/i,
  /\.(pem|key|p12|pfx|jks|secret)$/i,
  /credentials.*\.json$/i,
];

const FORBIDDEN_GIT_PATTERNS = [
  ...FORBIDDEN_FILE_PATTERNS,
  /\.tsbuildinfo$/i,
  /^personal-dataterms\.local\.json$/i,
];

const PRIVATE_GIT_ONLY_PATTERNS = [
  {
    name: 'Personal postal code / local dataterm leaked',
    regex: /\b652289\b/g,
  },
];

const SECRET_RULES = [
  {
    name: 'GitHub PAT / OAuth token',
    regex: new RegExp(`(?:${'gh' + 'p_'}|${'gh' + 'o_'}|${'github_' + 'pat_'})[A-Za-z0-9_]{12,}`, 'g'),
  },
  {
    name: 'OpenAI / API sk- token',
    regex: new RegExp(`${'sk' + '-'}(?:proj-|live-|test-)?[A-Za-z0-9]{16,}`, 'g'),
  },
  {
    name: 'Google API key',
    regex: new RegExp(`${'AI' + 'za'}[0-9A-Za-z\\-_]{20,}`, 'g'),
  },
  {
    name: 'Private key block',
    regex: new RegExp(`-----BEGIN (?:RSA |EC |OPENSSH )?${'PRIVATE' + ' KEY'}-----`, 'g'),
  },
  {
    name: 'Hardcoded AccountKey / Bearer secret',
    regex: /(?:AccountKey\s*[:=]\s*['"][A-Za-z0-9+/=]{10,}['"]|Bearer\s+[A-Za-z0-9\-._~+/]{20,})/gi,
  },
  {
    name: 'Client-exposed Vite secret env var',
    regex: /VITE_[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASS)[A-Z0-9_]*/g,
  },
  {
    name: 'Local user filesystem path',
    regex: /(?:C:\\Users\\|\/Users\/)[A-Za-z0-9._-]+/g,
  },
  {
    name: 'Personal email address',
    regex: /[A-Za-z0-9._%+-]+@(?:gmail\.com|outlook\.com|yahoo\.com|hotmail\.com|icloud\.com|smu\.edu\.sg)/gi,
  },
];

const findings = [];

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      walk(full);
      continue;
    }

    const stat = fs.statSync(full);
    if (stat.size > MAX_FILE_BYTES) {
      findings.push(`FILE SIZE > 50MB: ${rel} (${(stat.size / (1024 * 1024)).toFixed(1)} MB)`);
    }

    const isAllowedEnvExample = entry.name === '.env.example';
    if (!isAllowedEnvExample && FORBIDDEN_FILE_PATTERNS.some((re) => re.test(entry.name))) {
      findings.push(`FORBIDDEN FILE IN WORKSPACE: ${rel}`);
    }

    const ext = path.extname(entry.name).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext) && !entry.name.startsWith('.env') && entry.name !== '.gitignore') {
      continue;
    }
    if (rel === 'package-lock.json' || rel === 'scripts/check-secrets.mjs') continue;

    const text = fs.readFileSync(full, 'utf8');
    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const rule of SECRET_RULES) {
        rule.regex.lastIndex = 0;
        if (rule.regex.test(line)) {
          findings.push(`${rule.name}: ${rel}:${idx + 1}`);
        }
      }
    });
  }
}

walk(ROOT);

// Scan built dist/assets JS chunks if present so Vite never inlines secrets
const distAssetsDir = path.join(ROOT, 'dist', 'assets');
let scannedDistFiles = 0;
if (fs.existsSync(distAssetsDir)) {
  for (const file of fs.readdirSync(distAssetsDir)) {
    if (!file.endsWith('.js')) continue;
    scannedDistFiles += 1;
    const full = path.join(distAssetsDir, file);
    const content = fs.readFileSync(full, 'utf8');
    for (const rule of [...SECRET_RULES, ...PRIVATE_GIT_ONLY_PATTERNS]) {
      rule.regex.lastIndex = 0;
      const match = rule.regex.exec(content);
      if (match) {
        findings.push(`BUILT BUNDLE (${rule.name}): dist/assets/${file} matched "${match[0].slice(0, 24)}"`);
      }
    }
  }
}

// Verify git index/tracked files contain no ignored secret artifacts if git repo exists
let trackedCount = 0;
if (fs.existsSync(path.join(ROOT, '.git'))) {
  const out = execFileSync('git', ['ls-files'], { encoding: 'utf8' });
  const tracked = out.split(/\r?\n/).filter(Boolean);
  trackedCount = tracked.length;
  for (const rel of tracked) {
    const base = path.posix.basename(rel);
    if (base !== '.env.example' && FORBIDDEN_GIT_PATTERNS.some((re) => re.test(base))) {
      findings.push(`TRACKED FORBIDDEN FILE IN GIT: ${rel}`);
    }
    if (rel.startsWith('dist/') || rel.startsWith('node_modules/')) {
      findings.push(`TRACKED BUILD/DEPENDENCY DIR IN GIT: ${rel}`);
    }
    const ext = path.posix.extname(rel).toLowerCase();
    if (
      rel !== 'scripts/check-secrets.mjs' &&
      TEXT_EXTENSIONS.has(ext) &&
      fs.existsSync(path.join(ROOT, rel))
    ) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      for (const rule of PRIVATE_GIT_ONLY_PATTERNS) {
        rule.regex.lastIndex = 0;
        if (rule.regex.test(content)) {
          findings.push(`GIT-TRACKED (${rule.name}): ${rel}`);
        }
      }
    }
  }
}

if (findings.length > 0) {
  console.error('SECRET / HYGIENE AUDIT FAILED:');
  for (const f of findings) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(
  `SECRET & HYGIENE AUDIT PASSED: 0 leaks/sensitive files found (scanned workspace, ${scannedDistFiles} dist JS chunks, ${trackedCount} git-tracked files).`,
);
