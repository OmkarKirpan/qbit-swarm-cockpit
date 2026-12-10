# Swarm Cockpit HTTP API

Base URL: `$COCKPIT_URL` (default `http://127.0.0.1:4777`). When the server sets `COCKPIT_TOKEN`, every route except `/api/health` needs `Authorization: Bearer <token>`. `POST` bodies are JSON.

## Routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | `{"ok": true}`. No token needed. |
| `GET` | `/api/snapshot` | Full telemetry snapshot (large; filter with `jq`). |
| `GET` | `/api/stream` | Server-sent events: one snapshot or delta per second. Avoid in agents; poll `/api/snapshot` instead. |
| `GET` | `/api/pairing` | `{"mobilePath": "/mobile?..."}` for phone pairing. Contains the token when one is set: never show it unless the user asks. |
| `POST` | `/api/command` | `{"command": "<plain language>"}`. See the command grammar below. |
| `POST` | `/api/action` | `{"type": "<action>", ...fields}`. See the actions below. |
| `POST` | `/api/add-torrent` | `{"magnet": "magnet:?..."}` or `{"fileBase64": "...", "fileName": "x.torrent"}`. Confirm with the user first. |

## Actions (`POST /api/action`)

`hash` is optional on most actions; without it the selected torrent (`selectedHash`) is used.

| `type` | Fields | Effect | Confirm? |
| --- | --- | --- | --- |
| `selectTorrent` | `hash` | Focus the cockpit on another torrent. | No |
| `torrentControl` | `op`: `pause`, `resume`, `recheck`, `reannounce`; `hash` | Control the torrent. `recheck` re-verifies every piece (slow, disk heavy). | Yes, except `reannounce` |
| `filePriority` | `fileIndex`, `priority` (qBittorrent values: `0` skip, `1` normal, `6` high, `7` maximum); `hash` | Change one file's priority. `fileIndex` is from `files[].index`. | Yes |
| `pullPublicTrackers` | `sourceId`, `protocol` (`all`, `udp`, `nohttp`), `allTorrents` | Fetch a public tracker list and add it. | No for the selected torrent, yes with `allTorrents: true` |
| `injectTrackers` | same as above | Same as `pullPublicTrackers`. | Same |
| `addTracker` | `url` (`udp://`, `http://`, `https://`) | Add one tracker. | No |
| `recyclePeers` | none | Drop peer slots that have sent 0 bytes for a minute or more. | No |
| `banPeer` | `peer` (`ip:port`) | Ban a peer for this session. | Yes |
| `addPeer` | `peer` (`ip:port`) | Dial a peer directly. | No |
| `deleteRule` | `ruleId` | Delete an automation rule (`automationRules[].id`). | Yes |
| `toggleAutopilot` | `enabled` | Turn the stalled-peer and tracker autopilot on or off. | Yes |
| `setHotspotCap` | `capGiB` (`0` = no cap) | Windows dual-link only: pause bonding after this much hotspot data. | Yes |
| `resetMeter` | none | Reset the session data counters. | No |
| `toggleNetMerge` | `enable` | Windows dual-link only: turn `net-merge` bonding on or off. Check `netMergeAvailable` first. | Yes |
| `setInterface` | `interfaceId`, `interfaceName` | Bind qBittorrent to a network interface (`interfaces[]`). | Yes |

Tracker `sourceId` values: `curated_bundle` (default), `newtrackon_stable`, `xiu2_best`, `xiu2_all`, `xiu2_nohttp`, `ngosang_best`, `ngosang_all`, `ttl_best`, `ttl_all`, `mrgusux_udp`, `mrgusux_all`, `all_active`.

## Command grammar (`POST /api/command`)

The parser checks keywords in a fixed order, so short, direct phrases work best. The first matching row wins.

| Intent | Example | Changes things? |
| --- | --- | --- |
| Add a torrent | a full `magnet:?xt=urn:btih:...` URI | Yes |
| Rule: when a file finishes | `when <file name> finishes pause torrent` (the name must match `files[].shortName`) | Arms a rule |
| Rule: when the torrent finishes | `when torrent finishes pause` | Arms a rule |
| Rule: slow download | `when speed under 5 mbps` (recovers by adding trackers and reannouncing) | Arms a rule |
| Rule: at a percentage | `when it reaches 95% pause torrent` | Arms a rule |
| Hotspot cap (Windows dual-link) | `hotspot cap 10 GB` | Yes |
| Reset counters | `reset data meter` | Yes |
| Pull trackers | `boost trackers`, `pull trackers from ngosang all`, `newtrackon udp only` | Adds trackers |
| Recycle peers | `recycle stalled peers` | Drops idle peers |
| Diagnose | `why is it slow?`, `status report`, `diagnose` | No |
| Security audit | `audit security`, `check scripts`, `sha256` | No |
| Max speed | `boost`, `max speed`, `turbo` | **Yes: removes global speed limits, raises connection caps, enables dual-link** |
| Reannounce | `reannounce` | Yes |
| Pause / resume now | `pause`, `resume` | **Yes, immediately** |

Rules (rows with "when") are listed in `automationRules[]` and removed with the `deleteRule` action. Without "when", "if" or "after", a phrase containing "pause" pauses the torrent right away.

The reply is `{"ok": true, "entry": {"kind", "title", "detail"}, "snapshot": {...}}`. Read `entry`; it says what was done or answers the question. Unrecognised text gets a diagnosis rather than an error. Failures return `{"ok": false, "error": "..."}` with HTTP 400.

## Useful `jq` filters

```sh
# Focused torrent, one line
jq -r '.selectedHash as $h | .torrents[] | select(.hash==$h) | "\(.name) \(.progress*100|floor)% \(.dlSpeed/1048576|.*10|floor/10) MiB/s ETA \(.eta)s"'

# Top countries by download speed
jq '.topCountries[] | {code, count, dlSpeed}'

# Trackers that are not working (labels: Working, Updating, Standby, Error, Disabled)
jq '.trackers[] | select(.statusLabel != "Working") | {url, statusLabel, msg}'

# Security findings
jq '.securityFindings[] | {fileName, verdict, sha256, sigStatus}'
```
