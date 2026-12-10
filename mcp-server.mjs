#!/usr/bin/env node
// Zero-dependency stdio MCP server for Swarm Cockpit (qBittorrent + net-merge)
import readline from 'node:readline';

const COCKPIT_BASE = process.env.COCKPIT_URL || 'http://127.0.0.1:4777';
const COCKPIT_HEADERS = process.env.COCKPIT_TOKEN ? { Authorization: `Bearer ${process.env.COCKPIT_TOKEN}` } : {};

const TOOLS = [
  {
    name: 'get_swarm_telemetry',
    description: 'Get live link mode (Dual-Link vs Single-Link), adapter Mbit/s, Hotspot GiB consumed, torrent progress/ETA, drive unpack headroom, MD5 verification status, tracker summary, peer slot utilization, top contributing countries, and armed conditional triggers.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'boost_trackers_and_recycle_peers',
    description: 'Pull fresh public BitTorrent trackers from active maintained lists (Curated Bundle, newTrackon ≥95% stable, XIU2, ngosang, torrenttrackerslist.com, or mrgusux 6h automatic), inject into the active torrent, optionally flush 0-byte stalled peer slots, and force tracker reannounce.',
    inputSchema: {
      type: 'object',
      properties: {
        sourceId: {
          type: 'string',
          description: 'Public tracker list ID: curated_bundle (default), newtrackon_stable, xiu2_best, xiu2_all, xiu2_nohttp, ngosang_best, ngosang_all, ttl_best, ttl_all, mrgusux_udp, mrgusux_all, or all_active'
        },
        protocol: {
          type: 'string',
          description: 'Optional protocol filter: all (default), udp, or nohttp'
        },
        allTorrents: {
          type: 'boolean',
          description: 'Apply pulled trackers to all loaded torrents instead of only the selected torrent (default false)'
        },
        recycleStalled: {
          type: 'boolean',
          description: 'Also recycle stalled 0-byte peer slots (default true)'
        }
      }
    }
  },
  {
    name: 'set_hotspot_data_cap',
    description: 'Set or clear the mobile Hotspot GiB auto-cutoff threshold (pauses net-merge automatically when reached), or reset session GiB counters.',
    inputSchema: {
      type: 'object',
      properties: {
        capGiB: { type: 'number', description: 'GiB threshold (0 for unlimited)' },
        resetMeter: { type: 'boolean', description: 'Reset cumulative session byte counters to 0' }
      }
    }
  },
  {
    name: 'audit_torrent_executables',
    description: 'Inspect scripts, executables, and .md5 archive manifests inside the active torrent: returns SHA-256 hashes, Windows Authenticode signature status, VirusTotal hash URLs, safe plain-text script contents, and per-file MD5 checksum status.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'manage_peers_and_integrity',
    description: 'Ban a peer endpoint (ip:port), dial a direct peer (ip:port), add a custom tracker URL, or force a SHA-1 piece recheck on the active torrent.',
    inputSchema: {
      type: 'object',
      properties: {
        banPeer: { type: 'string', description: 'Peer ip:port to ban for this session' },
        addPeer: { type: 'string', description: 'Peer ip:port to directly dial' },
        addTracker: { type: 'string', description: 'Custom udp:// or http(s):// tracker URL to add' },
        recheckTorrent: { type: 'boolean', description: 'Force SHA-1 piece integrity recheck on active torrent' }
      }
    }
  },
  {
    name: 'run_cockpit_command',
    description: 'Execute a natural-language Swarm Cockpit command, conditional trigger (e.g. "when fg-02.bin finishes pause bonding"), or add a magnet:? URI.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Natural language command, trigger rule, or magnet:? URI' }
      },
      required: ['command']
    }
  }
];

async function cockpitGet(path) {
  const r = await fetch(`${COCKPIT_BASE}${path}`, {
    headers: COCKPIT_HEADERS,
    signal: AbortSignal.timeout(4000)
  });
  if (!r.ok) throw new Error(`Cockpit HTTP ${r.status}`);
  return await r.json();
}

async function cockpitPost(path, body) {
  const r = await fetch(`${COCKPIT_BASE}${path}`, {
    method: 'POST',
    headers: { ...COCKPIT_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) throw new Error(`Cockpit HTTP ${r.status}`);
  return await r.json();
}

async function callTool(name, args = {}) {
  if (name === 'get_swarm_telemetry') {
    const s = await cockpitGet('/api/snapshot');
    const active = s.torrents?.find(t => t.hash === s.selectedHash);
    const trackers = s.trackers || [];
    return {
      time: s.time,
      qbitOnline: s.qbitOnline,
      dualLinkAvailable: Boolean(s.netMerge?.dualLinkAvailable),
      dualLinkActive: Boolean(s.netMerge?.dualLinkActive),
      netMergeActive: Boolean(s.netMerge?.active),
      primaryLink: s.netMerge?.primaryLink || null,
      adapters: s.netMerge?.adapters || [],
      metering: s.metering,
      activeTorrent: active || null,
      storage: s.storage || null,
      md5Summary: s.md5Summary || null,
      trackersSummary: {
        total: trackers.length,
        working: trackers.filter((t) => t.status === 2).length,
        reportedSeeds: trackers.reduce((sum, t) => sum + (t.seeds || 0), 0),
        selectedSource: s.trackerSync?.selectedSource || 'curated_bundle',
        lastSync: s.trackerSync?.lastSync || null
      },
      peerTotals: s.peerTotals,
      topCountries: s.topCountries,
      automationRules: s.automationRules,
      companionEndpoints: s.companionEndpoints || [],
      tailscaleUrl: s.tailscaleUrl
    };
  }
  if (name === 'boost_trackers_and_recycle_peers') {
    await cockpitPost('/api/action', {
      type: 'pullPublicTrackers',
      sourceId: args.sourceId,
      protocol: args.protocol || 'all',
      allTorrents: Boolean(args.allTorrents)
    });
    if (args.recycleStalled !== false) {
      await cockpitPost('/api/action', { type: 'recyclePeers' });
    }
    const s = await cockpitGet('/api/snapshot');
    return {
      ok: true,
      trackerSync: s.trackerSync?.lastSync || null,
      latestLog: s.copilotLog?.slice(0, 2),
      peerTotals: s.peerTotals
    };
  }
  if (name === 'set_hotspot_data_cap') {
    if (args.resetMeter) await cockpitPost('/api/action', { type: 'resetMeter' });
    if (typeof args.capGiB === 'number') {
      await cockpitPost('/api/action', { type: 'setHotspotCap', capGiB: args.capGiB });
    }
    const s = await cockpitGet('/api/snapshot');
    return { ok: true, metering: s.metering };
  }
  if (name === 'audit_torrent_executables') {
    const s = await cockpitGet('/api/snapshot');
    return {
      findings: s.securityFindings || [],
      md5Summary: s.md5Summary || null,
      fileMd5: (s.files || [])
        .filter((f) => f.md5)
        .map((f) => ({
          file: f.shortName,
          size: f.size,
          progress: f.progress,
          md5: f.md5
        }))
    };
  }
  if (name === 'manage_peers_and_integrity') {
    const actionsRun = [];
    if (args.banPeer) {
      await cockpitPost('/api/action', { type: 'banPeer', peer: args.banPeer });
      actionsRun.push(`banPeer:${args.banPeer}`);
    }
    if (args.addPeer) {
      await cockpitPost('/api/action', { type: 'addPeer', peer: args.addPeer });
      actionsRun.push(`addPeer:${args.addPeer}`);
    }
    if (args.addTracker) {
      await cockpitPost('/api/action', { type: 'addTracker', url: args.addTracker });
      actionsRun.push(`addTracker:${args.addTracker}`);
    }
    if (args.recheckTorrent) {
      await cockpitPost('/api/action', { type: 'torrentControl', op: 'recheck' });
      actionsRun.push('recheckTorrent');
    }
    const s = await cockpitGet('/api/snapshot');
    return { ok: true, actionsRun, latestLog: s.copilotLog?.slice(0, 3) };
  }
  if (name === 'run_cockpit_command') {
    const res = await cockpitPost('/api/command', { command: args.command });
    return { ok: true, entry: res.entry };
  }
  throw new Error(`Unknown tool: ${name}`);
}

function sendResponse(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

function sendError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.id === undefined) return; // notification

  try {
    if (msg.method === 'initialize') {
      return sendResponse(msg.id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'qbit-swarm-cockpit-mcp', version: '3.0.0' }
      });
    }
    if (msg.method === 'tools/list') {
      return sendResponse(msg.id, { tools: TOOLS });
    }
    if (msg.method === 'tools/call') {
      const out = await callTool(msg.params?.name, msg.params?.arguments || {});
      return sendResponse(msg.id, {
        content: [{ type: 'text', text: JSON.stringify(out, null, 2) }]
      });
    }
    sendError(msg.id, -32601, `Method not found: ${msg.method}`);
  } catch (err) {
    sendResponse(msg.id, {
      isError: true,
      content: [{ type: 'text', text: `Error: ${err.message}` }]
    });
  }
});
