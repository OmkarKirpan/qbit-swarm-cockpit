// Built-in demo qBittorrent for `qbit-swarm-cockpit --demo` (or DEMO=1).
// Serves the slice of the qBittorrent WebUI API the cockpit uses, with synthetic data:
// one Debian DVD torrent, ~118 peers on reserved documentation IPs (RFC 5737), and
// trackers. Progress loops so the dashboard never goes still. Mutations are accepted;
// pause/resume change what the demo reports, everything else is a no-op.
import http from 'node:http';

const GiB = 1024 ** 3;
const HASH = 'd1a5b7c3e9f20b4a6c8e0d2f4a6b8c0e2d4f6a8b';
const PIECE = 4 * 1024 * 1024;
const FILES = [
  { name: 'debian-13.2.0-amd64-DVD/debian-13.2.0-amd64-DVD-1.iso', size: 4.4 * GiB },
  { name: 'debian-13.2.0-amd64-DVD/debian-13.2.0-amd64-DVD-2.iso', size: 4.7 * GiB },
  { name: 'debian-13.2.0-amd64-DVD/debian-13.2.0-amd64-DVD-3.iso', size: 4.6 * GiB },
  { name: 'debian-13.2.0-amd64-DVD/SHA256SUMS', size: 512 },
  { name: 'debian-13.2.0-amd64-DVD/README.txt', size: 2048 }
].map(f => ({ ...f, size: Math.round(f.size) }));
const TOTAL = FILES.reduce((s, f) => s + f.size, 0);
const NPIECES = Math.ceil(TOTAL / PIECE);

// Progress runs from START to END over LOOP_SECONDS, then starts again.
const START = 0.35;
const END = 0.985;
const LOOP_SECONDS = 15 * 60;

const COUNTRIES = [
  ['DE', 'Germany', 18], ['US', 'United States', 16], ['NL', 'Netherlands', 10], ['FR', 'France', 9],
  ['JP', 'Japan', 7], ['BR', 'Brazil', 6], ['IN', 'India', 8], ['GB', 'United Kingdom', 7],
  ['CA', 'Canada', 5], ['AU', 'Australia', 4], ['SE', 'Sweden', 4], ['PL', 'Poland', 4],
  ['KR', 'South Korea', 3], ['SG', 'Singapore', 3], ['ZA', 'South Africa', 2], ['AR', 'Argentina', 2],
  ['ES', 'Spain', 3], ['IT', 'Italy', 3], ['FI', 'Finland', 2], ['CZ', 'Czechia', 2]
];
const CLIENTS = ['qBittorrent/5.1.2', 'Transmission 4.0.6', 'Deluge 2.1.1', 'libtorrent/2.0.11', 'rTorrent 0.10.0', 'BiglyBT 3.8.0.2'];
const NETS = ['192.0.2.', '198.51.100.', '203.0.113.'];

export async function startDemoQbit({ savePath = '/downloads/linux-isos' } = {}) {
  let seed = 42; // deterministic, so every demo looks the same
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const pieceOrder = Array.from({ length: NPIECES }, (_, i) => i).sort(() => rnd() - 0.5);
  const started = Date.now();
  let paused = false;
  let pausedAt = 0;
  let pausedTotalMs = 0;

  const peers = [];
  let n = 0;
  for (const [code, country, count] of COUNTRIES) {
    for (let i = 0; i < count; i++, n++) {
      peers.push({
        ip: `${NETS[n % 3]}${(n * 7) % 254 + 1}`,
        port: 6881 + Math.floor(rnd() * 50000),
        country_code: code.toLowerCase(),
        country,
        client: CLIENTS[Math.floor(rnd() * CLIENTS.length)],
        connection: rnd() > 0.4 ? 'μTP' : 'BT',
        base: rnd() < 0.18 ? 0 : Math.round(20e3 + rnd() ** 2 * 900e3),
        progress: rnd()
      });
    }
  }

  const activeSeconds = () => (Date.now() - started - pausedTotalMs - (paused ? Date.now() - pausedAt : 0)) / 1000;
  const progressNow = () => START + ((activeSeconds() % LOOP_SECONDS) / LOOP_SECONDS) * (END - START);

  function peerMap() {
    const t = Date.now() / 1000;
    const out = {};
    for (const [i, p] of peers.entries()) {
      const dl = paused ? 0 : Math.round(p.base * (0.6 + 0.4 * Math.sin(t / 3 + i)));
      out[`${p.ip}:${p.port}`] = {
        ip: p.ip, port: p.port, country_code: p.country_code, country: p.country, client: p.client,
        connection: p.connection, dl_speed: dl, up_speed: Math.round(dl * 0.12),
        downloaded: Math.round(p.base * 900), uploaded: Math.round(p.base * 80),
        progress: p.progress, relevance: 1 - p.progress, flags: 'D X E P'
      };
    }
    return out;
  }
  const speed = () => Object.values(peerMap()).reduce((s, p) => s + p.dl_speed, 0);

  function pieceStates() {
    const done = Math.floor(NPIECES * progressNow());
    const states = new Array(NPIECES).fill(0);
    for (let i = 0; i < done; i++) states[pieceOrder[i]] = 2;
    if (!paused) for (let i = done; i < Math.min(NPIECES, done + 48); i++) states[pieceOrder[i]] = 1;
    return states;
  }

  function torrentInfo() {
    const p = progressNow();
    const dl = speed();
    return [{
      hash: HASH, name: 'debian-13.2.0-amd64-DVD', size: TOTAL, total_size: TOTAL, progress: p,
      amount_left: Math.round(TOTAL * (1 - p)), downloaded: Math.round(TOTAL * p),
      dlspeed: dl, upspeed: Math.round(dl * 0.12),
      eta: paused ? 8640000 : Math.round((TOTAL * (1 - p)) / Math.max(1, dl)),
      state: paused ? 'stoppedDL' : 'downloading', num_seeds: paused ? 0 : 74, num_complete: 812,
      num_leechs: paused ? 0 : 46, num_incomplete: 233, ratio: 0.08, save_path: savePath, content_path: savePath,
      added_on: Math.floor(started / 1000) - 3600, category: 'linux-isos', tags: '', seq_dl: false, priority: 1,
      piece_size: PIECE, pieces_num: NPIECES, magnet_uri: `magnet:?xt=urn:btih:${HASH}`
    }];
  }

  function files() {
    const p = progressNow();
    let offset = 0;
    return FILES.map((f, index) => {
      const first = Math.floor(offset / PIECE);
      offset += f.size;
      const last = Math.max(first, Math.ceil(offset / PIECE) - 1);
      const fp = index >= 3 ? 1 : Math.min(1, p * (1.25 - index * 0.22));
      return { index, name: f.name, size: f.size, progress: fp, priority: index === 2 ? 6 : 1, piece_range: [first, last], availability: 1 };
    });
  }

  const trackers = [
    { url: '** [DHT] **', status: 2, tier: -1, num_seeds: 0, num_peers: 61, num_leeches: 0, msg: '' },
    { url: '** [PeX] **', status: 2, tier: -1, num_seeds: 0, num_peers: 38, num_leeches: 0, msg: '' },
    { url: '** [LSD] **', status: 2, tier: -1, num_seeds: 0, num_peers: 0, num_leeches: 0, msg: '' },
    { url: 'http://bttracker.debian.org:6969/announce', status: 2, tier: 0, num_seeds: 812, num_peers: 233, num_leeches: 233, msg: '' },
    { url: 'udp://tracker.opentrackr.org:1337/announce', status: 2, tier: 1, num_seeds: 640, num_peers: 190, num_leeches: 190, msg: '' },
    { url: 'udp://open.demonii.com:1337/announce', status: 4, tier: 2, num_seeds: 0, num_peers: 0, num_leeches: 0, msg: 'Connection timed out' }
  ];

  const routes = {
    '/api/v2/app/version': () => 'v5.1.2',
    '/api/v2/app/preferences': () => ({ listen_port: 51413, max_connec: 500, max_connec_per_torrent: 200, dl_limit: 0, up_limit: 0, current_network_interface: '' }),
    '/api/v2/app/networkInterfaceList': () => [],
    '/api/v2/transfer/info': () => {
      const dl = speed();
      return { dl_info_speed: dl, up_info_speed: Math.round(dl * 0.12), dl_info_data: Math.round(TOTAL * progressNow()), up_info_data: 6.1 * GiB, connection_status: 'connected', dht_nodes: 412 };
    },
    '/api/v2/sync/maindata': () => ({ rid: 1, full_update: true, server_state: { free_space_on_disk: 1.6 * 1024 * GiB, connection_status: 'connected' } }),
    '/api/v2/torrents/info': torrentInfo,
    '/api/v2/torrents/files': files,
    '/api/v2/torrents/pieceStates': pieceStates,
    '/api/v2/sync/torrentPeers': () => ({ rid: 1, full_update: true, peers: peerMap() }),
    '/api/v2/torrents/trackers': () => trackers
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://demo');
    const path = url.pathname;
    if (path === '/api/v2/auth/login') {
      res.writeHead(200, { 'Set-Cookie': 'SID=demo; HttpOnly; path=/' });
      return res.end('Ok.');
    }
    const handler = routes[path];
    if (req.method === 'GET' && handler) {
      const body = handler();
      res.writeHead(200, { 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json' });
      return res.end(typeof body === 'string' ? body : JSON.stringify(body));
    }
    if (/\/torrents\/(stop|pause)$/.test(path) && !paused) { paused = true; pausedAt = Date.now(); }
    if (/\/torrents\/(start|resume)$/.test(path) && paused) { paused = false; pausedTotalMs += Date.now() - pausedAt; }
    req.resume();
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Ok.');
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
