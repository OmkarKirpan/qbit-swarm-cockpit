---
name: qbit-swarm-cockpit
description: Monitor and control a qBittorrent client through a running Swarm Cockpit server. Use when the user asks about torrent progress, download speed, ETA, peers, trackers, stalled or slow downloads, disk space, MD5/SHA-256 verification or the safety of files inside a torrent, or wants to pause, resume, recheck, add a magnet, boost trackers, recycle peers, set a file's priority, or set rules such as "pause when this file finishes".
license: MIT
compatibility: Needs a reachable Swarm Cockpit server (npx qbit-swarm-cockpit or the Docker image) and curl, or the qbit-swarm-cockpit MCP tools.
metadata:
  author: Omkar Kirpan
  homepage: https://github.com/OmkarKirpan/qbit-swarm-cockpit
---

# Swarm Cockpit

Swarm Cockpit sits in front of qBittorrent and exposes one HTTP API for telemetry and control. Prefer it over qBittorrent's own WebUI API: it adds peer geography, tracker health, MD5/SHA-256 verification, disk headroom and rule automation.

## Connect

1. **MCP tools first.** If tools named `get_swarm_telemetry`, `run_cockpit_command` and so on are available, use them and skip the HTTP calls below.
2. **Otherwise use HTTP.** The base URL is `$COCKPIT_URL` (default `http://127.0.0.1:4777`). If the server has a token, send `Authorization: Bearer $COCKPIT_TOKEN`. Read the token from the environment; never print it, log it or put it in a URL.
3. Check reachability with `GET /api/health` (no token needed). A `401` on other routes means the token is missing or wrong; ask the user for it. A `403` means this machine's IP or Host is not allowed (see `ALLOWED_NETWORKS` / `TRUSTED_HOSTS` in the project README).

```sh
C="${COCKPIT_URL:-http://127.0.0.1:4777}"
# Adds the auth header only when COCKPIT_TOKEN is set. Keep it inline like this:
# storing the header in a variable breaks its quoting.
cockpit() { curl -fsS ${COCKPIT_TOKEN:+-H "Authorization: Bearer $COCKPIT_TOKEN"} "$@"; }

curl -fsS "$C/api/health"            # {"ok":true}, no token needed
cockpit "$C/api/snapshot" | jq '{qbitOnline, selectedHash, torrents: [.torrents[] | {name, progress, dlSpeed, eta}]}'
```

## Read state

`GET /api/snapshot` returns everything in one JSON object. It is large (peers, pieces, history), so always filter it instead of reading it whole: with `jq` if it is installed, otherwise with `python3 -c` or `node -e`. Useful fields:

| Question | Fields |
| --- | --- |
| Is qBittorrent up? | `qbitOnline`, `error` |
| Which torrent is in focus? | `selectedHash`, `torrents[]` (`name`, `progress`, `dlSpeed`, `upSpeed`, `eta`, `state`, `size`, `numSeeds`) |
| Overall speed | `transfer` (`dlSpeed`, `upSpeed` in bytes/s, `dlLimit`, `upLimit`) |
| Peers and where they are | `peerTotals`, `topCountries`, `peers[]` (`country`, `client`, `dlSpeed`) |
| Trackers | `trackers[]` (`url`, `statusLabel`, `seeds`, `peers`, `msg`) |
| Files, MD5 and safety | `files[]`, `securityFindings[]` (`fileName`, `sha256`, `sigStatus`, `verdict`) |
| Disk space | `storage` |
| Active rules | `automationRules[]` |

For a quick human summary, run the `diagnose` command below and relay its answer.

## Act

Two routes change things. Both are `POST` with a JSON body.

- **`/api/command`** takes plain language, the same as the cockpit's command bar. Easiest for most requests:
  - `{"command": "why is it slow?"}` (diagnosis, read-only)
  - `{"command": "audit security"}` (SHA-256 and script audit, read-only)
  - `{"command": "boost trackers from newtrackon"}`, `{"command": "recycle stalled peers"}`
  - `{"command": "when <file name> finishes pause torrent"}`, `{"command": "when it reaches 95% pause torrent"}`
  - `{"command": "magnet:?xt=urn:btih:..."}` adds a torrent

  The reply is `{ok, entry, snapshot}`: read `entry.title` and `entry.detail` for what happened, and ignore the bulky `snapshot` unless you need it. Text the parser doesn't recognise is answered with a diagnosis, not an error.
- **Rules need "when".** Any command containing "pause" or "resume" without "when"/"if"/"after" acts **immediately** on the focused torrent, so `pause at 95%` pauses now. Phrase rules as `when … pause torrent`.
- **`/api/action`** takes a typed action for precise control, for example `{"type": "torrentControl", "op": "pause"}`. See [references/api.md](references/api.md) for every action and its fields.

```sh
cockpit -H 'Content-Type: application/json' -X POST "$C/api/command" -d '{"command":"why is it slow?"}' | jq '.entry'
```

## Rules for acting

- **Read before you write.** Fetch the snapshot first so you act on the right torrent (`selectedHash`) and can report the before and after.
- **Confirm first** before anything that changes what downloads or who connects: adding a torrent or magnet, pausing or resuming, banning a peer, changing file priority, deleting a rule, switching networks, or the `boost` / `max speed` command (it removes qBittorrent's global speed limits and raises its connection caps). Read-only commands (`diagnose`, `audit`) need no confirmation.
- **Don't override safety verdicts.** If `securityFindings` flags an executable or script, tell the user and link its VirusTotal hash; never run files from a torrent.
- **Report the result** from the response or a fresh snapshot, in plain numbers: speed in MiB/s or Mbit/s, progress as a percentage, ETA as a time.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `qbitOnline: false` | qBittorrent is down, or `QBIT_URL` / `QBIT_USER` / `QBIT_PASS` on the cockpit server are wrong. |
| `401` | Missing or wrong `COCKPIT_TOKEN`. |
| `403 Invalid Host header` | Calling through a hostname the server doesn't trust; use the IP or ask the user to add it to `TRUSTED_HOSTS`. |
| Empty `files` / MD5 never verifies | The cockpit can't see qBittorrent's download folder; the user needs a matching mount or `PATH_MAP`. |
