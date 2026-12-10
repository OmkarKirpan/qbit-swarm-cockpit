#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs/promises';
import { accessSync, constants, createReadStream, statSync } from 'node:fs';
import crypto from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const gzipAsync = promisify(zlib.gzip);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT || 4777);
// Demo mode: `qbit-swarm-cockpit --demo` or DEMO=1 runs against a built-in fake qBittorrent
// (demo-qbit.mjs) so people can try the cockpit without connecting their real client.
const DEMO = process.argv.includes('--demo') || /^(1|true|yes|on)$/i.test(process.env.DEMO || '');
const demoQbit = DEMO ? await (await import('./demo-qbit.mjs')).startDemoQbit() : null;
const QBIT_BASE = (demoQbit?.url || process.env.QBIT_URL || 'http://127.0.0.1:18080').replace(/\/+$/, '');
const QBIT_USER = process.env.QBIT_USER || 'admin';
const QBIT_PASS = process.env.QBIT_PASS || '';
const WIN_DEFAULT_NET_MERGE = 'C:\\Program Files\\net-merge\\net-merge.exe';
// Never drive a real net-merge install from demo mode.
const NET_MERGE_BIN = DEMO ? null : findNetMerge();
const COCKPIT_TOKEN = process.env.COCKPIT_TOKEN || '';
const TOKEN_DIGEST = COCKPIT_TOKEN ? tokenDigest(COCKPIT_TOKEN) : null;
const TRUSTED_HOSTS = (process.env.TRUSTED_HOSTS || '').split(',').map(host => host.trim().toLowerCase()).filter(Boolean);
const ALLOWED_NETWORKS = parseAllowedNetworks(process.env.ALLOWED_NETWORKS);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
// Installed from npm (npx or -g) the script lives in a package cache, so keep state in the home folder.
const INSTALLED_AS_PACKAGE = __dirname.split(path.sep).includes('node_modules');
// Demo state goes to a temp folder so it never mixes with a real setup.
const DATA_DIR = path.resolve(
  process.env.DATA_DIR ||
    (DEMO ? path.join(os.tmpdir(), 'qbit-swarm-cockpit-demo')
      : INSTALLED_AS_PACKAGE ? path.join(os.homedir(), '.qbit-swarm-cockpit') : __dirname)
);
const STATE_FILE = path.join(DATA_DIR, 'cockpit-state.json');
const PATH_MAP = (process.env.PATH_MAP || '').split(';').flatMap(entry => {
  const separator = entry.indexOf('=');
  const from = separator > 0 ? entry.slice(0, separator).trim() : '';
  const to = separator > 0 ? entry.slice(separator + 1).trim() : '';
  return from && to ? [[from, to]] : [];
});
const NON_WINDOWS_SIGNATURE = 'unavailable (non-Windows)';

const ISO_ALPHA2_CODES = new Set(`
  AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI
  BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN
  CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FK FM
  FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN
  HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP
  KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML
  MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR
  NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA
  SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG
  TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN
  VU WF WS YE YT ZA ZM ZW
`.trim().split(/\s+/));
const HOME_LOCATION = parseHomeLocation(process.env.HOME_LOCATION);

function parseHomeLocation(value) {
  if (!value?.trim()) return null;
  const parts = value.split(',').map(part => part.trim());
  const country = parts.length === 1 ? parts[0] : parts[2];
  const code = /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : null;
  if (parts.length === 1 && ISO_ALPHA2_CODES.has(code)) {
    return { code, lat: null, lon: null };
  }

  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  const [lat, lon] = parts.map(Number);
  if ((parts.length === 2 || (parts.length === 3 && ISO_ALPHA2_CODES.has(code))) &&
      decimal.test(parts[0]) && decimal.test(parts[1]) &&
      Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    return { code, lat, lon };
  }
  throw new Error(`Invalid HOME_LOCATION: ${value}. Expected an ISO 3166-1 alpha-2 country code or lat,lon[,CC] with latitude within ±90 and longitude within ±180.`);
}

function findNetMerge() {
  const win = process.platform === 'win32';
  const override = process.env.NET_MERGE_BIN;
  const name = override || 'net-merge';
  const isPath = name.includes('/') || (win && (name.includes('\\') || path.isAbsolute(name)));
  const names = win && !path.extname(name) ? [`${name}.exe`, name] : [name];
  const candidates = isPath
    ? names.map(file => path.resolve(file))
    : (process.env.PATH || '').split(path.delimiter).filter(Boolean)
      .flatMap(dir => names.map(file => path.resolve(dir.replace(/^"(.*)"$/, '$1'), file)));
  if (!override && win) candidates.unshift(WIN_DEFAULT_NET_MERGE);
  if (override && win && !isPath) candidates.unshift(...names.map(file => path.resolve(file)));
  for (const candidate of candidates) {
    try {
      if (!statSync(candidate).isFile()) continue;
      accessSync(candidate, win ? constants.F_OK : constants.X_OK);
      return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function runNetMerge(args) {
  if (!NET_MERGE_BIN) return Promise.reject(new Error('net-merge is unavailable'));
  return execFileAsync(NET_MERGE_BIN, args, { timeout: 2500, windowsHide: true });
}

function isWindowsPath(value) {
  return /^[a-z]:|^\\\\/i.test(value);
}

function mapTorrentPath(diskPath) {
  for (const [from, to] of PATH_MAP) {
    const windows = isWindowsPath(from);
    const normalize = windows ? value => value.replace(/\\/g, '/').toLowerCase() : value => value;
    const prefix = normalize(from).replace(/\/+$/, '');
    const input = normalize(diskPath);
    if (input === prefix || input.startsWith(`${prefix}/`)) {
      const suffix = diskPath.slice(prefix.length);
      return path.join(to, windows ? suffix.replace(/\\/g, '/') : suffix);
    }
  }
  return diskPath;
}

function torrentFilePath(torrent, file) {
  const savePath = torrent.save_path || '';
  if (!PATH_MAP.length || !savePath) return path.join(savePath, ...file.name.split('/'));
  const sourcePaths = isWindowsPath(savePath) ? path.win32 : path.posix;
  return path.normalize(mapTorrentPath(sourcePaths.join(savePath, file.name)));
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const FALLBACK_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://tracker.bittor.pw:1337/announce',
  'udp://public.popcorn-tracker.org:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://open.demonii.com:1337/announce',
  'http://tracker.opentrackr.org:1337/announce',
  'udp://explodie.org:6969/announce'
];

const PUBLIC_TRACKER_FEEDS = {
  curated_bundle: {
    id: 'curated_bundle',
    label: 'Curated Multi-Feed (XIU2 + newTrackon + ngosang + TTL)',
    shortLabel: 'Curated Best',
    cadence: 'Live + Daily',
    notes: 'Merges & deduplicates XIU2 best, newTrackon ≥95% stable, ngosang best, and torrenttrackerslist Tier-1.',
    homepage: 'https://github.com/XIU2/TrackersListCollection',
    feeds: ['xiu2_best', 'newtrackon_stable', 'ngosang_best', 'ttl_best']
  },
  newtrackon_stable: {
    id: 'newtrackon_stable',
    label: 'newTrackon Stable (≥95% uptime · 10d+ history)',
    shortLabel: 'newTrackon',
    cadence: 'Continuous',
    notes: 'Continuously monitored live trackers with over 95% uptime and at least 10 days of history.',
    homepage: 'https://newtrackon.com/list',
    urls: ['https://newtrackon.com/api/stable']
  },
  xiu2_best: {
    id: 'xiu2_best',
    label: 'XIU2 TrackersListCollection · Best',
    shortLabel: 'XIU2 Best',
    cadence: 'Daily',
    notes: 'Daily GitHub Actions merge of ngosang and newTrackon top-performing trackers.',
    homepage: 'https://github.com/XIU2/TrackersListCollection',
    urls: ['https://raw.githubusercontent.com/XIU2/TrackersListCollection/master/best.txt']
  },
  xiu2_all: {
    id: 'xiu2_all',
    label: 'XIU2 TrackersListCollection · All',
    shortLabel: 'XIU2 All',
    cadence: 'Daily',
    notes: 'Full daily merged collection combining ngosang and newTrackon.',
    homepage: 'https://github.com/XIU2/TrackersListCollection',
    urls: ['https://raw.githubusercontent.com/XIU2/TrackersListCollection/master/all.txt']
  },
  xiu2_nohttp: {
    id: 'xiu2_nohttp',
    label: 'XIU2 TrackersListCollection · HTTP-Free (UDP/TLS)',
    shortLabel: 'XIU2 No-HTTP',
    cadence: 'Daily',
    notes: 'Excludes plain HTTP trackers; keeps UDP and HTTPS/WSS announces only.',
    homepage: 'https://github.com/XIU2/TrackersListCollection',
    urls: ['https://raw.githubusercontent.com/XIU2/TrackersListCollection/master/nohttp.txt']
  },
  ngosang_best: {
    id: 'ngosang_best',
    label: 'ngosang/trackerslist · Best (Top 20)',
    shortLabel: 'ngosang Best',
    cadence: 'Daily',
    notes: 'Top 20 daily verified public BitTorrent trackers.',
    homepage: 'https://github.com/ngosang/trackerslist',
    urls: [
      'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_best.txt',
      'https://cf.trackerslist.com/best.txt'
    ]
  },
  ngosang_all: {
    id: 'ngosang_all',
    label: 'ngosang/trackerslist · All (~93)',
    shortLabel: 'ngosang All',
    cadence: 'Daily',
    notes: 'Full ~93 daily verified public trackers from ngosang/trackerslist.',
    homepage: 'https://github.com/ngosang/trackerslist',
    urls: [
      'https://raw.githubusercontent.com/ngosang/trackerslist/master/trackers_all.txt',
      'https://cf.trackerslist.com/all.txt'
    ]
  },
  ttl_best: {
    id: 'ttl_best',
    label: 'torrenttrackerslist.com · Tier-1 Best (~81)',
    shortLabel: 'TTL Tier-1',
    cadence: 'Every 24h',
    notes: 'Re-tested every 24 hours; Tier-1 fastest & most reliable online trackers.',
    homepage: 'https://www.torrenttrackerslist.com/torrent-tracker-list',
    urls: ['https://www.torrenttrackerslist.com/torrent-tracker-list/best.txt']
  },
  ttl_all: {
    id: 'ttl_all',
    label: 'torrenttrackerslist.com · All Online (~208)',
    shortLabel: 'TTL All',
    cadence: 'Every 24h',
    notes: 'Full ~208 online public trackers re-tested every 24 hours.',
    homepage: 'https://www.torrenttrackerslist.com/torrent-tracker-list',
    urls: ['https://www.torrenttrackerslist.com/torrent-tracker-list/all.txt']
  },
  mrgusux_udp: {
    id: 'mrgusux_udp',
    label: 'mrgusux/automatic-trackers · UDP (95+ sources)',
    shortLabel: 'mrgusux UDP',
    cadence: 'Every 6h',
    notes: 'Updated every 6 hours from 95+ sources; sanitized, blacklist-filtered UDP trackers.',
    homepage: 'https://github.com/mrgusux/automatic-trackers',
    urls: ['https://raw.githubusercontent.com/mrgusux/automatic-trackers/main/udp.txt'],
    maxTrackers: 250
  },
  mrgusux_all: {
    id: 'mrgusux_all',
    label: 'mrgusux/automatic-trackers · Full Sanitized (top 300)',
    shortLabel: 'mrgusux Full',
    cadence: 'Every 6h',
    notes: 'Updated every 6 hours from 95+ sources, sanitized & blacklist-filtered (capped at 300 to avoid socket churn).',
    homepage: 'https://github.com/mrgusux/automatic-trackers',
    urls: ['https://raw.githubusercontent.com/mrgusux/automatic-trackers/main/trackers.txt'],
    maxTrackers: 300
  },
  all_active: {
    id: 'all_active',
    label: 'All 5 Active Providers · Deep Merged Sweep',
    shortLabel: 'All 5 Feeds',
    cadence: 'Continuous – 24h',
    notes: 'Pulls & deduplicates across newTrackon, XIU2, ngosang, torrenttrackerslist, and mrgusux UDP.',
    homepage: 'https://newtrackon.com/list',
    feeds: ['newtrackon_stable', 'xiu2_all', 'ngosang_all', 'ttl_all', 'mrgusux_udp'],
    maxTrackers: 350
  }
};

const PUBLIC_TRACKER_CATALOG = Object.values(PUBLIC_TRACKER_FEEDS).map((f) => ({
  id: f.id,
  label: f.label,
  shortLabel: f.shortLabel,
  cadence: f.cadence,
  notes: f.notes,
  homepage: f.homepage
}));

// Geographic Compass Quadrants (radians)
// NE (-82 deg to +8 deg): Asia
// NW (-172 deg to -92 deg): Europe
// SW (+98 deg to +172 deg): Americas
// SE (+12 deg to +88 deg): MEA / Oceania / Other
const ASIA_CODES = new Set(['IN', 'SG', 'JP', 'KR', 'HK', 'TW', 'CN', 'MY', 'TH', 'VN', 'ID', 'PH', 'BD', 'PK', 'LK', 'NP', 'KH', 'KZ', 'UZ', 'MM', 'MN']);
const EUROPE_CODES = new Set(['NL', 'DE', 'FR', 'GB', 'SE', 'FI', 'NO', 'DK', 'CH', 'AT', 'BE', 'ES', 'IT', 'PL', 'CZ', 'RO', 'BG', 'UA', 'RU', 'LT', 'LV', 'EE', 'IE', 'PT', 'HU', 'GR', 'RS', 'HR', 'SK', 'SI', 'LU', 'IS', 'MD']);
const AMERICAS_CODES = new Set(['US', 'CA', 'MX', 'BR', 'AR', 'CL', 'CO', 'PE', 'UY', 'EC', 'VE', 'CR', 'PA']);

// Persistent & Runtime State
let selectedHash = '';
let autopilotEnabled = true;
let hotspotCapGiB = 0; // 0 = unlimited
let hotspotCapTriggered = false;
let ethSessionBytes = 0;
let hotspotSessionBytes = 0;
let lastMeterTickMs = Date.now();
let automationRules = [];
let cryptoAuditCache = {}; // cacheKey -> { sha256, sigStatus, signer }
let md5AuditCache = {}; // cacheKey -> { expectedMd5, actualMd5, match, verifiedAt }
let selectedTrackerSource = 'curated_bundle';
let lastTrackerSync = null;

let stallCounter = 0;
let lowSpeedStreak = 0;
let lastRecycleMs = 0;
const peerIdleTicks = new Map(); // peerKey -> consecutive idle seconds
const auditedHashes = new Set();
const auditingFilesInFlight = new Set();

// Background sequential MD5 verifier state
const md5Queue = [];
const md5QueuedKeys = new Set();
let md5InFlight = null; // { cacheKey, fileName, pct }
let md5WorkerActive = false;

let cachedPieces = { hash: '', ts: 0, raw: '', counts: { missing: 0, active: 0, done: 0 }, total: 0 };
let piecesSeq = 1;
let lastPiecesRaw = '';
let lastPiecesHash = '';
let cachedInterfaces = { ts: 0, list: [] };
let cachedDetectedAdapters = { ts: 0, list: [] };
let cachedTrackers = { hash: '', ts: 0, list: [] };
let cachedMainState = { ts: 0, data: {} };
let cachedDriveStats = { path: '', ts: 0, freeBytes: 0, totalBytes: 0, driveRoot: '' };
let cachedCompanionEndpoints = { ts: 0, list: [] };
let qbitSidCookie = '';
let qbitLoginInFlight = null;

const historyRing = [];
let history15m = [];
let historySession = [];
let bucket15m = [];
let bucketSession = [];
let sessionBucketTicks = 30;
let pendingChartEvent = null;
const copilotLog = [];

function resolveLocalTzTag(d = new Date()) {
  const locale = d.getTimezoneOffset() === -330 ? 'en-IN' : undefined;
  return new Intl.DateTimeFormat(locale, { timeZoneName: 'short' }).formatToParts(d)
    .find(p => p.type === 'timeZoneName')?.value || '';
}

function nowLocalTime() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} ${resolveLocalTzTag(d)}`.trimEnd();
}

function pushLog(kind, title, detail) {
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    time: nowLocalTime(),
    kind,
    title,
    detail
  };
  copilotLog.unshift(entry);
  if (copilotLog.length > 70) copilotLog.length = 70;
  if (kind !== 'system') {
    pendingChartEvent = { kind, title, time: entry.time };
  }
  return entry;
}

async function loadPersistentState() {
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed.hotspotCapGiB === 'number') hotspotCapGiB = parsed.hotspotCapGiB;
    if (typeof parsed.ethSessionBytes === 'number') ethSessionBytes = parsed.ethSessionBytes;
    if (typeof parsed.hotspotSessionBytes === 'number') hotspotSessionBytes = parsed.hotspotSessionBytes;
    if (typeof parsed.autopilotEnabled === 'boolean') autopilotEnabled = parsed.autopilotEnabled;
    if (Array.isArray(parsed.automationRules)) automationRules = parsed.automationRules;
    if (parsed.cryptoAuditCache && typeof parsed.cryptoAuditCache === 'object') {
      cryptoAuditCache = parsed.cryptoAuditCache;
    }
    if (parsed.md5AuditCache && typeof parsed.md5AuditCache === 'object') {
      md5AuditCache = parsed.md5AuditCache;
    }
    if (Array.isArray(parsed.history15m)) history15m = parsed.history15m.slice(-90);
    if (Array.isArray(parsed.historySession)) historySession = parsed.historySession.slice(-90);
    if (typeof parsed.sessionBucketTicks === 'number' && parsed.sessionBucketTicks >= 15) {
      sessionBucketTicks = parsed.sessionBucketTicks;
    }
    if (typeof parsed.selectedTrackerSource === 'string' && PUBLIC_TRACKER_FEEDS[parsed.selectedTrackerSource]) {
      selectedTrackerSource = parsed.selectedTrackerSource;
    }
    if (parsed.lastTrackerSync && typeof parsed.lastTrackerSync === 'object') {
      lastTrackerSync = parsed.lastTrackerSync;
    }
  } catch {
    // fresh start
  }
}

async function savePersistentState() {
  try {
    const payload = {
      hotspotCapGiB,
      ethSessionBytes,
      hotspotSessionBytes,
      autopilotEnabled,
      automationRules,
      cryptoAuditCache,
      md5AuditCache,
      history15m,
      historySession,
      sessionBucketTicks,
      selectedTrackerSource,
      lastTrackerSync
    };
    await fs.writeFile(STATE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // ignore transient write lock
  }
}

// PUBLIC_URL: comma-separated origins phones should use (e.g. "http://192.168.1.10:4777,https://cockpit.tail1234.ts.net").
// Inside Docker the auto-detected interface IP is the container's, which phones cannot reach.
const PUBLIC_ENDPOINTS = (process.env.PUBLIC_URL || '').split(',').map(entry => entry.trim()).filter(Boolean).map((entry, i) => {
  let parsed;
  try {
    parsed = new URL(entry);
  } catch {
    throw new Error(`Invalid PUBLIC_URL entry: ${entry}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error(`PUBLIC_URL must be http(s): ${entry}`);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  const p = host.split('.').map(Number);
  const isTailscale = host.endsWith('.ts.net') || (p.length === 4 && p[0] === 100 && p[1] >= 64 && p[1] <= 127);
  return {
    id: `public-${i}`,
    kind: isTailscale ? 'tailscale' : 'lan',
    label: `${isTailscale ? 'Tailscale' : 'Public URL'} (${parsed.host})`,
    ifName: 'PUBLIC_URL',
    ip: host,
    url: `${parsed.origin}/mobile`,
    desktopUrl: parsed.origin,
    hint: isTailscale
      ? 'Works anywhere when Tailscale is connected on your phone.'
      : 'Configured with PUBLIC_URL. Open from any device that can reach this address.'
  };
});

function getCompanionEndpoints() {
  if (PUBLIC_ENDPOINTS.length) return PUBLIC_ENDPOINTS;
  const now = Date.now();
  if (now - cachedCompanionEndpoints.ts < 10000 && cachedCompanionEndpoints.list.length > 0) {
    return cachedCompanionEndpoints.list;
  }

  const nets = os.networkInterfaces();
  const endpoints = [];

  for (const [ifName, list] of Object.entries(nets)) {
    if (/vethernet|wsl|docker|vmware|virtualbox|loopback|net-merge/i.test(ifName)) continue;
    for (const iface of (list || [])) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      const ip = iface.address;
      if (ip.startsWith('169.254.') || ip.startsWith('198.18.')) continue;

      const p = ip.split('.').map(Number);
      const isTailscale = p[0] === 100 && p[1] >= 64 && p[1] <= 127;
      const isHotspot = /wi-?fi/i.test(ifName) || (p[0] === 172 && p[1] === 20 && p[2] === 10) || (p[0] === 192 && p[1] === 168 && (p[2] === 43 || p[2] === 42));

      if (isTailscale) {
        endpoints.push({
          id: `tailscale-${ip}`,
          kind: 'tailscale',
          label: `Tailscale (${ip})`,
          ifName,
          ip,
          url: `http://${ip}:${PORT}/mobile`,
          desktopUrl: `http://${ip}:${PORT}`,
          hint: 'Works anywhere when Tailscale is connected on your phone.'
        });
      } else if (isHotspot) {
        endpoints.push({
          id: `hotspot-${ip}`,
          kind: 'hotspot',
          label: `Hotspot Phone (${ip})`,
          ifName,
          ip,
          url: `http://${ip}:${PORT}/mobile`,
          desktopUrl: `http://${ip}:${PORT}`,
          hint: 'Scan directly from the phone providing the Wi-Fi or USB hotspot to this PC.'
        });
      } else {
        endpoints.push({
          id: `lan-${ip}`,
          kind: 'lan',
          label: `Home LAN (${ip})`,
          ifName,
          ip,
          url: `http://${ip}:${PORT}/mobile`,
          desktopUrl: `http://${ip}:${PORT}`,
          hint: 'Scan from any phone or tablet connected to your home Wi-Fi router.'
        });
      }
    }
  }

  // Sort LAN & Hotspot before Tailscale so local zero-app links come first
  const rank = { lan: 0, hotspot: 1, tailscale: 2 };
  endpoints.sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3));
  cachedCompanionEndpoints = { ts: now, list: endpoints };
  return endpoints;
}

function parseAllowedNetworks(value) {
  if (value === undefined) return null;
  const networks = new BlockList();
  for (const cidr of value.split(',').map(entry => entry.trim()).filter(Boolean)) {
    const [address, prefix, extra] = cidr.split('/');
    const family = isIP(address);
    if (!family || !/^\d+$/.test(prefix || '') || extra !== undefined || Number(prefix) > (family === 4 ? 32 : 128)) {
      throw new Error(`Invalid ALLOWED_NETWORKS CIDR: ${cidr}`);
    }
    networks.addSubnet(address, Number(prefix), family === 4 ? 'ipv4' : 'ipv6');
  }
  return networks;
}

function isAllowedClientIp(remoteAddress = '') {
  const ip = remoteAddress.replace(/^::ffff:(?=\d+\.)/i, '').toLowerCase();
  const family = isIP(ip);
  if (!family) return false;
  if (ALLOWED_NETWORKS) return ALLOWED_NETWORKS.check(ip, family === 4 ? 'ipv4' : 'ipv6');
  if (ip === '127.0.0.1' || ip === '::1' || ip.startsWith('127.')) return true;
  if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
  const p = ip.split('.').map(Number);
  if (p.length === 4 && p.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
    if (p[0] === 10) return true; // RFC1918 10.0.0.0/8
    if (p[0] === 192 && p[1] === 168) return true; // RFC1918 192.168.0.0/16 (Home LAN + Android tether)
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true; // RFC1918 172.16.0.0/12 (iPhone Hotspot 172.20.10.x)
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true; // Tailscale CGNAT 100.64.0.0/10
  }
  return false;
}

function extractHostname(hostHeader = '') {
  const trimmed = String(hostHeader || '').trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']');
    return end > 1 ? trimmed.slice(1, end) : trimmed;
  }
  return trimmed.split(':')[0];
}

function isAllowedHostHeader(hostHeader = '') {
  const host = extractHostname(hostHeader);
  if (!host) return false;
  if (host === 'localhost') return true;
  if (PUBLIC_ENDPOINTS.some(endpoint => endpoint.ip.toLowerCase() === host)) return true;
  if (TRUSTED_HOSTS.some(pattern => pattern.startsWith('*.')
    ? host.endsWith(pattern.slice(1))
    : host === pattern)) return true;
  return isAllowedClientIp(host);
}

function isAllowedMutationRequest(req) {
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'cross-site') return false;

  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      if (!isAllowedHostHeader(parsed.host)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function tokenDigest(token) {
  return crypto.createHash('sha256').update(token).digest();
}

function matchesCockpitToken(token) {
  return typeof token === 'string' && crypto.timingSafeEqual(TOKEN_DIGEST, tokenDigest(token));
}

function isAuthenticated(req) {
  const bearer = req.headers.authorization?.match(/^Bearer +(.+)$/i)?.[1];
  if (matchesCockpitToken(bearer)) return true;
  const cookie = (req.headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith('cockpit_token='));
  try {
    return cookie ? matchesCockpitToken(decodeURIComponent(cookie.slice('cockpit_token='.length))) : false;
  } catch {
    return false;
  }
}

function buildQbitHeaders(extra = {}) {
  const headers = {
    Referer: QBIT_BASE,
    Origin: QBIT_BASE,
    ...extra
  };
  if (qbitSidCookie) {
    headers.Cookie = qbitSidCookie;
  }
  return headers;
}

async function qbitLogin() {
  if (qbitLoginInFlight) return qbitLoginInFlight;
  qbitLoginInFlight = (async () => {
    try {
      const body = new URLSearchParams({ username: QBIT_USER, password: QBIT_PASS });
      const res = await fetch(`${QBIT_BASE}/api/v2/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Referer: QBIT_BASE,
          Origin: QBIT_BASE
        },
        body: body.toString(),
        signal: AbortSignal.timeout(3500)
      });
      const setCookies =
        typeof res.headers.getSetCookie === 'function'
          ? res.headers.getSetCookie()
          : [res.headers.get('set-cookie')].filter(Boolean);
      for (const raw of setCookies) {
        const m = String(raw).match(/\bSID=([^;\s]+)/);
        if (m) {
          qbitSidCookie = `SID=${m[1]}`;
          return true;
        }
      }
      return false;
    } catch {
      return false;
    } finally {
      qbitLoginInFlight = null;
    }
  })();
  return qbitLoginInFlight;
}

async function qbitFetch(endpoint, init = {}, allowRetry = true) {
  const res = await fetch(`${QBIT_BASE}${endpoint}`, {
    ...init,
    headers: buildQbitHeaders(init.headers || {})
  });
  if ((res.status === 403 || res.status === 401) && allowRetry) {
    const loggedIn = await qbitLogin();
    if (loggedIn) {
      return qbitFetch(endpoint, init, false);
    }
  }
  return res;
}

async function qbitGet(endpoint) {
  const res = await qbitFetch(endpoint, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(3500)
  });
  if (!res.ok) throw new Error(`qBit GET ${endpoint} -> HTTP ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function qbitPost(endpoint, paramsObj = {}) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(paramsObj)) {
    body.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  const res = await qbitFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: body.toString(),
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`qBit POST ${endpoint} -> HTTP ${res.status}`);
  return await res.text();
}

async function ensureGeoIpEnabled() {
  try {
    const prefs = await qbitGet('/api/v2/app/preferences');
    if (!prefs.resolve_peer_countries) {
      await qbitPost('/api/v2/app/setPreferences', { json: { resolve_peer_countries: true } });
    }
  } catch {
    // qBit not ready yet
  }
}

async function getDetectedNetMergeAdapters() {
  if (!NET_MERGE_BIN) return [];
  const now = Date.now();
  if (now - cachedDetectedAdapters.ts < 5000) {
    return cachedDetectedAdapters.list;
  }
  try {
    const { stdout } = await runNetMerge(['list']);
    const list = [];
    for (const rawLine of stdout.split(/\r?\n/)) {
      const line = rawLine.trim();
      const m = line.match(/^USE\s+(.+?)\s+v4\s+(\S+)\s+v6\s+(\S+)/);
      if (m) {
        const name = m[1].trim();
        const isPhone = /wi-?fi|hotspot|phone|usb|cellular/i.test(name);
        list.push({
          name,
          v4: m[2] === '-' ? '' : m[2],
          v6: m[3] === '-' ? '' : m[3],
          isPhone,
          lane: isPhone ? 'hotspot' : 'ethernet'
        });
      }
    }
    cachedDetectedAdapters = { ts: now, list };
    return list;
  } catch {
    cachedDetectedAdapters.ts = now;
    return cachedDetectedAdapters.list;
  }
}

async function getNetMergeStatus() {
  const detectedAdapters = await getDetectedNetMergeAdapters();
  const primaryLink = detectedAdapters[0] || {
    name: NET_MERGE_BIN || process.platform === 'win32' ? 'Ethernet' : 'qBittorrent',
    v4: '', v6: '', isPhone: false, lane: 'ethernet'
  };
  const dualLinkAvailable = detectedAdapters.length >= 2;
  const inactiveStatus = {
    active: false,
    dualLinkAvailable,
    dualLinkActive: false,
    detectedAdapters,
    primaryLink,
    header: 'net-merge unavailable',
    ipv6Line: '',
    adapters: [],
    totalDownMbps: 0,
    totalUpMbps: 0
  };
  if (!NET_MERGE_BIN) return inactiveStatus;

  try {
    const { stdout } = await runNetMerge(['status']);
    const lines = stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const active = lines[0] ? lines[0].includes('net-merge is ON') : false;
    const header = lines[0] || 'net-merge status unavailable';
    const ipv6Line = lines.find(l => l.startsWith('IPv6:')) || '';
    const adapters = [];

    for (const line of lines) {
      const m = line.match(/^(.+?)\s+v4\s+(\S+)\s+v6\s+(\S+)\s+link\s+down\s+([\d.]+)\s+up\s+([\d.]+)\s+Mbit\/s\s+via\s+net-merge\s+([\d.]+)\s+active\s+(\d+)\s+total\s+(\d+)\s+w\s+([\d.]+)\/([\d.]+)\s+failed\s+(\d+)(.*)$/);
      if (m) {
        const name = m[1].trim();
        const tail = (m[12] || '').trim();
        const isPhone = tail.includes('phone') || /wi-?fi/i.test(name);
        adapters.push({
          name,
          v4: m[2],
          v6: m[3],
          downMbps: Number(m[4]),
          upMbps: Number(m[5]),
          viaMbps: Number(m[6]),
          activeFlows: Number(m[7]),
          totalFlows: Number(m[8]),
          weightCur: Number(m[9]),
          weightMax: Number(m[10]),
          failed: Number(m[11]),
          isPhone,
          lane: isPhone ? 'hotspot' : 'ethernet',
          flags: tail
        });
      }
    }

    const totalDownMbps = adapters.reduce((s, a) => s + a.downMbps, 0);
    const totalUpMbps = adapters.reduce((s, a) => s + a.upMbps, 0);
    const dualLinkActive = Boolean(active && (adapters.length >= 2 || dualLinkAvailable));
    return {
      active,
      dualLinkAvailable,
      dualLinkActive,
      detectedAdapters,
      primaryLink,
      header,
      ipv6Line,
      adapters,
      totalDownMbps,
      totalUpMbps
    };
  } catch (err) {
    return { ...inactiveStatus, header: `net-merge unreachable: ${err.message}` };
  }
}

function hashIpBucket(ip) {
  let h = 2166136261;
  for (let i = 0; i < ip.length; i++) {
    h ^= ip.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function mapCountryToSectorAngle(countryCode, bucket) {
  const degToRad = Math.PI / 180;
  let region = 'other';
  let minDeg = 12;
  let maxDeg = 86;

  if (ASIA_CODES.has(countryCode)) {
    region = 'asia';
    minDeg = -84;
    maxDeg = 6;
  } else if (EUROPE_CODES.has(countryCode)) {
    region = 'europe';
    minDeg = -174;
    maxDeg = -94;
  } else if (AMERICAS_CODES.has(countryCode)) {
    region = 'americas';
    minDeg = 96;
    maxDeg = 174;
  }

  // Home-country peers keep their region but sit in a tight band in the middle of its quadrant
  // (for IN inside Asia this is the original -55..-20 degree corridor).
  if (HOME_LOCATION?.code && countryCode === HOME_LOCATION.code) {
    const span = maxDeg - minDeg;
    [minDeg, maxDeg] = [minDeg + span * (29 / 90), minDeg + span * (64 / 90)];
  }

  const deg = minDeg + bucket * (maxDeg - minDeg);
  return { region, angle: deg * degToRad };
}

function computeFileMd5WithProgress(filePath, totalBytes, onProgress) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5');
    const stream = createReadStream(filePath, { highWaterMark: 4 * 1024 * 1024 });
    let readBytes = 0;
    let lastEmit = 0;
    stream.on('data', (chunk) => {
      hash.update(chunk);
      readBytes += chunk.length;
      if (totalBytes > 0 && readBytes - lastEmit >= 32 * 1024 * 1024) {
        lastEmit = readBytes;
        onProgress(Math.min(99, Math.round((readBytes / totalBytes) * 100)));
      }
    });
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

async function pumpMd5Queue() {
  if (md5WorkerActive || md5Queue.length === 0) return;
  md5WorkerActive = true;
  while (md5Queue.length > 0) {
    // Always verify smallest completed archive first for fast feedback
    md5Queue.sort((a, b) => a.size - b.size);
    const job = md5Queue.shift();
    md5QueuedKeys.delete(job.cacheKey);
    if (md5AuditCache[job.cacheKey]) continue;

    md5InFlight = { cacheKey: job.cacheKey, fileName: job.fileName, pct: 0 };
    try {
      const actualMd5 = await computeFileMd5WithProgress(job.diskPath, job.size, (pct) => {
        if (md5InFlight && md5InFlight.cacheKey === job.cacheKey) {
          md5InFlight.pct = pct;
        }
      });
      const match = actualMd5 === job.expectedMd5;
      md5AuditCache[job.cacheKey] = {
        expectedMd5: job.expectedMd5,
        actualMd5,
        match,
        verifiedAt: nowLocalTime()
      };
      await savePersistentState();
      if (match) {
        pushLog(
          'security',
          `MD5 verified: ${job.fileName}`,
          `Matched manifest checksum ${actualMd5.slice(0, 12)}… while transfer continues.`
        );
      } else {
        pushLog(
          'error',
          `MD5 MISMATCH: ${job.fileName}`,
          `Expected ${job.expectedMd5.slice(0, 12)}…, got ${actualMd5.slice(0, 12)}…. Run Force Recheck.`
        );
      }
    } catch {
      // file locked or unavailable; will retry on later cycle
    } finally {
      md5InFlight = null;
    }
  }
  md5WorkerActive = false;
}

async function evaluateTorrentMd5Manifests(torrent, files) {
  const statusByIndex = new Map();
  if (!torrent || !Array.isArray(files) || !files.length) return statusByIndex;

  const md5Files = files.filter(
    (f) => f.progress >= 1 && f.size > 0 && f.size <= 512 * 1024 && /\.md5$/i.test(f.name)
  );
  if (!md5Files.length) return statusByIndex;

  // Manifest entries are relative to the source torrent, even across mapped mounts.
  const windowsNames = process.platform === 'win32' || isWindowsPath(torrent.save_path || '');
  const normalizeFileName = name => path.posix.normalize(windowsNames ? name.replace(/\\/g, '/') : name);
  const fileNameKey = name => windowsNames ? normalizeFileName(name).toLowerCase() : normalizeFileName(name);
  const fileByName = new Map(files.map(f => [fileNameKey(f.name), f]));

  for (const mf of md5Files) {
    const mfDiskPath = torrentFilePath(torrent, mf);
    try {
      const raw = await fs.readFile(mfDiskPath, 'utf8');
      const mfDir = path.posix.dirname(normalizeFileName(mf.name));
      for (const rawLine of raw.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith(';')) continue;
        const m = line.match(/^([a-fA-F0-9]{32})\s+\*?(.+)$/);
        if (!m) continue;
        const expectedMd5 = m[1].toLowerCase();
        const relTarget = m[2].trim().replace(/\\/g, '/');
        const targetFile = fileByName.get(fileNameKey(path.posix.join(mfDir, relTarget)));
        if (!targetFile) continue;

        if (targetFile.progress < 1) {
          statusByIndex.set(targetFile.index, {
            state: 'armed',
            expected: expectedMd5
          });
          continue;
        }

        const resolved = path.resolve(torrentFilePath(torrent, targetFile));
        const legacyKey = `${process.platform === 'win32' ? resolved.toLowerCase() : resolved}|${targetFile.size}`;
        const st = await fs.stat(resolved).catch(() => null);
        const cacheKey = st ? `${legacyKey}|${Math.floor(st.mtimeMs)}` : legacyKey;
        if (!md5AuditCache[cacheKey] && md5AuditCache[legacyKey]) {
          md5AuditCache[cacheKey] = md5AuditCache[legacyKey];
          delete md5AuditCache[legacyKey];
        }
        const cached = md5AuditCache[cacheKey];
        if (cached) {
          statusByIndex.set(targetFile.index, {
            state: cached.match ? 'verified' : 'mismatch',
            expected: expectedMd5,
            actual: cached.actualMd5,
            verifiedAt: cached.verifiedAt
          });
        } else if (md5InFlight && md5InFlight.cacheKey === cacheKey) {
          statusByIndex.set(targetFile.index, {
            state: 'verifying',
            expected: expectedMd5,
            pct: md5InFlight.pct
          });
        } else {
          statusByIndex.set(targetFile.index, {
            state: 'queued',
            expected: expectedMd5
          });
          if (!md5QueuedKeys.has(cacheKey)) {
            md5QueuedKeys.add(cacheKey);
            md5Queue.push({
              cacheKey,
              diskPath: resolved,
              fileName: path.basename(targetFile.name),
              size: targetFile.size,
              expectedMd5
            });
          }
        }
      }
    } catch {
      // manifest unreadable yet
    }
  }

  if (md5Queue.length > 0 && !md5WorkerActive) {
    pumpMd5Queue();
  }
  return statusByIndex;
}

function averageHistoryBucket(points) {
  const n = points.length || 1;
  let eth = 0;
  let hot = 0;
  let qd = 0;
  let qu = 0;
  let pinnedEvent = null;
  for (const p of points) {
    eth += p.ethDownMbps || 0;
    hot += p.hotDownMbps || 0;
    qd += p.qbitDownMbps || 0;
    qu += p.qbitUpMbps || 0;
    if (p.event) pinnedEvent = p.event;
  }
  const res = {
    t: points[points.length - 1]?.t || nowLocalTime(),
    ethDownMbps: Number((eth / n).toFixed(2)),
    hotDownMbps: Number((hot / n).toFixed(2)),
    qbitDownMbps: Number((qd / n).toFixed(2)),
    qbitUpMbps: Number((qu / n).toFixed(2))
  };
  if (pinnedEvent) res.event = pinnedEvent;
  return res;
}

function recordHistoryPoint(point) {
  historyRing.push(point);
  if (historyRing.length > 90) historyRing.shift();

  bucket15m.push(point);
  if (bucket15m.length >= 10) {
    history15m.push(averageHistoryBucket(bucket15m));
    if (history15m.length > 90) history15m.shift();
    bucket15m = [];
  }

  bucketSession.push(point);
  if (bucketSession.length >= sessionBucketTicks) {
    historySession.push(averageHistoryBucket(bucketSession));
    bucketSession = [];
    if (historySession.length > 90) {
      // Pairwise compact so Session timeline spans arbitrary multi-hour runs in <= 90 slots
      const compacted = [];
      for (let i = 0; i < historySession.length; i += 2) {
        const pair = historySession.slice(i, i + 2);
        compacted.push(averageHistoryBucket(pair));
      }
      historySession = compacted;
      sessionBucketTicks *= 2;
    }
  }
}

function trackerStatusLabel(code) {
  if (code === 2) return 'Working';
  if (code === 3) return 'Updating';
  if (code === 1) return 'Standby';
  if (code === 4) return 'Error';
  return 'Disabled';
}

function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function computeExeCryptoAudit(cacheKey, fullDiskPath) {
  if (auditingFilesInFlight.has(cacheKey)) return;
  auditingFilesInFlight.add(cacheKey);
  try {
    const sha256 = await computeFileSha256(fullDiskPath);
    let sigStatus = NON_WINDOWS_SIGNATURE;
    let signer = '';
    if (process.platform === 'win32') {
      sigStatus = 'Unknown';
      try {
        const escaped = fullDiskPath.replace(/'/g, "''");
        const ps = `$s = Get-AuthenticodeSignature -LiteralPath '${escaped}'; [pscustomobject]@{ Status = [string]$s.Status; Signer = [string]$s.SignerCertificate.Subject } | ConvertTo-Json -Compress`;
        const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 5000, windowsHide: true });
        if (stdout && stdout.trim()) {
          const parsed = JSON.parse(stdout.trim());
          sigStatus = parsed.Status || 'Unknown';
          signer = parsed.Signer || '';
        }
      } catch {
        sigStatus = 'Unverified';
      }
    }
    cryptoAuditCache[cacheKey] = { sha256, sigStatus, signer };
    await savePersistentState();
  } catch {
    // file busy or partial
  } finally {
    auditingFilesInFlight.delete(cacheKey);
  }
}

async function inspectTorrentSecurity(torrent, files) {
  if (!torrent || !Array.isArray(files)) return [];
  const findings = [];

  for (const f of files) {
    const base = path.basename(f.name);
    const ext = path.extname(base).toLowerCase();
    const isScript = ['.bat', '.cmd', '.ps1', '.vbs', '.hta', '.scr'].includes(ext);
    const isBinary = ['.exe', '.msi', '.dll'].includes(ext);
    if (!isScript && !isBinary) continue;

    const fullDiskPath = torrentFilePath(torrent, f);
    let preview = null;
    let sha256 = null;
    let sigStatus = process.platform === 'win32' ? null : NON_WINDOWS_SIGNATURE;
    let signer = null;
    let verdict = isScript ? 'Script file inside torrent payload' : 'Executable binary inside torrent payload';

    try {
      if (f.progress >= 1) {
        const st = await fs.stat(fullDiskPath);
        if (st.isFile() && st.size <= 200 * 1024 * 1024) {
          const cacheKey = `${fullDiskPath}|${st.size}|${Math.floor(st.mtimeMs)}`;
          const cached = cryptoAuditCache[cacheKey];
          if (cached && (process.platform !== 'win32' || cached.sigStatus !== NON_WINDOWS_SIGNATURE)) {
            sha256 = cached.sha256;
            if (process.platform === 'win32') {
              sigStatus = cached.sigStatus;
              signer = cached.signer;
            }
          } else {
            // Trigger one-shot background SHA-256 + Authenticode audit without blocking 1Hz loop
            computeExeCryptoAudit(cacheKey, fullDiskPath);
          }

          if (isScript && st.size <= 8192) {
            const rawBuf = await fs.readFile(fullDiskPath);
            preview = rawBuf.toString('utf8').replace(/\0/g, '').trim();
            if (/powershell|invoke-webrequest|iwr|irm|curl|wget|certutil|mshta|bitsadmin|reg\s+add|schtasks|-enc/i.test(preview)) {
              verdict = 'HIGH RISK: network/execution payload pattern inside script';
            } else if (/quicksfv|\.md5/i.test(preview)) {
              verdict = 'QuickSFV MD5 verifier batch script';
            }
          }
        }
      }
    } catch {
      // not on disk yet
    }

    if (isBinary) {
      if (sigStatus === 'Valid') {
        const cnMatch = (signer || '').match(/CN=([^,]+)/);
        verdict = `Authenticode signed (${cnMatch ? cnMatch[1] : signer || 'Valid'})`;
      } else if (sigStatus === 'NotSigned') {
        verdict = 'Unsigned Windows executable inside torrent; check SHA-256 on VirusTotal before running';
      }
    }

    findings.push({
      fileIndex: f.index,
      fileName: base,
      size: f.size,
      priority: f.priority,
      level: (verdict.includes('HIGH RISK') || sigStatus === 'NotSigned') ? 'warn' : 'info',
      verdict,
      preview,
      sha256,
      sigStatus,
      signer,
      vtUrl: sha256 ? `https://www.virustotal.com/gui/file/${sha256}` : null
    });
  }
  return findings;
}

// Rank #1: Multi-Source Active Public Tracker List Puller
function parseTrackerUrls(rawText, protocol = 'all') {
  const out = [];
  for (const rawLine of String(rawText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    if (!/^(udp|http|https|ws|wss):\/\/[^\s"'<>]+$/i.test(line)) continue;
    if (protocol === 'udp' && !/^udp:\/\//i.test(line)) continue;
    if (protocol === 'nohttp' && /^ws:\/\/|^http:\/\//i.test(line)) continue;
    out.push(line);
  }
  return out;
}

async function fetchAtomicTrackerFeed(feedId, protocol = 'all') {
  const def = PUBLIC_TRACKER_FEEDS[feedId];
  if (!def || !Array.isArray(def.urls)) return { ok: false, feedId, urls: [] };

  for (const u of def.urls) {
    try {
      const r = await fetch(u, {
        headers: { 'User-Agent': 'SwarmCockpit/3.0 (+https://github.com/OmkarKirpan/qbit-swarm-cockpit)' },
        signal: AbortSignal.timeout(5500)
      });
      if (r.ok) {
        const text = await r.text();
        const parsed = parseTrackerUrls(text, protocol);
        if (parsed.length > 0) {
          return { ok: true, feedId, count: parsed.length, urls: parsed };
        }
      }
    } catch {
      // try fallback mirror if configured
    }
  }
  return { ok: false, feedId, count: 0, urls: [] };
}

async function pullPublicTrackers(hash, sourceId = selectedTrackerSource, options = {}) {
  if (!hash) throw new Error('No active torrent selected');
  const def = PUBLIC_TRACKER_FEEDS[sourceId] || PUBLIC_TRACKER_FEEDS.curated_bundle;
  const protocol = ['all', 'udp', 'nohttp'].includes(options.protocol) ? options.protocol : 'all';

  selectedTrackerSource = def.id;
  const atomicIds = Array.isArray(def.feeds) ? def.feeds : [def.id];
  const results = await Promise.all(atomicIds.map((id) => fetchAtomicTrackerFeed(id, protocol)));

  const deduped = [];
  const seen = new Set();
  let feedsSucceeded = 0;

  for (const res of results) {
    if (res.ok) feedsSucceeded += 1;
    for (const trUrl of res.urls) {
      if (!seen.has(trUrl)) {
        seen.add(trUrl);
        deduped.push(trUrl);
      }
    }
  }

  let usedFallback = false;
  let candidates = deduped;
  if (candidates.length === 0) {
    usedFallback = true;
    candidates = parseTrackerUrls(FALLBACK_TRACKERS.join('\n'), protocol);
  } else if (def.maxTrackers && candidates.length > def.maxTrackers) {
    candidates = candidates.slice(0, def.maxTrackers);
  }

  const targetHashes = [hash];
  if (options.allTorrents && Array.isArray(latestSnapshot?.torrents)) {
    for (const t of latestSnapshot.torrents) {
      if (t.hash && t.hash !== hash) targetHashes.push(t.hash);
    }
  }

  let totalAddedPrimary = 0;
  let existingCountPrimary = 0;

  for (let i = 0; i < targetHashes.length; i++) {
    const h = targetHashes[i];
    const existing = await qbitGet(`/api/v2/torrents/trackers?hash=${h}`).catch(() => []);
    const existingSet = new Set((Array.isArray(existing) ? existing : []).map((t) => (t.url || '').trim()));
    const fresh = candidates.filter((u) => !existingSet.has(u));

    if (i === 0) {
      totalAddedPrimary = fresh.length;
      existingCountPrimary = candidates.length - fresh.length;
    }

    if (fresh.length > 0) {
      await qbitPost('/api/v2/torrents/addTrackers', {
        hash: h,
        urls: fresh.join('\n')
      });
    }
  }

  await qbitPost('/api/v2/torrents/reannounce', { hashes: targetHashes.join('|') }).catch(() => {});
  cachedTrackers.ts = 0;

  lastTrackerSync = {
    time: nowLocalTime(),
    sourceId: def.id,
    sourceLabel: def.shortLabel || def.label,
    cadence: def.cadence,
    protocol,
    added: totalAddedPrimary,
    alreadyPresent: existingCountPrimary,
    totalCandidates: candidates.length,
    feedsSucceeded,
    feedsTotal: atomicIds.length,
    torrentsUpdated: targetHashes.length,
    usedFallback
  };
  await savePersistentState();

  return lastTrackerSync;
}

async function injectBestTrackers(hash) {
  return pullPublicTrackers(hash, selectedTrackerSource || 'curated_bundle', { protocol: 'all' });
}

// Rank #1b: Dead-Peer Slot Recycler
async function recycleStalledPeers(hash, currentMaxPerTorrent) {
  const base = Math.max(120, currentMaxPerTorrent || 350);
  const squeezed = Math.max(80, base - 90);
  await qbitPost('/api/v2/app/setPreferences', { json: { max_connec_per_torrent: squeezed } });
  await new Promise(r => setTimeout(r, 650));
  await qbitPost('/api/v2/app/setPreferences', { json: { max_connec_per_torrent: base } });
  if (hash) {
    await qbitPost('/api/v2/torrents/reannounce', { hashes: hash }).catch(() => {});
  }
  lastRecycleMs = Date.now();
}

let latestSnapshot = null;
let snapshotInFlight = null;
let pendingHistoryRecord = false;

async function collectSnapshot({ recordHistory = false } = {}) {
  if (recordHistory) pendingHistoryRecord = true;
  if (snapshotInFlight) return snapshotInFlight;

  snapshotInFlight = (async () => {
    const shouldRecordHistory = pendingHistoryRecord || historyRing.length === 0;
    pendingHistoryRecord = false;
    return await runCollectSnapshot(shouldRecordHistory);
  })().finally(() => {
    snapshotInFlight = null;
  });

  return snapshotInFlight;
}

async function runCollectSnapshot(shouldRecordHistory) {
  const now = Date.now();
  const dtSec = Math.min(6, Math.max(0, (now - lastMeterTickMs) / 1000));
  lastMeterTickMs = now;

  try {
    const [torrents, transfer, prefs, netMerge] = await Promise.all([
      qbitGet('/api/v2/torrents/info'),
      qbitGet('/api/v2/transfer/info'),
      qbitGet('/api/v2/app/preferences'),
      getNetMergeStatus()
    ]);

    if (now - cachedInterfaces.ts > 15000) {
      try {
        const ifList = await qbitGet('/api/v2/app/networkInterfaceList');
        cachedInterfaces = { ts: now, list: Array.isArray(ifList) ? ifList : [] };
      } catch {
        cachedInterfaces.ts = now;
      }
    }

    if (now - cachedMainState.ts > 2500) {
      try {
        const md = await qbitGet('/api/v2/sync/maindata?rid=0');
        cachedMainState = { ts: now, data: md?.server_state || {} };
      } catch {
        cachedMainState.ts = now;
      }
    }

    const ethAdapter = netMerge.adapters.find(a => a.lane === 'ethernet');
    const hotAdapter = netMerge.adapters.find(a => a.lane === 'hotspot');

    // Rank #2: Native zero-overhead byte metering across Ethernet & Hotspot (plus Single-link qBit fallback)
    if (dtSec > 0) {
      if (ethAdapter) {
        ethSessionBytes += Math.round(((ethAdapter.downMbps + ethAdapter.upMbps) * 1e6 / 8) * dtSec);
      } else {
        const qbitTotalRate = (transfer.dl_info_speed || 0) + (transfer.up_info_speed || 0);
        ethSessionBytes += Math.round(qbitTotalRate * dtSec);
      }
      if (hotAdapter && netMerge.active) {
        hotspotSessionBytes += Math.round(((hotAdapter.downMbps + hotAdapter.upMbps) * 1e6 / 8) * dtSec);
      }
    }

    // Rank #2: Hotspot Data-Cap Auto-Cutoff
    const hotspotUsedGiB = hotspotSessionBytes / (1024 ** 3);
    if (hotspotCapGiB > 0 && hotspotUsedGiB >= hotspotCapGiB && netMerge.active && !hotspotCapTriggered) {
      hotspotCapTriggered = true;
      await runNetMerge(['off']).catch(() => {});
      pushLog(
        'autopilot',
        `Hotspot data cap reached (${hotspotCapGiB} GiB)`,
        `Mobile hotspot consumed ${hotspotUsedGiB.toFixed(2)} GiB. Automatically paused net-merge so your mobile plan is protected.`
      );
    } else if (hotspotCapGiB === 0 || hotspotUsedGiB < hotspotCapGiB) {
      hotspotCapTriggered = false;
    }

    const list = Array.isArray(torrents) ? torrents : [];
    const activeTorrent = list.find(t => t.hash === selectedHash) || list.find(t => t.dlspeed > 0) || list[0] || null;
    if (activeTorrent) selectedHash = activeTorrent.hash;

    let peers = [];
    let files = [];
    let pieces = cachedPieces;
    let securityFindings = [];
    let md5StatusMap = new Map();
    let trackers = [];
    let stalledPeerCount = 0;
    const countryStats = new Map(); // code -> { code, country, count, dlSpeed }

    const totalAdapterMbps = (ethAdapter?.downMbps || 0) + (hotAdapter?.downMbps || 0);
    const hotspotShare = !netMerge.active
      ? 0
      : totalAdapterMbps > 0.2
        ? (hotAdapter?.downMbps || 0) / totalAdapterMbps
        : hotAdapter ? 0.35 : 0;

    if (activeTorrent) {
      const needPieces = cachedPieces.hash !== activeTorrent.hash || (now - cachedPieces.ts > 2000);
      const [peersData, filesData, piecesData] = await Promise.all([
        qbitGet(`/api/v2/sync/torrentPeers?hash=${activeTorrent.hash}&rid=0`).catch(() => ({ peers: {} })),
        qbitGet(`/api/v2/torrents/files?hash=${activeTorrent.hash}`).catch(() => []),
        needPieces ? qbitGet(`/api/v2/torrents/pieceStates?hash=${activeTorrent.hash}`).catch(() => null) : Promise.resolve(null)
      ]);

      if (Array.isArray(piecesData)) {
        let missing = 0, active = 0, done = 0;
        for (let i = 0; i < piecesData.length; i++) {
          if (piecesData[i] === 2) done++;
          else if (piecesData[i] === 1) active++;
          else missing++;
        }
        const nextRaw = piecesData.join('');
        if (nextRaw !== lastPiecesRaw || activeTorrent.hash !== lastPiecesHash) {
          piecesSeq += 1;
          lastPiecesRaw = nextRaw;
          lastPiecesHash = activeTorrent.hash;
        }
        cachedPieces = {
          hash: activeTorrent.hash,
          ts: now,
          raw: nextRaw,
          counts: { missing, active, done },
          total: piecesData.length
        };
      }
      pieces = cachedPieces;
      files = Array.isArray(filesData) ? filesData : [];

      const rawPeers = peersData?.peers || {};
      const seenKeys = new Set();

      peers = Object.entries(rawPeers).map(([key, p]) => {
        seenKeys.add(key);
        const ip = p.ip || key.split(':')[0];
        const bucket = hashIpBucket(ip);
        const lane = bucket < hotspotShare ? 'hotspot' : 'ethernet';
        const countryCode = (p.country_code || '--').toUpperCase();
        const country = p.country || 'Unresolved';
        const { region, angle } = mapCountryToSectorAngle(countryCode, bucket);

        const dl = p.dl_speed || 0;
        const up = p.up_speed || 0;
        if (dl === 0 && up === 0) {
          const prev = (peerIdleTicks.get(key) || 0) + 1;
          peerIdleTicks.set(key, prev);
          if (prev >= 60) stalledPeerCount++;
        } else {
          peerIdleTicks.set(key, 0);
        }

        if (countryCode !== '--') {
          const cs = countryStats.get(countryCode) || { code: countryCode, country, count: 0, dlSpeed: 0 };
          cs.count += 1;
          cs.dlSpeed += dl;
          countryStats.set(countryCode, cs);
        }

        return {
          key,
          ip,
          port: p.port,
          country,
          countryCode,
          region,
          angle,
          client: p.client || p.peer_id_client || 'Peer',
          connection: (p.connection || '').includes('TP') && (p.connection || '').length <= 4 ? 'uTP' : (p.connection || 'TCP'),
          dlSpeed: dl,
          upSpeed: up,
          downloaded: p.downloaded || 0,
          uploaded: p.uploaded || 0,
          progress: p.progress || 0,
          relevance: p.relevance || 0,
          flags: p.flags || '',
          lane,
          angleSeed: bucket
        };
      }).sort((a, b) => (b.dlSpeed - a.dlSpeed) || (b.upSpeed - a.upSpeed));

      for (const k of peerIdleTicks.keys()) {
        if (!seenKeys.has(k)) peerIdleTicks.delete(k);
      }

      securityFindings = await inspectTorrentSecurity(activeTorrent, files);
      md5StatusMap = await evaluateTorrentMd5Manifests(activeTorrent, files);

      if (cachedTrackers.hash !== activeTorrent.hash || now - cachedTrackers.ts > 4000) {
        const rawTr = await qbitGet(`/api/v2/torrents/trackers?hash=${activeTorrent.hash}`).catch(() => []);
        cachedTrackers = {
          hash: activeTorrent.hash,
          ts: now,
          list: (Array.isArray(rawTr) ? rawTr : []).map((tr) => ({
            url: tr.url || '',
            tier: tr.tier ?? 0,
            status: tr.status ?? 0,
            statusLabel: trackerStatusLabel(tr.status),
            seeds: Math.max(0, tr.num_seeds ?? 0),
            peers: Math.max(0, tr.num_peers ?? 0),
            leeches: Math.max(0, tr.num_leeches ?? 0),
            msg: tr.msg || ''
          }))
        };
      }
      trackers = cachedTrackers.list;

      const savePath = mapTorrentPath(activeTorrent.save_path || '');
      if (savePath && (cachedDriveStats.path !== savePath || now - cachedDriveStats.ts > 4000)) {
        try {
          const stfs = await fs.statfs(savePath);
          const bsize = Number(stfs.bsize || 4096);
          cachedDriveStats = {
            path: savePath,
            ts: now,
            driveRoot: path.parse(savePath).root || savePath,
            freeBytes: Number(stfs.bavail || 0) * bsize,
            totalBytes: Number(stfs.blocks || 0) * bsize
          };
        } catch {
          cachedDriveStats.ts = now;
        }
      }

      if (!auditedHashes.has(activeTorrent.hash) && securityFindings.some(s => s.sha256 || s.preview)) {
        auditedHashes.add(activeTorrent.hash);
        for (const sf of securityFindings) {
          const hashPart = sf.sha256 ? ` SHA-256: ${sf.sha256.slice(0, 16)}… (${sf.sigStatus || 'checked'})` : '';
          const extra = sf.preview ? ` Script: "${sf.preview.replace(/\r?\n/g, ' / ').slice(0, 120)}"` : '';
          pushLog('security', `Verified ${sf.fileName}`, `${sf.verdict}.${hashPart}${extra}`);
        }
      }
    }

    const topCountries = [...countryStats.values()]
      .sort((a, b) => (b.dlSpeed - a.dlSpeed) || (b.count - a.count))
      .slice(0, 6);

    if (shouldRecordHistory) {
      const point = {
        t: nowLocalTime(),
        ethDownMbps: ethAdapter ? ethAdapter.downMbps : Number(((transfer.dl_info_speed * 8) / 1e6).toFixed(2)),
        hotDownMbps: hotAdapter ? hotAdapter.downMbps : 0,
        qbitDownMbps: Number(((transfer.dl_info_speed * 8) / 1e6).toFixed(2)),
        qbitUpMbps: Number(((transfer.up_info_speed * 8) / 1e6).toFixed(2))
      };
      if (pendingChartEvent) {
        point.event = pendingChartEvent;
        pendingChartEvent = null;
      }
      recordHistoryPoint(point);
    }

    const activeTotalBytes = activeTorrent ? (activeTorrent.total_size || activeTorrent.size || 0) : 0;
    const activeWantedBytes = activeTorrent ? (activeTorrent.size || activeTotalBytes) : 0;
    const remainingDlBytes = activeTorrent
      ? (Number.isFinite(activeTorrent.amount_left)
          ? Math.max(0, activeTorrent.amount_left)
          : Math.max(0, Math.round(activeWantedBytes * (1 - (activeTorrent.progress || 0)))))
      : 0;
    const freeDiskBytes = cachedDriveStats.freeBytes || Number(cachedMainState.data.free_space_on_disk || 0);
    const afterDlFreeBytes = freeDiskBytes - remainingDlBytes;
    const unpackHeadroom =
      freeDiskBytes <= 0
        ? 'unknown'
        : afterDlFreeBytes < 2 * (1024 ** 3)
          ? 'low_dl'
          : afterDlFreeBytes < activeWantedBytes * 1.05
            ? 'tight_unpack'
            : 'healthy';

    const md5Totals = { verified: 0, total: 0, verifying: null, mismatch: 0 };
    for (const v of md5StatusMap.values()) {
      md5Totals.total += 1;
      if (v.state === 'verified') md5Totals.verified += 1;
      else if (v.state === 'mismatch') md5Totals.mismatch += 1;
      else if (v.state === 'verifying') md5Totals.verifying = `${v.pct || 0}%`;
    }

    const endpoints = getCompanionEndpoints();

    latestSnapshot = {
      time: nowLocalTime(),
      netMergeAvailable: Boolean(NET_MERGE_BIN),
      demo: DEMO,
      home: HOME_LOCATION,
      tokenRequired: Boolean(COCKPIT_TOKEN),
      autopilotEnabled,
      qbitOnline: true,
      companionEndpoints: endpoints,
      tailscaleUrl: endpoints.find(e => e.kind === 'tailscale')?.url || null,
      metering: {
        ethBytes: ethSessionBytes,
        hotspotBytes: hotspotSessionBytes,
        hotspotGiB: Number((hotspotSessionBytes / (1024 ** 3)).toFixed(3)),
        hotspotCapGiB,
        hotspotCapTriggered
      },
      automationRules,
      torrents: list.map(t => ({
        hash: t.hash,
        name: t.name,
        size: t.total_size || t.size,
        wantedSize: t.size || t.total_size || 0,
        amountLeft: Number.isFinite(t.amount_left) ? t.amount_left : undefined,
        progress: t.progress,
        dlSpeed: t.dlspeed,
        upSpeed: t.upspeed,
        eta: t.eta,
        state: t.state,
        numSeeds: t.num_seeds,
        totalSeeds: t.num_complete,
        numLeechs: t.num_leechs,
        totalLeechs: t.num_incomplete,
        ratio: t.ratio,
        seqDl: Boolean(t.seq_dl),
        savePath: t.save_path
      })),
      selectedHash,
      transfer: {
        dlSpeed: transfer.dl_info_speed || 0,
        upSpeed: transfer.up_info_speed || 0,
        dlData: transfer.dl_info_data || 0,
        upData: transfer.up_info_data || 0,
        dlLimit: transfer.dl_rate_limit || 0,
        upLimit: transfer.up_rate_limit || 0,
        dhtNodes: transfer.dht_nodes || 0,
        status: transfer.connection_status || 'unknown',
        extIpv4: transfer.last_external_address_v4 || '',
        extIpv6: transfer.last_external_address_v6 || ''
      },
      prefs: {
        interfaceName: prefs.current_interface_name || 'Any interface',
        interfaceId: prefs.current_network_interface || '',
        listenPort: prefs.listen_port || 0,
        upnp: Boolean(prefs.upnp),
        maxConnec: prefs.max_connec || 500,
        maxConnecPerTorrent: prefs.max_connec_per_torrent || 100,
        upLimit: prefs.up_limit || 0,
        dlLimit: prefs.dl_limit || 0,
        btProtocol: prefs.bittorrent_protocol ?? 0,
        resolveCountries: Boolean(prefs.resolve_peer_countries)
      },
      storage: {
        driveRoot: cachedDriveStats.driveRoot || '',
        freeBytes: freeDiskBytes,
        totalBytes: cachedDriveStats.totalBytes || 0,
        remainingDlBytes,
        afterDlFreeBytes,
        unpackHeadroom,
        queuedIoJobs: Number(cachedMainState.data.queued_io_jobs || 0),
        avgQueueMs: Number(cachedMainState.data.average_time_queue || 0),
        bufferBytes: Number(cachedMainState.data.total_buffers_size || 0),
        readCacheHits: Number(cachedMainState.data.read_cache_hits || 0),
        writeCacheOverload: Number(cachedMainState.data.write_cache_overload || 0),
        wastedBytes: Number(cachedMainState.data.total_wasted_session || 0)
      },
      md5Summary: md5Totals,
      trackers,
      trackerSync: {
        selectedSource: selectedTrackerSource,
        lastSync: lastTrackerSync,
        sources: PUBLIC_TRACKER_CATALOG
      },
      interfaces: cachedInterfaces.list,
      netMerge,
      peers: peers.slice(0, 450),
      peerTotals: {
        connected: peers.length,
        activeDl: peers.filter(p => p.dlSpeed > 0).length,
        stalled60s: stalledPeerCount,
        ethPeers: peers.filter(p => p.lane === 'ethernet').length,
        hotPeers: peers.filter(p => p.lane === 'hotspot').length,
        geoResolved: peers.filter(p => p.countryCode !== '--').length
      },
      topCountries,
      pieces: {
        seq: piecesSeq,
        total: pieces.total,
        counts: pieces.counts,
        raw: pieces.raw
      },
      files: files.map(f => ({
        index: f.index,
        name: f.name,
        shortName: path.basename(f.name),
        size: f.size,
        progress: f.progress,
        priority: f.priority,
        pieceRange: f.piece_range || [0, 0],
        md5: md5StatusMap.get(f.index) || null
      })),
      securityFindings,
      history: historyRing,
      historyWindows: {
        '90s': historyRing,
        '15m': history15m.length >= 2 ? history15m : historyRing,
        session: historySession.length >= 2 ? historySession : (history15m.length >= 2 ? history15m : historyRing)
      },
      copilotLog
    };
  } catch (err) {
    const endpoints = getCompanionEndpoints();
    latestSnapshot = {
      time: nowLocalTime(),
      netMergeAvailable: Boolean(NET_MERGE_BIN),
      demo: DEMO,
      home: HOME_LOCATION,
      tokenRequired: Boolean(COCKPIT_TOKEN),
      autopilotEnabled,
      qbitOnline: false,
      companionEndpoints: endpoints,
      tailscaleUrl: endpoints.find(e => e.kind === 'tailscale')?.url || null,
      error: err.message,
      metering: {
        ethBytes: ethSessionBytes,
        hotspotBytes: hotspotSessionBytes,
        hotspotGiB: Number((hotspotSessionBytes / (1024 ** 3)).toFixed(3)),
        hotspotCapGiB,
        hotspotCapTriggered
      },
      automationRules,
      torrents: [],
      selectedHash,
      transfer: {
        dlSpeed: 0,
        upSpeed: 0,
        dlData: 0,
        upData: 0,
        dlLimit: 0,
        upLimit: 0,
        dhtNodes: 0,
        status: 'disconnected',
        extIpv4: '',
        extIpv6: ''
      },
      prefs: {
        interfaceName: 'Any interface',
        interfaceId: '',
        listenPort: 0,
        upnp: false,
        maxConnec: 500,
        maxConnecPerTorrent: 100,
        upLimit: 0,
        dlLimit: 0,
        btProtocol: 0,
        resolveCountries: true
      },
      storage: {
        driveRoot: cachedDriveStats.driveRoot || '',
        freeBytes: cachedDriveStats.freeBytes || 0,
        totalBytes: cachedDriveStats.totalBytes || 0,
        remainingDlBytes: 0,
        afterDlFreeBytes: cachedDriveStats.freeBytes || 0,
        unpackHeadroom: 'unknown',
        queuedIoJobs: 0,
        avgQueueMs: 0,
        bufferBytes: 0,
        readCacheHits: 0,
        writeCacheOverload: 0,
        wastedBytes: 0
      },
      md5Summary: { verified: 0, total: 0, verifying: null, mismatch: 0 },
      trackers: [],
      trackerSync: {
        selectedSource: selectedTrackerSource,
        lastSync: lastTrackerSync,
        sources: PUBLIC_TRACKER_CATALOG
      },
      interfaces: cachedInterfaces.list,
      peers: [],
      peerTotals: { connected: 0, activeDl: 0, stalled60s: 0, ethPeers: 0, hotPeers: 0, geoResolved: 0 },
      topCountries: [],
      pieces: { seq: piecesSeq, total: 0, counts: { missing: 0, active: 0, done: 0 }, raw: '' },
      files: [],
      securityFindings: [],
      netMerge: await getNetMergeStatus(),
      history: historyRing,
      historyWindows: {
        '90s': historyRing,
        '15m': history15m.length >= 2 ? history15m : historyRing,
        session: historySession.length >= 2 ? historySession : (history15m.length >= 2 ? history15m : historyRing)
      },
      copilotLog
    };
  }
  return latestSnapshot;
}

// Rank #5: Stateful Conditional Trigger Evaluator
async function evaluateAutomationRules() {
  if (!latestSnapshot || !latestSnapshot.qbitOnline || !automationRules.length) return;
  const snap = latestSnapshot;
  const active = snap.torrents?.find(t => t.hash === snap.selectedHash);
  const combinedMbps = (snap.netMerge?.totalDownMbps || 0) || (((snap.transfer?.dlSpeed || 0) * 8) / 1e6);

  if (combinedMbps < 15 && active && active.state === 'downloading') {
    lowSpeedStreak++;
  } else {
    lowSpeedStreak = 0;
  }

  let changed = false;
  for (const rule of automationRules) {
    if (rule.triggered || (!NET_MERGE_BIN && rule.action === 'pause_netmerge')) continue;

    let fire = false;
    let reason = '';
    const ruleTorrent = rule.torrentHash
      ? snap.torrents?.find((t) => t.hash === rule.torrentHash) || null
      : active;

    if (rule.kind === 'hotspot_gib' && snap.metering.hotspotGiB >= rule.threshold) {
      fire = true;
      reason = `Hotspot reached ${snap.metering.hotspotGiB.toFixed(2)} GiB (threshold ${rule.threshold} GiB).`;
    } else if (rule.kind === 'progress_pct' && ruleTorrent && (ruleTorrent.progress * 100) >= rule.threshold) {
      fire = true;
      reason = `Torrent "${ruleTorrent.name}" reached ${(ruleTorrent.progress * 100).toFixed(1)}% (threshold ${rule.threshold}%).`;
    } else if (rule.kind === 'torrent_done' && ruleTorrent && ruleTorrent.progress >= 1) {
      fire = true;
      reason = `Torrent "${ruleTorrent.name}" reached 100%.`;
    } else if (
      rule.kind === 'file_done' &&
      snap.files?.length &&
      (!rule.torrentHash || (active && rule.torrentHash === active.hash))
    ) {
      const f = snap.files.find(x => x.shortName.toLowerCase().includes(rule.fileMatch.toLowerCase()));
      if (f && f.progress >= 1) {
        fire = true;
        reason = `File "${f.shortName}" reached 100%.`;
      }
    } else if (rule.kind === 'speed_below' && combinedMbps < rule.threshold && lowSpeedStreak >= 15) {
      fire = true;
      lowSpeedStreak = 0;
      reason = `Combined download stayed under ${rule.threshold} Mbit/s for 30s (${combinedMbps.toFixed(1)} Mbit/s).`;
    }

    if (fire) {
      const targetTorrent = ruleTorrent || active;
      rule.triggered = rule.kind !== 'speed_below'; // speed_below can re-arm
      changed = true;
      if (rule.action === 'pause_netmerge') {
        await runNetMerge(['off']).catch(() => {});
        pushLog('autopilot', `Rule fired: ${rule.label}`, `${reason} Paused net-merge dual-link.`);
      } else if (rule.action === 'pause_torrent' && targetTorrent) {
        await qbitPost('/api/v2/torrents/stop', { hashes: targetTorrent.hash }).catch(() => qbitPost('/api/v2/torrents/pause', { hashes: targetTorrent.hash }));
        pushLog('autopilot', `Rule fired: ${rule.label}`, `${reason} Paused torrent.`);
      } else if (rule.action === 'recover_swarm' && targetTorrent) {
        const res = await injectBestTrackers(targetTorrent.hash).catch(() => ({ added: 0 }));
        pushLog('autopilot', `Rule fired: ${rule.label}`, `${reason} Injected ${res.added} trackers and reannounced.`);
      }
    }
  }
  if (changed) await savePersistentState();
}

// Autonomous AI Autopilot loop (every 6 seconds)
async function runAutopilotTick() {
  await evaluateAutomationRules();
  if (!autopilotEnabled || !latestSnapshot || !latestSnapshot.qbitOnline) return;
  const { transfer, prefs, torrents, selectedHash: hash, peerTotals } = latestSnapshot;
  const active = torrents.find(t => t.hash === hash);
  if (!active) return;

  try {
    // 1. Lift Upload ACK Choke
    if (transfer.upLimit > 0 && transfer.upLimit < 450 * 1024 && transfer.dlSpeed > 0 && transfer.upSpeed >= transfer.upLimit * 0.85) {
      const nextLimit = 3000 * 1024;
      await qbitPost('/api/v2/app/setPreferences', { json: { up_limit: nextLimit } });
      pushLog('autopilot', 'Lifted upload ACK choke', `Upload hit ${(transfer.upSpeed / 1024).toFixed(0)} KiB/s against ${(transfer.upLimit / 1024).toFixed(0)} KiB/s cap. Raised to 3000 KiB/s.`);
      return;
    }

    // 2. Scale Per-Torrent Connection Slots
    if (peerTotals.connected >= prefs.maxConnecPerTorrent * 0.9 && prefs.maxConnecPerTorrent < 450) {
      const nextPerTorrent = Math.min(450, prefs.maxConnecPerTorrent + 100);
      const nextGlobal = Math.max(prefs.maxConnec, nextPerTorrent * 3);
      await qbitPost('/api/v2/app/setPreferences', {
        json: { max_connec_per_torrent: nextPerTorrent, max_connec: nextGlobal }
      });
      pushLog('autopilot', 'Expanded swarm slot ceiling', `Connected peers (${peerTotals.connected}) hit 90% of ${prefs.maxConnecPerTorrent}. Raised to ${nextPerTorrent}.`);
      return;
    }

    // 3. Dead-Peer Slot Recycler (Rank #1)
    if (
      active.state === 'downloading' &&
      peerTotals.connected >= prefs.maxConnecPerTorrent * 0.78 &&
      peerTotals.stalled60s >= 140 &&
      Date.now() - lastRecycleMs > 180000
    ) {
      await recycleStalledPeers(active.hash, prefs.maxConnecPerTorrent);
      pushLog(
        'autopilot',
        `Recycled ${peerTotals.stalled60s} idle 0-byte peer slots`,
        `Shed stalled 60s+ connections so fresh unchoked seeds can claim slots.`
      );
      return;
    }

    // 4. Stalled Swarm Reannounce
    if (active.state === 'downloading' && peerTotals.activeDl < 3 && active.totalSeeds > 30) {
      stallCounter++;
      if (stallCounter >= 3) {
        stallCounter = 0;
        await qbitPost('/api/v2/torrents/reannounce', { hashes: active.hash });
        pushLog('autopilot', 'Triggered tracker reannounce', `Only ${peerTotals.activeDl} peers sending blocks out of ${active.totalSeeds} seeds.`);
      }
    } else {
      stallCounter = 0;
    }
  } catch (err) {
    pushLog('error', 'Autopilot adjustment error', err.message);
  }
}

function parseRateToBytesPerSec(numStr, unitStr = '') {
  const val = Number(numStr);
  if (!Number.isFinite(val) || val < 0) return null;
  const u = unitStr.toLowerCase();
  if (u.includes('mbit') || u === 'mbps') return Math.round((val * 1e6) / 8);
  if (u.includes('kbit') || u === 'kbps') return Math.round((val * 1e3) / 8);
  if (u.includes('mb') || u.includes('mib')) return Math.round(val * 1024 * 1024);
  return Math.round(val * 1024);
}

function buildDiagnosticAnswer(snap, question) {
  const active = snap.torrents?.find(t => t.hash === snap.selectedHash);
  const eth = snap.netMerge?.adapters?.find(a => a.lane === 'ethernet');
  const hot = snap.netMerge?.adapters?.find(a => a.lane === 'hotspot');
  const qbitDlMbps = ((snap.transfer?.dlSpeed || 0) * 8) / 1e6;
  const qbitUpMbps = ((snap.transfer?.upSpeed || 0) * 8) / 1e6;
  const dualActive = Boolean(snap.netMerge?.dualLinkActive);
  const totalMbps = (eth || hot) ? ((eth?.downMbps || 0) + (hot?.downMbps || 0)) : qbitDlMbps;
  const idleRatio = snap.peerTotals.connected > 0
    ? Math.round(((snap.peerTotals.connected - snap.peerTotals.activeDl) / snap.peerTotals.connected) * 100)
    : 0;
  const topRegions = (snap.topCountries || [])
    .slice(0, 4)
    .map(c => `${c.code} (${((c.dlSpeed * 8) / 1e6).toFixed(1)} Mbps / ${c.count} peers)`)
    .join(', ') || 'GeoIP warming up';

  if (/\b(safe|virus|exe|setup|security|hash|sha)\b/i.test(question)) {
    const bins = (snap.securityFindings || []).map(f =>
      `${f.fileName}: ${f.sigStatus || 'pending'} ${f.sha256 ? `[SHA256 ${f.sha256.slice(0, 12)}…]` : ''}`
    ).join(' | ');
    return pushLog('security', 'Executable safety analysis', bins || 'No executables flagged in active payload.');
  }

  if (/\b(country|countries|where|region|geo)\b/i.test(question)) {
    return pushLog('command', 'Swarm geographic breakdown', `Top contributors right now: ${topRegions}. (${snap.peerTotals.geoResolved}/${snap.peerTotals.connected} peers geo-mapped).`);
  }

  const linkSummary = dualActive
    ? `Combined ${totalMbps.toFixed(1)} Mbit/s (Ethernet ${(eth?.downMbps || 0).toFixed(1)} + Hotspot ${(hot?.downMbps || 0).toFixed(1)} Mbit/s, Hotspot used ${snap.metering.hotspotGiB.toFixed(2)} GiB)`
    : `Single-link ${snap.netMerge?.primaryLink?.name || 'Ethernet'} ${qbitDlMbps.toFixed(1)} Mbit/s down, ${qbitUpMbps.toFixed(1)} Mbit/s up`;

  return pushLog(
    'command',
    'Live swarm diagnostic',
    `${linkSummary}. ${snap.peerTotals.activeDl}/${snap.peerTotals.connected} peers sending (${idleRatio}% idle, ${snap.peerTotals.stalled60s} stalled >60s). Top regions: ${topRegions}.${active ? ` Progress ${(active.progress * 100).toFixed(2)}%.` : ''}`
  );
}

async function executeNaturalCommand(rawText) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  if (!text) throw new Error('Empty command');

  const snap = latestSnapshot || await collectSnapshot();
  const active = snap.torrents?.find(t => t.hash === snap.selectedHash) || snap.torrents?.[0];

  // 0. Direct magnet URI intake pasted into command bar!
  if (text.startsWith('magnet:?')) {
    await qbitPost('/api/v2/torrents/add', { urls: text });
    return pushLog('command', 'Added magnet transfer', `Queued magnet link into qBittorrent (${text.slice(0, 56)}…).`);
  }

  // 1. Conditional Automation Rules ("when ...", "if ...", "pause hotspot at 8 gb")
  if (/\b(when|if|after)\b/.test(lower) || (/\bhotspot\b/.test(lower) && /\b(at|cap|quota)\b/.test(lower) && /\b(gb|gib)\b/.test(lower))) {
    const gibMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:gb|gib)/);
    if (/\b(hotspot|wifi|mobile)\b/.test(lower) && gibMatch) {
      if (!NET_MERGE_BIN) throw new Error('net-merge is unavailable');
      const val = Number(gibMatch[1]);
      hotspotCapGiB = val;
      hotspotCapTriggered = false;
      await savePersistentState();
      return pushLog('autopilot', `Armed Hotspot data cap: ${val} GiB`, `net-merge will automatically pause mobile data once Hotspot usage reaches ${val} GiB (currently ${snap.metering.hotspotGiB.toFixed(2)} GiB).`);
    }

    const fileMatch = (snap.files || []).find(f => lower.includes(f.shortName.toLowerCase()));
    if (fileMatch && /\b(finish(?:es)?|done|complete(?:s)?|100)\b/.test(lower)) {
      const pauseTorrent = /\bpause\s+torrent\b/.test(lower);
      if (!pauseTorrent && !NET_MERGE_BIN) throw new Error('net-merge is unavailable');
      const rule = {
        id: `rule-${Date.now()}`,
        kind: 'file_done',
        torrentHash: active?.hash || selectedHash || '',
        fileMatch: fileMatch.shortName,
        action: pauseTorrent ? 'pause_torrent' : 'pause_netmerge',
        label: `When ${fileMatch.shortName} hits 100% -> ${pauseTorrent ? 'pause torrent' : 'pause hotspot'}`,
        triggered: false
      };
      automationRules.push(rule);
      await savePersistentState();
      return pushLog('autopilot', 'Armed file-completion trigger', rule.label);
    }

    if (/\b(torrent|download)\b/.test(lower) && /\b(finish(?:es)?|done|complete(?:s)?)\b/.test(lower)) {
      const wantHotspot = /\b(hotspot|bonding|merge)\b/.test(lower) && Boolean(snap.netMerge?.dualLinkAvailable || snap.netMerge?.active);
      const rule = {
        id: `rule-${Date.now()}`,
        kind: 'torrent_done',
        torrentHash: active?.hash || selectedHash || '',
        action: wantHotspot ? 'pause_netmerge' : 'pause_torrent',
        label: wantHotspot
          ? 'When torrent hits 100% -> pause dual-link hotspot'
          : 'When torrent hits 100% -> pause torrent seeding',
        triggered: false
      };
      automationRules.push(rule);
      await savePersistentState();
      return pushLog('autopilot', 'Armed completion trigger', rule.label);
    }

    const speedUnder = lower.match(/(?:under|below|<)\s*(\d+(?:\.\d+)?)\s*(?:mbps|mbit)/);
    if (speedUnder) {
      const thresh = Number(speedUnder[1]);
      const rule = {
        id: `rule-${Date.now()}`,
        kind: 'speed_below',
        torrentHash: active?.hash || selectedHash || '',
        threshold: thresh,
        action: 'recover_swarm',
        label: `If speed < ${thresh} Mbit/s for 30s -> inject trackers & reannounce`,
        triggered: false
      };
      automationRules.push(rule);
      await savePersistentState();
      return pushLog('autopilot', 'Armed low-speed recovery trigger', rule.label);
    }

    const pctMatch = lower.match(/(\d+(?:\.\d+)?)\s*%/);
    if (pctMatch && /\bpause\b/.test(lower)) {
      const thresh = Number(pctMatch[1]);
      const pauseHotspot = /\b(hotspot|bonding|merge)\b/.test(lower);
      if (pauseHotspot && !NET_MERGE_BIN) throw new Error('net-merge is unavailable');
      const rule = {
        id: `rule-${Date.now()}`,
        kind: 'progress_pct',
        torrentHash: active?.hash || selectedHash || '',
        threshold: thresh,
        action: pauseHotspot ? 'pause_netmerge' : 'pause_torrent',
        label: `At ${thresh}% completion -> ${pauseHotspot ? 'pause hotspot' : 'pause torrent'}`,
        triggered: false
      };
      automationRules.push(rule);
      await savePersistentState();
      return pushLog('autopilot', 'Armed progress trigger', rule.label);
    }
  }

  // 2. Reset Hotspot data meter
  if (/\breset\b/.test(lower) && /\b(meter|data|hotspot|gib|usage)\b/.test(lower)) {
    hotspotSessionBytes = 0;
    ethSessionBytes = 0;
    hotspotCapTriggered = false;
    await savePersistentState();
    return pushLog('command', 'Reset session data meter', 'Cleared cumulative Ethernet and Hotspot byte counters to 0.00 GiB.');
  }

  // 3. Tracker injection & multi-source public list sync (Rank #1)
  if (/\b(tracker|trackers|newtrackon|ngosang|xiu2|mrgusux|torrenttrackerslist)\b/.test(lower)) {
    if (!active) return pushLog('error', 'Tracker sync', 'No active torrent.');
    let src = selectedTrackerSource || 'curated_bundle';
    if (/\bnewtrackon\b/.test(lower)) src = 'newtrackon_stable';
    else if (/\bxiu2\b/.test(lower)) {
      src = /\bno-?http\b/.test(lower) ? 'xiu2_nohttp' : /\ball\b/.test(lower) ? 'xiu2_all' : 'xiu2_best';
    } else if (/\bmrgusux|automatic-?trackers\b/.test(lower)) {
      src = /\ball|full\b/.test(lower) ? 'mrgusux_all' : 'mrgusux_udp';
    } else if (/\btorrenttrackerslist|ttl\b/.test(lower)) {
      src = /\ball\b/.test(lower) ? 'ttl_all' : 'ttl_best';
    } else if (/\bngosang\b/.test(lower)) {
      src = /\ball\b/.test(lower) ? 'ngosang_all' : 'ngosang_best';
    } else if (/\b(all\s+(lists?|feeds?|sources?|providers?)|deep\s+sweep)\b/.test(lower)) {
      src = 'all_active';
    } else if (/\bcurated\b/.test(lower)) {
      src = 'curated_bundle';
    }
    const proto = /\bno-?http\b/.test(lower) ? 'nohttp' : /\budp\s+only\b/.test(lower) ? 'udp' : 'all';
    const res = await pullPublicTrackers(active.hash, src, { protocol: proto });
    return pushLog(
      'command',
      `Pulled ${res.sourceLabel}: +${res.added} new trackers`,
      `Fetched ${res.totalCandidates} unique (${res.feedsSucceeded}/${res.feedsTotal} feeds, ${res.alreadyPresent} already on torrent) and forced reannounce.`
    );
  }

  if (/\b(recycle|prune|flush|dead|stalled)\b/.test(lower) && /\b(peer|peers|slot|slots)\b/.test(lower)) {
    if (!active) return pushLog('error', 'Slot recycler', 'No active torrent.');
    await recycleStalledPeers(active.hash, snap.prefs?.maxConnecPerTorrent);
    return pushLog('command', 'Recycled stalled peer slots', `Flushed idle 0-byte connections (${snap.peerTotals.stalled60s} were stalled >60s) and reannounced.`);
  }

  // 4. Diagnostic Q&A ("why...", "diagnose", "status", "report", "which country...")
  if (/^(why|how|what|which)\b/.test(lower) || /\b(diagnos|report|status|explain)\b/.test(lower)) {
    return buildDiagnosticAnswer(snap, text);
  }

  // 5. Security / SHA-256 / .bat inspection
  if (/\b(audit|security|inspect|bat|script|malware|safe|sha|hash)\b/.test(lower)) {
    if (!active) return pushLog('command', 'Security audit', 'No active torrent loaded.');
    const findings = snap.securityFindings || [];
    if (!findings.length) {
      return pushLog('security', 'Security audit clean', `Scanned ${snap.files.length} files: zero executables or scripts flagged.`);
    }
    const summary = findings.map(f => {
      const sig = f.sigStatus ? ` [${f.sigStatus}]` : '';
      const sha = f.sha256 ? ` SHA256:${f.sha256.slice(0, 16)}…` : '';
      const txt = f.preview ? ` Script: "${f.preview.replace(/\r?\n/g, ' / ')}"` : '';
      return `${f.fileName}${sig}${sha}: ${f.verdict}${txt}`;
    }).join(' // ');
    return pushLog('security', `Cryptographic audit (${findings.length} files)`, summary);
  }

  // 6. Maximize / boost speed + trackers combo
  if (/\b(boost|max(imize)?|full\s+speed|turbo|optimize)\b/.test(lower)) {
    await qbitPost('/api/v2/app/setPreferences', {
      json: {
        up_limit: 0,
        dl_limit: 0,
        max_connec: 1200,
        max_connec_per_torrent: 400,
        resolve_peer_countries: true
      }
    });
    const canBond = Boolean(snap.netMerge?.dualLinkAvailable);
    if (canBond) {
      await runNetMerge(['on']).catch(() => {});
    }
    let trackerMsg = '';
    if (active) {
      const tr = await injectBestTrackers(active.hash).catch(() => ({ added: 0 }));
      trackerMsg = ` Injected ${tr.added} new healthy trackers and reannounced.`;
    }
    return pushLog(
      'command',
      canBond ? 'Applied full dual-link + tracker boost' : 'Applied single-link + tracker boost',
      `Uncapped rates, scaled slots to 400/torrent (1200 global)${canBond ? ', activated net-merge' : ` on ${snap.netMerge?.primaryLink?.name || 'Ethernet'}`}.${trackerMsg}`
    );
  }

  // 7. Hotspot speed limit
  if (/\b(hotspot|wifi|wi-fi|phone)\b/.test(lower) && /\b(cap|limit|unlimit|uncap)\b/.test(lower)) {
    if (/\b(unlimit|uncap|0|off|remove)\b/.test(lower)) {
      await runNetMerge(['limit', 'Wi-Fi', 'unlimited']);
      return pushLog('command', 'Removed hotspot bandwidth cap', 'Set net-merge Wi-Fi hotspot rate limit to unlimited.');
    }
    const m = lower.match(/(\d+(?:\.\d+)?)/);
    const mbps = m ? Number(m[1]) : 20;
    await runNetMerge(['limit', 'Wi-Fi', String(mbps)]);
    return pushLog('command', `Capped Wi-Fi hotspot to ${mbps} Mbit/s`, `Executed: net-merge limit "Wi-Fi" ${mbps}.`);
  }

  // 8. Toggle net-merge
  if (/\b(bonding|net-?merge|merge)\b/.test(lower) && /\b(on|off|pause|resume|enable|disable|start|stop)\b/.test(lower)) {
    const turnOff = /\b(off|pause|disable|stop)\b/.test(lower);
    await runNetMerge([turnOff ? 'off' : 'on']);
    return pushLog('command', `net-merge turned ${turnOff ? 'OFF' : 'ON'}`, `Multi-adapter merging is now ${turnOff ? 'paused' : 'active'}.`);
  }

  // 9. Upload / Download rate limits
  if (/\b(upload|up)\b/.test(lower) && /\b(uncap|unlimit|remove|0|infinite)\b/.test(lower)) {
    await qbitPost('/api/v2/app/setPreferences', { json: { up_limit: 0 } });
    return pushLog('command', 'Uncapped global upload', 'Set qBittorrent global upload limit to unlimited.');
  }
  if (/\b(download|down)\b/.test(lower) && /\b(uncap|unlimit|remove|0|infinite)\b/.test(lower)) {
    await qbitPost('/api/v2/app/setPreferences', { json: { dl_limit: 0 } });
    return pushLog('command', 'Uncapped global download', 'Set qBittorrent global download limit to unlimited.');
  }
  if (/\b(cap|limit)\b/.test(lower) && /\b(upload|up|download|down)\b/.test(lower)) {
    const isUp = /\b(upload|up)\b/.test(lower);
    const m = lower.match(/(\d+(?:\.\d+)?)\s*(mbps|mbit\/s|mbit|mb\/s|mib\/s|mib|mb|kib\/s|kib|kb\/s|kbps)?/);
    if (m) {
      const bytes = parseRateToBytesPerSec(m[1], m[2] || 'kib');
      await qbitPost('/api/v2/app/setPreferences', {
        json: isUp ? { up_limit: bytes } : { dl_limit: bytes }
      });
      return pushLog('command', `Updated ${isUp ? 'upload' : 'download'} limit`, `Set limit to ${(bytes / 1024).toFixed(0)} KiB/s (${((bytes * 8) / 1e6).toFixed(1)} Mbit/s).`);
    }
  }

  // 10. Interface binding
  if (/\b(interface|bind)\b/.test(lower)) {
    const ifList = snap.interfaces?.length ? snap.interfaces : await qbitGet('/api/v2/app/networkInterfaceList');
    if (/\bany\b/.test(lower)) {
      await qbitPost('/api/v2/app/setPreferences', {
        json: { current_network_interface: '', current_interface_name: '' }
      });
      return pushLog('command', 'Bound qBittorrent to Any interface', 'Enabled direct inbound UPnP/IPv6 sockets alongside net-merge.');
    }
    const target = ifList.find(i => lower.includes(i.name.toLowerCase()));
    if (target) {
      await qbitPost('/api/v2/app/setPreferences', {
        json: { current_network_interface: target.value, current_interface_name: target.name }
      });
      return pushLog('command', `Bound qBittorrent to ${target.name}`, `All torrent sockets now route via ${target.name}.`);
    }
  }

  // 11. Protocol / Sequential / Small files / Pause / Resume / Reannounce
  if (/\b(tcp|utp)\b/.test(lower)) {
    let proto = 0, label = 'TCP and uTP';
    if (/\btcp\s+only\b/.test(lower) || (lower.includes('tcp') && !lower.includes('utp'))) {
      proto = 1; label = 'TCP only';
    } else if (/\butp\s+only\b/.test(lower)) {
      proto = 2; label = 'uTP only';
    }
    await qbitPost('/api/v2/app/setPreferences', { json: { bittorrent_protocol: proto } });
    return pushLog('command', `Peer protocol: ${label}`, `Updated bittorrent_protocol to ${label}.`);
  }
  if (/\bsequential\b/.test(lower) && active) {
    await qbitPost('/api/v2/torrents/toggleSequentialDownload', { hashes: active.hash });
    return pushLog('command', 'Toggled sequential piece order', `Sequential mode flipped on "${active.name}".`);
  }
  if (/\bsmall\s+files?\b/.test(lower) && active) {
    const small = (snap.files || []).filter(f => f.size < 1024 * 1024 * 1024 && !/\.(bat|cmd|ps1|vbs)$/i.test(f.shortName));
    if (small.length > 0) {
      await qbitPost('/api/v2/torrents/filePrio', {
        hash: active.hash,
        id: small.map(f => f.index).join('|'),
        priority: 6
      });
      return pushLog('command', `Prioritized ${small.length} small file(s)`, 'Set High priority on files under 1 GiB.');
    }
  }
  if (/\breannounce\b/.test(lower) && active) {
    await qbitPost('/api/v2/torrents/reannounce', { hashes: active.hash });
    return pushLog('command', 'Forced tracker reannounce', `Requested fresh peer lists for "${active.name}".`);
  }
  if (/\bpause\b/.test(lower) && active) {
    await qbitPost('/api/v2/torrents/stop', { hashes: active.hash }).catch(() => qbitPost('/api/v2/torrents/pause', { hashes: active.hash }));
    return pushLog('command', 'Paused torrent', `Paused "${active.name}".`);
  }
  if (/\bresume\b/.test(lower) && active) {
    await qbitPost('/api/v2/torrents/start', { hashes: active.hash }).catch(() => qbitPost('/api/v2/torrents/resume', { hashes: active.hash }));
    return pushLog('command', 'Resumed torrent', `Resumed "${active.name}".`);
  }

  return buildDiagnosticAnswer(snap, text);
}

// Adaptive SSE Broadcast + Idle Backoff + Persistence Loops
const sseClients = new Map(); // res -> { lastPiecesSeq }
let lastClientActivityMs = Date.now();

function broadcastSnapshotToSse(snap) {
  if (sseClients.size === 0 || !snap) return;
  const curSeq = snap.pieces?.seq || 0;
  let fullFrame = null;
  let slimFrame = null;

  for (const [clientRes, meta] of sseClients.entries()) {
    try {
      if (meta.lastPiecesSeq !== curSeq) {
        if (!fullFrame) fullFrame = `data: ${JSON.stringify(snap)}\n\n`;
        clientRes.write(fullFrame);
        meta.lastPiecesSeq = curSeq;
      } else {
        if (!slimFrame) {
          const slimSnap = {
            ...snap,
            pieces: {
              seq: curSeq,
              total: snap.pieces?.total || 0,
              counts: snap.pieces?.counts || { missing: 0, active: 0, done: 0 }
            }
          };
          slimFrame = `data: ${JSON.stringify(slimSnap)}\n\n`;
        }
        clientRes.write(slimFrame);
      }
    } catch {
      sseClients.delete(clientRes);
    }
  }
}

async function runTelemetryLoop() {
  const snap = await collectSnapshot({ recordHistory: true });
  broadcastSnapshotToSse(snap);
  const isActive = sseClients.size > 0 || (Date.now() - lastClientActivityMs < 15000);
  setTimeout(runTelemetryLoop, isActive ? 1000 : 5000);
}

setInterval(runAutopilotTick, 6000);
setInterval(savePersistentState, 10000);

function readBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        req.destroy();
        reject(new Error('Payload too large'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });

    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

function acceptsGzip(req) {
  return /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
}

async function sendJson(req, res, code, obj) {
  const buf = Buffer.from(JSON.stringify(obj), 'utf8');
  if (buf.length > 1024 && acceptsGzip(req)) {
    const gz = await gzipAsync(buf);
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      Vary: 'Accept-Encoding',
      'Cache-Control': 'no-store'
    });
    return res.end(gz);
  }
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(buf);
}

const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.webmanifest', '.svg']);

const server = http.createServer(async (req, res) => {
  // Only honour X-Forwarded-For when the direct peer (the proxy) is itself allowed, and use the
  // right-most entry: that is the address the proxy appended. Left-most entries are client-controlled.
  const peerIp = req.socket.remoteAddress;
  const forwardedIp = TRUST_PROXY && isAllowedClientIp(peerIp)
    ? String(req.headers['x-forwarded-for'] || '').split(',').map(part => part.trim()).filter(Boolean).pop()
    : undefined;
  if (!isAllowedClientIp(forwardedIp ?? peerIp)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden: Client IP is outside the allowed networks.');
  }

  if (!isAllowedHostHeader(req.headers.host || '')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden: Invalid Host header.');
  }

  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(req, res, 200, { ok: true });
  }

  if (COCKPIT_TOKEN) {
    const page = url.pathname.replace(/\/+$/, '') || '/';
    if (req.method === 'GET' && (page === '/' || page === '/mobile') && url.searchParams.has('token')) {
      const headers = { Location: page, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
      if (matchesCockpitToken(url.searchParams.get('token'))) {
        const secure = TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https';
        headers['Set-Cookie'] = `cockpit_token=${encodeURIComponent(COCKPIT_TOKEN)}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
      }
      res.writeHead(303, headers);
      return res.end();
    }

    if ((url.pathname === '/api' || url.pathname.startsWith('/api/')) && !isAuthenticated(req)) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      return sendJson(req, res, 401, { ok: false, error: 'Access token required' });
    }
  }

  if (req.method === 'POST' && !isAllowedMutationRequest(req)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden: Cross-origin state mutation blocked.');
  }

  lastClientActivityMs = Date.now();

  if (req.method === 'GET' && url.pathname === '/api/pairing') {
    const mobilePath = COCKPIT_TOKEN ? `/mobile?token=${encodeURIComponent(COCKPIT_TOKEN)}` : '/mobile';
    return sendJson(req, res, 200, { mobilePath });
  }

  if (req.method === 'GET' && url.pathname === '/api/snapshot') {
    const snap = latestSnapshot || await collectSnapshot();
    return sendJson(req, res, 200, snap);
  }

  if (req.method === 'GET' && url.pathname === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': COCKPIT_TOKEN ? 'private, no-store, no-transform' : 'no-cache, no-transform',
      Connection: 'keep-alive'
    });
    let initSeq = 0;
    if (latestSnapshot) {
      res.write(`data: ${JSON.stringify(latestSnapshot)}\n\n`);
      initSeq = latestSnapshot.pieces?.seq || 0;
    }
    sseClients.set(res, { lastPiecesSeq: initSeq });
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/command') {
    try {
      const body = await readBody(req);
      const entry = await executeNaturalCommand(body.command);
      await collectSnapshot();
      return sendJson(req, res, 200, { ok: true, entry, snapshot: latestSnapshot });
    } catch (err) {
      return sendJson(req, res, 400, { ok: false, error: err.message });
    }
  }

  // Rank #6: Add Magnet or .torrent File Upload
  if (req.method === 'POST' && url.pathname === '/api/add-torrent') {
    try {
      const body = await readBody(req);
      if (body.magnet && String(body.magnet).startsWith('magnet:?')) {
        await qbitPost('/api/v2/torrents/add', { urls: String(body.magnet).trim() });
        pushLog('command', 'Added magnet transfer', String(body.magnet).slice(0, 64));
      } else if (body.fileBase64) {
        const buf = Buffer.from(body.fileBase64, 'base64');
        const fd = new FormData();
        fd.append('torrents', new Blob([buf], { type: 'application/x-bittorrent' }), body.fileName || 'upload.torrent');
        const r = await qbitFetch('/api/v2/torrents/add', {
          method: 'POST',
          body: fd,
          signal: AbortSignal.timeout(8000)
        });
        if (!r.ok) throw new Error(`qBittorrent rejected .torrent upload (HTTP ${r.status})`);
        pushLog('command', `Loaded ${body.fileName || 'torrent file'}`, `Queued ${(buf.length / 1024).toFixed(1)} KiB .torrent file into qBittorrent.`);
      } else {
        throw new Error('Provide a magnet:? URI or .torrent file');
      }
      await collectSnapshot();
      return sendJson(req, res, 200, { ok: true, snapshot: latestSnapshot });
    } catch (err) {
      return sendJson(req, res, 400, { ok: false, error: err.message });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/action') {
    try {
      const body = await readBody(req);
      const { type } = body;

      if (type === 'toggleAutopilot') {
        autopilotEnabled = Boolean(body.enabled);
        await savePersistentState();
        pushLog('autopilot', `Autopilot ${autopilotEnabled ? 'armed' : 'disarmed'}`, autopilotEnabled ? 'Monitoring ACK headroom, stalled slots, and rules.' : 'Manual mode.');
      } else if (type === 'setHotspotCap') {
        if (!NET_MERGE_BIN) throw new Error('net-merge is unavailable');
        hotspotCapGiB = Math.max(0, Number(body.capGiB || 0));
        hotspotCapTriggered = false;
        await savePersistentState();
        pushLog('autopilot', hotspotCapGiB > 0 ? `Hotspot data cap set to ${hotspotCapGiB} GiB` : 'Hotspot data cap set to Unlimited', 'Updated mobile FUP auto-cutoff threshold.');
      } else if (type === 'resetMeter') {
        ethSessionBytes = 0;
        hotspotSessionBytes = 0;
        hotspotCapTriggered = false;
        await savePersistentState();
        pushLog('command', 'Reset data meter', 'Session Hotspot and Ethernet GiB counters reset to zero.');
      } else if (type === 'injectTrackers' || type === 'pullPublicTrackers') {
        const hash = body.hash || selectedHash;
        const src = body.sourceId || selectedTrackerSource || 'curated_bundle';
        const r = await pullPublicTrackers(hash, src, {
          protocol: body.protocol || 'all',
          allTorrents: Boolean(body.allTorrents)
        });
        pushLog(
          'command',
          `Pulled ${r.sourceLabel}: +${r.added} new trackers`,
          `Fetched ${r.totalCandidates} unique trackers (${r.feedsSucceeded}/${r.feedsTotal} active feeds${
            r.protocol !== 'all' ? `, ${r.protocol.toUpperCase()} filter` : ''
          }) and forced reannounce.`
        );
      } else if (type === 'recyclePeers') {
        const hash = body.hash || selectedHash;
        await recycleStalledPeers(hash, latestSnapshot?.prefs?.maxConnecPerTorrent);
        pushLog('command', 'Recycled dead peer slots', 'Flushed 0-byte stalled peers and reannounced.');
      } else if (type === 'deleteRule') {
        automationRules = automationRules.filter(r => r.id !== body.ruleId);
        await savePersistentState();
      } else if (type === 'selectTorrent') {
        const nextHash = String(body.hash || '');
        if (nextHash && nextHash !== selectedHash) {
          peerIdleTicks.clear();
          stallCounter = 0;
        }
        selectedHash = nextHash;
      } else if (type === 'filePriority') {
        await qbitPost('/api/v2/torrents/filePrio', {
          hash: body.hash || selectedHash,
          id: String(body.fileIndex),
          priority: Number(body.priority)
        });
        pushLog('command', `File #${body.fileIndex} priority updated`, `Set priority=${body.priority}.`);
      } else if (type === 'setInterface') {
        await qbitPost('/api/v2/app/setPreferences', {
          json: {
            current_network_interface: body.interfaceId || '',
            current_interface_name: body.interfaceName || ''
          }
        });
        pushLog('command', `Bound interface: ${body.interfaceName || 'Any interface'}`, 'Updated qBittorrent network binding.');
      } else if (type === 'toggleNetMerge') {
        if (!NET_MERGE_BIN) throw new Error('net-merge is unavailable');
        const adapters = await getDetectedNetMergeAdapters();
        if (body.enable && adapters.length < 2) {
          pushLog(
            'error',
            'Second network link not detected',
            `Only ${adapters[0]?.name || '1 adapter'} is currently connected. Connect Wi-Fi or USB hotspot first to enable dual-link bonding.`
          );
        } else {
          await runNetMerge([body.enable ? 'on' : 'off']);
          pushLog('command', `net-merge ${body.enable ? 'enabled' : 'paused'}`, 'Toggled multi-link merging.');
        }
      } else if (type === 'torrentControl') {
        const hash = body.hash || selectedHash;
        if (body.op === 'pause') {
          await qbitPost('/api/v2/torrents/stop', { hashes: hash }).catch(() => qbitPost('/api/v2/torrents/pause', { hashes: hash }));
          pushLog('command', 'Torrent paused', `Hash ${hash.slice(0, 8)}`);
        } else if (body.op === 'resume') {
          await qbitPost('/api/v2/torrents/start', { hashes: hash }).catch(() => qbitPost('/api/v2/torrents/resume', { hashes: hash }));
          pushLog('command', 'Torrent resumed', `Hash ${hash.slice(0, 8)}`);
        } else if (body.op === 'reannounce') {
          await qbitPost('/api/v2/torrents/reannounce', { hashes: hash });
          pushLog('command', 'Tracker reannounce sent', `Hash ${hash.slice(0, 8)}`);
        } else if (body.op === 'recheck') {
          await qbitPost('/api/v2/torrents/recheck', { hashes: hash });
          pushLog('command', 'Forced SHA-1 piece recheck', `Queued integrity verification on hash ${hash.slice(0, 8)}.`);
        }
      } else if (type === 'banPeer') {
        const peerStr = String(body.peer || '').trim();
        if (!peerStr) throw new Error('Missing peer ip:port');
        await qbitPost('/api/v2/transfer/banPeers', { peers: peerStr });
        pushLog('security', `Banned peer ${peerStr}`, 'Added peer endpoint to qBittorrent session blocklist.');
      } else if (type === 'addPeer') {
        const hash = body.hash || selectedHash;
        const peerStr = String(body.peer || '').trim();
        if (!peerStr) throw new Error('Provide ip:port');
        await qbitPost('/api/v2/torrents/addPeers', { hashes: hash, peers: peerStr });
        pushLog('command', `Dialed peer ${peerStr}`, 'Queued direct peer handshake on active transfer.');
      } else if (type === 'addTracker') {
        const hash = body.hash || selectedHash;
        const trUrl = String(body.url || '').trim();
        if (!/^(udp|http|https):\/\//i.test(trUrl)) throw new Error('Provide a valid udp:// or http(s):// tracker URL');
        await qbitPost('/api/v2/torrents/addTrackers', { hash, urls: trUrl });
        await qbitPost('/api/v2/torrents/reannounce', { hashes: hash }).catch(() => {});
        cachedTrackers.ts = 0;
        pushLog('command', 'Added custom tracker', trUrl);
      }

      await collectSnapshot();
      return sendJson(req, res, 200, { ok: true, snapshot: latestSnapshot });
    } catch (err) {
      return sendJson(req, res, 400, { ok: false, error: err.message });
    }
  }

  // Static assets from Vite production build (dist/) with SPA fallback for / and /mobile
  const distRoot = path.resolve(__dirname, 'dist');
  let decodedPathname = '';
  try {
    decodedPathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad Request');
  }
  if (decodedPathname.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad Request');
  }

  const cleanPath = decodedPathname.replace(/\/+$/, '') || '/';
  const isSpaRoute = cleanPath === '/' || cleanPath === '/mobile';
  const relPath = isSpaRoute ? 'index.html' : cleanPath.replace(/^[/\\]+/, '');
  const safePath = path.resolve(distRoot, relPath);
  if (safePath !== distRoot && !safePath.startsWith(distRoot + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }
  try {
    const content = await fs.readFile(safePath);
    const ext = path.extname(safePath).toLowerCase();
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    };
    if (COCKPIT_TOKEN && ext === '.html') headers['Referrer-Policy'] = 'no-referrer';
    if (content.length > 1024 && COMPRESSIBLE_EXTS.has(ext) && acceptsGzip(req)) {
      const gz = await gzipAsync(content);
      headers['Content-Encoding'] = 'gzip';
      headers.Vary = 'Accept-Encoding';
      res.writeHead(200, headers);
      return res.end(gz);
    }
    res.writeHead(200, headers);
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found (run npm run build first)');
  }
});

await fs.mkdir(DATA_DIR, { recursive: true });
await loadPersistentState();
await ensureGeoIpEnabled();
pushLog('system', 'Swarm Cockpit v3 online', 'GeoIP compass sectors, native Hotspot GiB guard, live tracker injector, SHA-256/Authenticode + MD5 verifier, and Tailscale phone bridge armed.');
await collectSnapshot({ recordHistory: true });
setTimeout(runTelemetryLoop, 1000);

// Listen on 0.0.0.0 with strict localhost + private LAN/Hotspot + Tailscale IP & Host/Origin guard
server.listen(PORT, '0.0.0.0', () => {
  if (!COCKPIT_TOKEN) console.warn('Swarm Cockpit is listening on all interfaces without COCKPIT_TOKEN.');
  const eps = getCompanionEndpoints().map(e => `${e.label}: ${e.url}`).join(' | ');
  console.log(`Swarm Cockpit v3 running on http://127.0.0.1:${PORT}${eps ? ` (${eps})` : ''}`);
  if (DEMO) console.log('Demo mode: showing synthetic data from a built-in fake qBittorrent. Nothing touches a real client.');
});
