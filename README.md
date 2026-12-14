<div align="center">

<img src="https://raw.githubusercontent.com/OmkarKirpan/qbit-swarm-cockpit/main/public/icon.svg" width="72" height="72" alt="Swarm Cockpit logo">

# Swarm Cockpit

**Mission control for qBittorrent.**<br>
A live 3D/2D dashboard for your swarm, with payload verification and a phone remote. Self-hosted, runs anywhere Node or Docker does.

[![npm version](https://img.shields.io/npm/v/qbit-swarm-cockpit?logo=npm&color=cb3837)](https://www.npmjs.com/package/qbit-swarm-cockpit)
[![npm downloads](https://img.shields.io/npm/dm/qbit-swarm-cockpit?logo=npm&color=cb3837)](https://www.npmjs.com/package/qbit-swarm-cockpit)
[![Docker build](https://img.shields.io/github/actions/workflow/status/OmkarKirpan/qbit-swarm-cockpit/docker.yml?branch=main&logo=docker&logoColor=white&label=docker%20build)](https://github.com/OmkarKirpan/qbit-swarm-cockpit/actions/workflows/docker.yml)
[![GHCR image](https://img.shields.io/badge/ghcr.io-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white)](https://github.com/OmkarKirpan/qbit-swarm-cockpit/pkgs/container/qbit-swarm-cockpit)
<br>
[![Node.js](https://img.shields.io/node/v/qbit-swarm-cockpit?logo=nodedotjs&logoColor=white&color=5fa04e)](https://nodejs.org)
[![qBittorrent](https://img.shields.io/badge/qBittorrent-v5%2B-2f67ba?logo=qbittorrent&logoColor=white)](https://www.qbittorrent.org)
[![MCP server](https://img.shields.io/badge/MCP-server%20included-8a63d2)](#-mcp-server)
[![Agent skill](https://img.shields.io/badge/Agent%20Skill-Claude%20Code%20plugin-d97757?logo=claude&logoColor=white)](#-ai-agents-skill-plugin-and-mcp)
[![License: MIT](https://img.shields.io/github/license/OmkarKirpan/qbit-swarm-cockpit?color=blue)](LICENSE)
[![M8ven Score](https://m8ven.ai/badge/mcp/omkarkirpan-qbit-swarm-cockpit-jhys44?v=054bb4115cc594ee64de2a60f8c93327)](https://m8ven.ai/mcp/omkarkirpan-qbit-swarm-cockpit-jhys44?s=readme)


[Install](#-install) · [Features](#-features) · [Configuration](#-configuration) · [Security](#-security) · [AI agents](#-ai-agents-skill-plugin-and-mcp) · [Development](#-development)

</div>

<br>

![Swarm Cockpit in action: the 3D swarm globe and voxel piece wafer, switching to 2D mode, then phone pairing](https://raw.githubusercontent.com/OmkarKirpan/qbit-swarm-cockpit/main/docs/demo.gif)

<p align="center"><sub>Recorded in demo mode. Try it yourself: <code>npx qbit-swarm-cockpit --demo</code></sub></p>

![Swarm Cockpit dashboard: 3D swarm globe, voxel piece wafer, throughput waterfall and payload manifest](https://raw.githubusercontent.com/OmkarKirpan/qbit-swarm-cockpit/main/docs/screenshots/dashboard.png)

<table>
  <tr>
    <td width="68%"><img src="https://raw.githubusercontent.com/OmkarKirpan/qbit-swarm-cockpit/main/docs/screenshots/dashboard-2d-pairing.png" alt="2D mode with compass radar, piece matrix and the phone pairing QR drawer"></td>
    <td width="32%"><img src="https://raw.githubusercontent.com/OmkarKirpan/qbit-swarm-cockpit/main/docs/screenshots/mobile.png" alt="Mobile companion view on a phone"></td>
  </tr>
  <tr>
    <td align="center"><sub>2D mode · compass radar · piece matrix · QR phone pairing</sub></td>
    <td align="center"><sub><code>/mobile</code> companion</sub></td>
  </tr>
</table>

<sub>Screenshots use synthetic demo data (a Debian DVD set with fake peers) and <code>HOME_LOCATION=DE</code>.</sub>

## 📦 Install

### Try it in 30 seconds (no qBittorrent needed)

Demo mode runs against a built-in fake qBittorrent with a sample torrent and peers, so you can explore every view before connecting your own client:

```sh
npx qbit-swarm-cockpit --demo
# or
docker run --rm -p 4777:4777 -e DEMO=1 ghcr.io/omkarkirpan/qbit-swarm-cockpit
```

Then open **http://127.0.0.1:4777**. A **Demo data** badge shows in the header; nothing touches a real client.

Ready for the real thing? Pick one of the options below. All of them need qBittorrent v5+ with its WebUI enabled.

### npx: one command, no install

```sh
npx qbit-swarm-cockpit
```

Requires Node.js 20+. Works on Linux, macOS and Windows, then open **http://127.0.0.1:4777**. Pass settings as environment variables:

```sh
QBIT_URL=http://127.0.0.1:8080 QBIT_PASS=secret COCKPIT_TOKEN=$(openssl rand -hex 24) npx qbit-swarm-cockpit
```

<details>
<summary>Windows PowerShell, global install, and where settings live</summary>

```powershell
$env:QBIT_URL = "http://127.0.0.1:8080"; $env:QBIT_PASS = "secret"; $env:COCKPIT_TOKEN = "choose-a-long-token"
npx qbit-swarm-cockpit
```

To keep it installed instead of fetching it each time:

```sh
npm install -g qbit-swarm-cockpit
qbit-swarm-cockpit
```

The package has no runtime dependencies (the UI ships pre-built). Settings are kept in `~/.qbit-swarm-cockpit`; set `DATA_DIR` to change that.

</details>

### Docker Compose: recommended for homelabs

Multi-arch images (`linux/amd64`, `linux/arm64`) are published to `ghcr.io/omkarkirpan/qbit-swarm-cockpit`. The example stack runs qBittorrent and the cockpit side by side.

```sh
curl -o docker-compose.yml https://raw.githubusercontent.com/OmkarKirpan/qbit-swarm-cockpit/main/docker-compose.example.yml
cat > .env <<EOF
COCKPIT_TOKEN=$(openssl rand -hex 24)
QBIT_USER=admin
QBIT_PASS=your-qbittorrent-password
PUBLIC_URL=http://192.168.1.10:4777
HOME_LOCATION=DE
TZ=Europe/Berlin
PUID=1000
PGID=1000
EOF
docker compose up -d
```

Then open `http://<docker-host>:4777` and enter your token.

<details>
<summary>Setup notes: downloads path, first qBittorrent login, existing qBittorrent</summary>

- **Downloads:** replace `/path/to/downloads` in `docker-compose.yml` with your downloads folder. Both services mount it at `/downloads`; the cockpit gets it read-only.
- **User and group:** the cockpit runs as `PUID`:`PGID` (default `1000:1000`) and fixes the ownership of its own `cockpit-data` folder on start. Use the same IDs as qBittorrent so it can read your downloads.
- **Token required:** Compose refuses to start without `COCKPIT_TOKEN`.
- **Fresh qBittorrent:** read the temporary WebUI password with `docker compose logs qbittorrent`, change it at `http://127.0.0.1:8080` on the Docker host, and put it in `QBIT_PASS`.
- **qBittorrent behind a VPN?** See [Behind a gluetun VPN](#behind-a-gluetun-vpn) below.
- **Already run qBittorrent?** Drop the `qbittorrent` service and set `QBIT_URL` to your instance (for example `http://192.168.1.10:8080`). Mount your downloads in the cockpit at the same path qBittorrent reports, or translate paths with `PATH_MAP`.
- **Phone pairing:** set `PUBLIC_URL` to the address your phone uses. Inside Docker the cockpit can only see its container IP.

</details>

### Behind a gluetun VPN

If qBittorrent runs inside [gluetun](https://github.com/qdm12/gluetun) (`network_mode: "service:gluetun"`), point the cockpit at **gluetun**, not at qBittorrent: `QBIT_URL=http://gluetun:8080`. The cockpit itself stays off the VPN. [`docker-compose.gluetun.example.yml`](docker-compose.gluetun.example.yml) has the full stack:

```sh
curl -o docker-compose.yml https://raw.githubusercontent.com/OmkarKirpan/qbit-swarm-cockpit/main/docker-compose.gluetun.example.yml
# add VPN_SERVICE_PROVIDER and your VPN keys to .env, then:
docker compose up -d
```

### Unraid

Copy [`unraid/qbit-swarm-cockpit.xml`](unraid/qbit-swarm-cockpit.xml) to `/boot/config/plugins/dockerMan/templates-user/`, then pick it under **Docker → Add Container → Template**. It defaults to Unraid's usual `PUID=99` and `PGID=100` (nobody:users).

## ✨ Features

| | |
| --- | --- |
| 🌍 **Swarm globe and compass radar** | Peers plotted by country on a `globe.gl` globe with animated arcs and bitrate pillars, or a 2D radar grouped by region. Offline Natural Earth maps, no API keys. Arcs land on your own `HOME_LOCATION`. |
| 🧊 **Voxel piece wafer** | Every piece of the active torrent as an instanced 3D voxel or a 2D matrix, coloured by state and file priority. Click one to boost that file to High priority. |
| 📈 **Throughput waterfall** | 3D or 2D download/upload history over 90 s, 15 min or the whole session, stamped with autopilot and command events. |
| 🎛️ **Progress views** | Plasma, DNA barcode, VU meter and continent-share bars, plus a proportional per-file archive spine. |
| 🔐 **Payload verification** | `.md5` manifests checked in the background while the rest downloads, SHA-256 with VirusTotal links for executables and scripts, and free-space headroom for the target drive. |
| 🤖 **Copilot and autopilot** | Dead-peer slot recycling, public tracker list injection (newTrackon, ngosang, XIU2 and more), and plain-language rules such as `when <file> finishes pause torrent`. |
| 📱 **Phone companion** | A `/mobile` PWA with QR pairing over LAN or Tailscale and a screen wake lock. |
| 🧠 **AI agents** | An Agent Skill, a Claude Code plugin and an MCP server let assistants check progress, diagnose slow downloads and set rules for you. |
| 🪟 **Windows extras** | Dual-link bandwidth bonding through `net-merge` with a hotspot data cap, and Authenticode signature checks. Skipped automatically on Linux. |

## 🔧 Configuration

Everything is set with environment variables.

| Variable | Default | Purpose |
| --- | --- | --- |
| `QBIT_URL` | `http://127.0.0.1:18080` | qBittorrent WebUI URL. In Compose: `http://qbittorrent:8080`. |
| `QBIT_USER` / `QBIT_PASS` | `admin` / empty | qBittorrent WebUI login. Leave `QBIT_PASS` empty if qBittorrent bypasses auth for the cockpit's subnet. |
| `COCKPIT_TOKEN` | Unset | Access token for the UI, API and live stream. Browsers get an HttpOnly cookie after entering it; API and MCP clients send `Authorization: Bearer <token>`. **Set it.** |
| `PUBLIC_URL` | Auto-detected interface IPs | Comma-separated origins phones should use for pairing, e.g. `http://192.168.1.10:4777,https://cockpit.tail1234.ts.net`. **Needed in Docker.** These hostnames are trusted automatically. |
| `HOME_LOCATION` | Browser's region | Where peer arcs land on the globe: a country code (`DE`), coordinates (`52.52,13.40`), or both (`52.52,13.40,DE`). |
| `TRUSTED_HOSTS` | Unset | Extra hostnames accepted in the `Host`/`Origin` check, comma-separated. Supports `*.example.com`. |
| `ALLOWED_NETWORKS` | Loopback, private LAN, Tailscale | Comma-separated CIDRs that replace the default client allowlist. Keep `127.0.0.1/32` for the health check. |
| `TRUST_PROXY` | Unset | `1` to take the client IP from the right-most `X-Forwarded-For` entry (only when the direct peer is itself allowed) and honour `X-Forwarded-Proto: https`. |
| `PATH_MAP` | Unset | Translate qBittorrent paths to cockpit paths, first match wins: `/downloads=/data/downloads;D:\torrents=/mnt/t`. |
| `DATA_DIR` | `/data` in Docker, `~/.qbit-swarm-cockpit` via npm | Where `cockpit-state.json` is kept. From a git clone it defaults to the repo folder. |
| `PUID` / `PGID` | `1000` / `1000` | Docker only: user and group the cockpit runs as. Match qBittorrent's so it can read your downloads (Unraid: `99` / `100`). |
| `PORT` | `4777` | HTTP port. |
| `DEMO` | Unset | `1` (or the `--demo` flag) runs against a built-in fake qBittorrent with sample data. `QBIT_*` settings are ignored, `net-merge` is never touched, and state goes to a temp folder. |
| `TZ` | System timezone | Timezone for server timestamps. |
| `NET_MERGE_BIN` | Auto-detected | Windows only: path to `net-merge`. When missing, the cockpit runs in single-link mode. |

## 🔒 Security

> [!IMPORTANT]
> The cockpit can add torrents, ban peers and change qBittorrent settings. Treat access to it like access to qBittorrent itself, and **always set `COCKPIT_TOKEN`**.

- The pairing QR code carries the token, so treat it as a credential.
- Even without a token, only loopback, private LAN and Tailscale addresses are accepted, and requests must use an allowed `Host`. Don't expose port 4777 to the internet; use Tailscale or an HTTPS reverse proxy.
- **Behind a reverse proxy** (Traefik, Caddy, Nginx Proxy Manager): pass the original `Host` header, add the hostname to `TRUSTED_HOSTS` or `PUBLIC_URL`, set `TRUST_PROXY=1`, and turn off response buffering for `/api/stream` (server-sent events). Serve it at the root of a hostname; sub-paths are not supported.
- `GET /api/health` answers without a token for container health checks.

## 🧠 AI agents: skill, plugin and MCP

Let Claude, Codex or another agent answer "how long until my download finishes?" or "why is it slow?", and set rules like "pause when this file finishes". The agent asks before anything that changes downloads.

### Claude Code plugin

Bundles the skill and the MCP server. Claude Code asks for your cockpit URL and token on install and keeps the token in secure storage.

```text
/plugin marketplace add OmkarKirpan/qbit-swarm-cockpit
/plugin install qbit-swarm-cockpit@qbit-swarm-cockpit
```

### Agent Skill for any agent

[`skills/qbit-swarm-cockpit`](skills/qbit-swarm-cockpit/SKILL.md) follows the open [Agent Skills](https://agentskills.io) format, so it also works in OpenAI Codex and the other agents the [skills CLI](https://github.com/vercel-labs/skills) installs into:

```sh
npx skills add OmkarKirpan/qbit-swarm-cockpit
```

Set `COCKPIT_URL` and `COCKPIT_TOKEN` in the agent's environment. Without MCP, the skill drives the cockpit's HTTP API with `curl`; the full API is in [`references/api.md`](skills/qbit-swarm-cockpit/references/api.md).

### MCP server

The npm package also ships `qbit-swarm-cockpit-mcp`, a dependency-free stdio MCP server that talks to a running cockpit. Tools: `get_swarm_telemetry`, `boost_trackers_and_recycle_peers`, `set_hotspot_data_cap`, `audit_torrent_executables`, `manage_peers_and_integrity` and `run_cockpit_command`.

```json
{
  "mcpServers": {
    "swarm-cockpit": {
      "command": "npx",
      "args": ["-y", "-p", "qbit-swarm-cockpit", "qbit-swarm-cockpit-mcp"],
      "env": {
        "COCKPIT_URL": "http://192.168.1.10:4777",
        "COCKPIT_TOKEN": "your-cockpit-token"
      }
    }
  }
}
```

It also runs from a clone (`node mcp-server.mjs`) and is in the Docker image at `/app/mcp-server.mjs`.

## 💻 Development

```sh
git clone https://github.com/OmkarKirpan/qbit-swarm-cockpit.git && cd qbit-swarm-cockpit
npm ci
npm run build  # build the UI into dist/
npm start      # API + SSE server on :4777, serving dist/
npm run dev    # Vite dev server on :5173 with hot reload, proxies /api to :4777
```

On Windows, `start-cockpit.bat` builds if needed and opens the browser.

**Stack:** React 19 · Vite 7 · Tailwind CSS v4 · Motion · Three.js · globe.gl · a zero-dependency Node.js server (`server.mjs`).

**Releases:** [the Docker workflow](.github/workflows/docker.yml) pushes `latest` to GHCR from `main` and versioned images from `v*` tags. `npm publish` builds the UI first through `prepublishOnly`.

## 👤 Author

Made by **Omkar Kirpan** · [omkarkirpan.com](https://omkarkirpan.com) · [@OmkarKirpan](https://github.com/OmkarKirpan)

## 📄 License

[MIT](LICENSE) © 2026 Omkar Kirpan
