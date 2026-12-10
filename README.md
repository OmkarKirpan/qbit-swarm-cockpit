# Swarm Cockpit

Real-time 3D/2D telemetry, dual-link (`net-merge`) bandwidth control, `.md5` / `SHA-256` payload verification, and LAN/Tailscale mobile remote for **qBittorrent v5+**.

## Stack

- **Frontend:** React 19, Vite 7, Tailwind CSS v4, Motion (`motion/react`), Lucide (`lucide-react`), `@number-flow/react`
- **3D WebGL Engine:** Three.js (`three` r187), `globe.gl` (`world-atlas` Natural Earth 110m offline cartography + `topojson-client`), custom GLSL vertex/fragment shaders (dynamically code-split via `React.lazy`)
- **Backend & AI Bridge:** Zero-dependency Node.js 1 Hz SSE telemetry server (`server.mjs`) + stdio Model Context Protocol server (`mcp-server.mjs`)

## Key Capabilities

1. **Planetary `globe.gl` 3D Swarm Globe + 2D Compass Radar (`3D | 2D`):** Live illuminated country polygons, animated dashed ballistic arcs into the receiver hub, 3D bitrate pillars for ~450 peers, and dual-ISP radar pulse rings.
2. **37,738-Piece Instanced 3D Silicon Voxel Wafer (`3D | 2D`):** Single-draw-call `THREE.InstancedMesh` rendering every torrent piece by state and file priority, with raycast hover offset readout, safe click-to-toggle High priority boost, and automatic WebGL context-loss recovery.
3. **3D Waterfall Spectrogram & Multi-Window Event Timelines (`90s | 15m | Session`):** Extruded 3D throughput ribbons (automatically adapting between Dual-link 3-lane and Single-link 2-lane layouts) stamped with Autopilot, Command, and MD5 verification pins.
4. **GLSL GPU Particle Conduit & Multi-Mode Animated Progress (`Plasma | DNA | VU | Geo`):** Frame-integrated continuous GLSL particle fusion tunnel, GLSL liquid plasma shockwave bar, 37,738-piece DNA spectrum barcode, 36-cell hardware VU meter with projected IST milestones, 4-continent swarm fuel bar, proportional multi-file archive spine, and per-file live comet + piece-density bars.
5. **Live `.md5` Auto-Verifier, `SHA-256` / Authenticode Audit & Unpack Guardrail:** Background sequential streaming `.md5` verifier checks completed `.bin` archives while the remaining torrent downloads, verifies Windows executable signatures with VirusTotal links, and tracks target-drive (`fs.statfs`) free space vs post-download repack extraction headroom.
6. **Autonomous Copilot, Active Public Tracker List Puller & `/mobile` PWA Remote:** Multi-source public tracker feed puller (`ngosang/trackerslist`, `newTrackon` ≥95% stable API, `XIU2/TrackersListCollection`, `torrenttrackerslist.com`, and `mrgusux/automatic-trackers` 6h feed with `All | UDP | No-HTTP` filters), dead-peer slot recycler, Hotspot GiB FUP auto-cutoff, conditional rules (`"when fg-02.bin finishes pause torrent"`), QR-paired LAN/Hotspot/Tailscale `/mobile` companion with Screen Wake Lock, and NumberFlow odometer counters.

## Quick Start

1. Enable qBittorrent's WebUI API on `127.0.0.1:18080` (localhost-only).
2. Install dependencies, build the production frontend, and launch:

```powershell
npm install
npm run build
npm start
```

Or double-click `start-cockpit.bat` on Windows to build (if needed) and open `http://127.0.0.1:4777`.

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `4777` | HTTP + SSE cockpit port (binds `0.0.0.0` with strict localhost / RFC1918 LAN / Tailscale CGNAT IP + Host/Origin CSRF guards) |
| `QBIT_URL` | `http://127.0.0.1:18080` | Local qBittorrent WebUI API base URL |
| `QBIT_USER` | `admin` | Optional qBittorrent WebUI username (used automatically if WebUI authentication is enabled) |
| `QBIT_PASS` | *(empty)* | Optional qBittorrent WebUI password for automatic `SID` cookie login |
| `NET_MERGE_BIN` | Auto-detected (`net-merge`) | Custom path to `net-merge` executable (auto-detects `C:\Program Files\net-merge\net-merge.exe` on Windows or `PATH`) |

### MCP Server (`mcp-server.mjs`)

Register `D:\ok\qbit-swarm-cockpit\mcp-server.mjs` with any MCP client (`node D:\ok\qbit-swarm-cockpit\mcp-server.mjs`) to expose `get_swarm_telemetry`, `boost_trackers_and_recycle_peers`, `set_hotspot_data_cap`, `audit_torrent_executables`, `manage_peers_and_integrity`, and `run_cockpit_command`.
