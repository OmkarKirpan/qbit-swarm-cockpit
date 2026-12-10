# Swarm Cockpit

**A live 3D/2D mission-control dashboard for qBittorrent v5+.** See where your peers are on a planetary globe, watch every piece land on a voxel wafer, verify payloads as they finish, and drive it all from your phone. Runs as a Docker container next to qBittorrent, or directly on Windows.

![Swarm Cockpit dashboard: 3D swarm globe, voxel piece wafer, throughput waterfall and payload manifest](docs/screenshots/dashboard.png)

<table>
  <tr>
    <td width="68%"><img src="docs/screenshots/dashboard-2d-pairing.png" alt="2D mode with compass radar, piece matrix and the phone pairing QR drawer"></td>
    <td width="32%"><img src="docs/screenshots/mobile.png" alt="Mobile companion view on a phone"></td>
  </tr>
  <tr>
    <td>2D mode with compass radar, piece matrix and QR phone pairing</td>
    <td><code>/mobile</code> companion</td>
  </tr>
</table>

<sub>Screenshots use synthetic demo data (a Debian DVD set with fake peers) and `HOME_LOCATION=DE`.</sub>

## Features

- **Swarm globe and compass radar.** Peers plotted by country on a `globe.gl` globe with animated arcs and bitrate pillars, or a 2D radar grouped by region. Offline Natural Earth cartography, no map API.
- **Voxel piece wafer.** Every piece of the active torrent as an instanced 3D voxel (or a 2D matrix), coloured by state and file priority. Click a voxel to boost that file to High priority.
- **Throughput waterfall.** 3D or 2D download/upload history over 90 s, 15 min or the whole session, stamped with autopilot and command events.
- **Progress views.** Plasma, DNA barcode, VU meter and continent-share progress bars, plus a proportional per-file archive spine.
- **Payload verification.** Background `.md5` manifest checking while the rest downloads, SHA-256 hashes with VirusTotal links for executables and scripts, and free-space headroom for the target drive.
- **Copilot and autopilot.** Dead-peer slot recycling, public tracker list injection (newTrackon, ngosang, XIU2 and more), and plain-language rules such as `when <file> finishes pause torrent`.
- **Phone companion.** A `/mobile` PWA with QR pairing over LAN or Tailscale and a screen wake lock.
- **MCP server.** Lets an AI assistant read telemetry and run cockpit commands.
- **Windows extras.** Dual-link bandwidth bonding through [`net-merge`](#windows-quick-start) with a hotspot data cap, and Authenticode signature checks.

## Quick start with Docker

You need Docker with Compose. Images are published for `linux/amd64` and `linux/arm64` at `ghcr.io/omkarkirpan/qbit-swarm-cockpit`.

1. Get the example Compose file and create an `.env` next to it:

   ```sh
   curl -O https://raw.githubusercontent.com/OmkarKirpan/qbit-swarm-cockpit/main/docker-compose.example.yml
   mv docker-compose.example.yml docker-compose.yml
   cat > .env <<EOF
   COCKPIT_TOKEN=$(openssl rand -hex 24)
   QBIT_USER=admin
   QBIT_PASS=your-qbittorrent-password
   PUBLIC_URL=http://192.168.1.10:4777
   HOME_LOCATION=DE # your country code or lat,lon
   TZ=Europe/Berlin
   EOF
   ```

   Replace `/path/to/downloads` in `docker-compose.yml` with your downloads folder (both services mount it at `/downloads`; the cockpit gets it read-only) and set `PUBLIC_URL` to the address your phone will use.

2. Let the cockpit's non-root user (UID 1000) write its state folder:

   ```sh
   mkdir -p cockpit-data && sudo chown 1000:1000 cockpit-data
   ```

3. Start it:

   ```sh
   docker compose up -d
   ```

   Compose refuses to start without `COCKPIT_TOKEN`. On a fresh qBittorrent, read the temporary WebUI password with `docker compose logs qbittorrent`, change it at `http://127.0.0.1:8080` on the Docker host, and update `QBIT_PASS`.

4. Open `http://<docker-host>:4777` and enter your token. To pair a phone, click **Phone QR** and scan the code.

**Already run qBittorrent?** Drop the `qbittorrent` service and point `QBIT_URL` at your instance (for example `http://192.168.1.10:8080`). Mount your downloads in the cockpit container at the same path qBittorrent reports, or translate paths with `PATH_MAP`.

**Unraid:** copy the [Unraid template](unraid/qbit-swarm-cockpit.xml) to `/boot/config/plugins/dockerMan/templates-user/`, then pick it under *Docker → Add Container → Template*.

## Run with npx

No Docker? With Node.js 20 or newer, run it straight from npm on Linux, macOS or Windows:

```sh
QBIT_URL=http://127.0.0.1:8080 QBIT_PASS=your-qbittorrent-password COCKPIT_TOKEN=$(openssl rand -hex 24) npx qbit-swarm-cockpit
```

On Windows PowerShell, set the variables first:

```powershell
$env:QBIT_URL = "http://127.0.0.1:8080"; $env:QBIT_PASS = "your-qbittorrent-password"; $env:COCKPIT_TOKEN = "choose-a-long-token"
npx qbit-swarm-cockpit
```

Then open `http://127.0.0.1:4777`. The package has no runtime dependencies (the UI ships pre-built), and settings are kept in `~/.qbit-swarm-cockpit` unless you set `DATA_DIR`. To keep it installed, use `npm install -g qbit-swarm-cockpit` and run `qbit-swarm-cockpit`.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `QBIT_URL` | `http://127.0.0.1:18080` | qBittorrent WebUI URL. In Compose: `http://qbittorrent:8080`. |
| `QBIT_USER` / `QBIT_PASS` | `admin` / empty | qBittorrent WebUI login. Leave `QBIT_PASS` empty if qBittorrent bypasses auth for the cockpit's subnet. |
| `COCKPIT_TOKEN` | Unset | Access token for the UI, API and live stream. Browsers get an HttpOnly cookie after entering it; API and MCP clients send `Authorization: Bearer <token>`. **Set it.** |
| `PUBLIC_URL` | Auto-detected interface IPs | Comma-separated origins phones should use for pairing, e.g. `http://192.168.1.10:4777,https://cockpit.tail1234.ts.net`. **Needed in Docker**, where auto-detection only sees the container IP. These hostnames are trusted automatically. |
| `HOME_LOCATION` | Browser's region when known | Receiver hub location on the globe. Use an ISO 3166-1 alpha-2 code such as `DE`, decimal coordinates such as `52.52,13.40`, or `52.52,13.40,DE` to also highlight the country. Use coordinates when the country has no built-in centroid. |
| `TRUSTED_HOSTS` | Unset | Extra hostnames accepted in the `Host`/`Origin` check, comma-separated. Supports `*.example.com`. |
| `ALLOWED_NETWORKS` | Loopback, private LAN, Tailscale | Comma-separated CIDRs that replace the default client allowlist. Keep `127.0.0.1/32` for the health check. |
| `TRUST_PROXY` | Unset | `1` to take the client IP from the right-most `X-Forwarded-For` entry (only when the direct peer is itself allowed) and honour `X-Forwarded-Proto: https`. |
| `PATH_MAP` | Unset | Translate qBittorrent paths to cockpit paths, first match wins: `/downloads=/data/downloads;D:\torrents=/mnt/t`. |
| `DATA_DIR` | `/data` in Docker, repo folder otherwise | Where `cockpit-state.json` is kept. |
| `PORT` | `4777` | HTTP port. |
| `TZ` | System timezone | Timezone for server timestamps. |
| `NET_MERGE_BIN` | Auto-detected | Windows only: path to `net-merge`. When missing, the cockpit runs in single-link mode. |

### Security and reverse proxies

The cockpit can add torrents, ban peers and change qBittorrent settings, so treat access to it like access to qBittorrent itself.

- Always set `COCKPIT_TOKEN`, and treat the pairing QR code as a credential (it carries the token).
- Even without a token, only loopback, private LAN and Tailscale addresses are accepted, and requests must use an allowed `Host`. Don't expose port 4777 to the internet; use Tailscale or an HTTPS reverse proxy.
- Behind a proxy (Traefik, Caddy, Nginx Proxy Manager): pass the original `Host` header, add the hostname to `TRUSTED_HOSTS` or `PUBLIC_URL`, set `TRUST_PROXY=1`, and turn off response buffering for `/api/stream` (server-sent events). Serve it at the root of a hostname; sub-paths are not supported.
- `GET /api/health` answers without a token for container health checks.

## Windows quick start

1. In qBittorrent, enable the WebUI on `127.0.0.1:18080` (or set `QBIT_URL`). Set `QBIT_USER`/`QBIT_PASS` if WebUI authentication is on.
2. Run `npx qbit-swarm-cockpit` ([see above](#run-with-npx)) and open `http://127.0.0.1:4777`. From a clone of this repository you can instead double-click `start-cockpit.bat`, which builds if needed and opens the browser.

On Windows the cockpit also drives `net-merge` for dual-link bonding (Ethernet plus a phone hotspot) with a hotspot GiB cap, and checks Authenticode signatures. Both are skipped automatically on Linux.

## MCP server

`mcp-server.mjs` is a dependency-free stdio MCP server that talks to a running cockpit. It exposes `get_swarm_telemetry`, `boost_trackers_and_recycle_peers`, `set_hotspot_data_cap`, `audit_torrent_executables`, `manage_peers_and_integrity` and `run_cockpit_command`.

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

## Development

```sh
npm ci
npm run build  # build the UI into dist/
npm start      # API + SSE server on :4777, serving dist/
npm run dev    # Vite dev server on :5173 with hot reload, proxies /api to :4777
```

Stack: React 19, Vite 7, Tailwind CSS v4, Motion, Three.js, globe.gl, and a zero-dependency Node.js server (`server.mjs`). Images are built and pushed to GHCR by [the Docker workflow](.github/workflows/docker.yml): `latest` from `main`, versioned tags from `v*` tags.

## Author

Made by **Omkar Kirpan**, [omkarkirpan.com](https://omkarkirpan.com).

## License

[MIT](LICENSE)
