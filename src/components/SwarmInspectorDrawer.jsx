import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import NumberFlow, { NumberFlowGroup, continuous } from '@number-flow/react';
import {
  HardDrive,
  Radio,
  ShieldCheck,
  Bell,
  BellOff,
  Maximize2,
  Minimize2,
  ChevronDown,
  Ban,
  Plus,
  RefreshCw,
  Download,
  ExternalLink
} from 'lucide-react';
import { formatBytes, formatRate, EASE_OUT } from '../lib/format';

const DEFAULT_TRACKER_SOURCES = [
  {
    id: 'curated_bundle',
    label: 'Curated Multi-Feed (XIU2 + newTrackon + ngosang + TTL)',
    shortLabel: 'Curated Best',
    cadence: 'Live + Daily',
    notes: 'Merges & deduplicates XIU2 best, newTrackon ≥95% stable, ngosang best, and torrenttrackerslist Tier-1.',
    homepage: 'https://github.com/XIU2/TrackersListCollection'
  },
  {
    id: 'newtrackon_stable',
    label: 'newTrackon Stable (≥95% uptime · 10d+ history)',
    shortLabel: 'newTrackon',
    cadence: 'Continuous',
    notes: 'Continuously monitored live trackers with over 95% uptime and at least 10 days of history.',
    homepage: 'https://newtrackon.com/list'
  },
  {
    id: 'xiu2_best',
    label: 'XIU2 TrackersListCollection · Best',
    shortLabel: 'XIU2 Best',
    cadence: 'Daily',
    notes: 'Daily GitHub Actions merge of ngosang and newTrackon top-performing trackers.',
    homepage: 'https://github.com/XIU2/TrackersListCollection'
  },
  {
    id: 'xiu2_all',
    label: 'XIU2 TrackersListCollection · All',
    shortLabel: 'XIU2 All',
    cadence: 'Daily',
    notes: 'Full daily merged collection combining ngosang and newTrackon.',
    homepage: 'https://github.com/XIU2/TrackersListCollection'
  },
  {
    id: 'xiu2_nohttp',
    label: 'XIU2 TrackersListCollection · HTTP-Free (UDP/TLS)',
    shortLabel: 'XIU2 No-HTTP',
    cadence: 'Daily',
    notes: 'Excludes plain HTTP trackers; keeps UDP and HTTPS/WSS announces only.',
    homepage: 'https://github.com/XIU2/TrackersListCollection'
  },
  {
    id: 'ngosang_best',
    label: 'ngosang/trackerslist · Best (Top 20)',
    shortLabel: 'ngosang Best',
    cadence: 'Daily',
    notes: 'Top 20 daily verified public BitTorrent trackers.',
    homepage: 'https://github.com/ngosang/trackerslist'
  },
  {
    id: 'ngosang_all',
    label: 'ngosang/trackerslist · All (~93)',
    shortLabel: 'ngosang All',
    cadence: 'Daily',
    notes: 'Full ~93 daily verified public trackers from ngosang/trackerslist.',
    homepage: 'https://github.com/ngosang/trackerslist'
  },
  {
    id: 'ttl_best',
    label: 'torrenttrackerslist.com · Tier-1 Best (~81)',
    shortLabel: 'TTL Tier-1',
    cadence: 'Every 24h',
    notes: 'Re-tested every 24 hours; Tier-1 fastest & most reliable online trackers.',
    homepage: 'https://www.torrenttrackerslist.com/torrent-tracker-list'
  },
  {
    id: 'ttl_all',
    label: 'torrenttrackerslist.com · All Online (~208)',
    shortLabel: 'TTL All',
    cadence: 'Every 24h',
    notes: 'Full ~208 online public trackers re-tested every 24 hours.',
    homepage: 'https://www.torrenttrackerslist.com/torrent-tracker-list'
  },
  {
    id: 'mrgusux_udp',
    label: 'mrgusux/automatic-trackers · UDP (95+ sources)',
    shortLabel: 'mrgusux UDP',
    cadence: 'Every 6h',
    notes: 'Updated every 6 hours from 95+ sources; sanitized, blacklist-filtered UDP trackers.',
    homepage: 'https://github.com/mrgusux/automatic-trackers'
  },
  {
    id: 'mrgusux_all',
    label: 'mrgusux/automatic-trackers · Full Sanitized (top 300)',
    shortLabel: 'mrgusux Full',
    cadence: 'Every 6h',
    notes: 'Updated every 6 hours from 95+ sources, sanitized & blacklist-filtered (capped at 300).',
    homepage: 'https://github.com/mrgusux/automatic-trackers'
  },
  {
    id: 'all_active',
    label: 'All 5 Active Providers · Deep Merged Sweep',
    shortLabel: 'All 5 Feeds',
    cadence: 'Continuous – 24h',
    notes: 'Pulls & deduplicates across newTrackon, XIU2, ngosang, torrenttrackerslist, and mrgusux UDP.',
    homepage: 'https://newtrackon.com/list'
  }
];

const PROTOCOL_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'udp', label: 'UDP' },
  { id: 'nohttp', label: 'No-HTTP' }
];

export function SwarmInspectorDrawer({
  snapshot,
  open = false,
  onToggleOpen,
  alertsEnabled = false,
  onToggleAlerts,
  isFullscreen = false,
  onToggleFullscreen,
  onAction
}) {
  const [trackerUrl, setTrackerUrl] = useState('');
  const [peerAddr, setPeerAddr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pullingList, setPullingList] = useState(false);
  const [selectedSource, setSelectedSource] = useState(
    () => snapshot?.trackerSync?.selectedSource || 'curated_bundle'
  );
  const [protocolFilter, setProtocolFilter] = useState('all');

  const trackerSources =
    snapshot?.trackerSync?.sources?.length > 0
      ? snapshot.trackerSync.sources
      : DEFAULT_TRACKER_SOURCES;
  const lastSync = snapshot?.trackerSync?.lastSync || null;
  const activeFeed =
    trackerSources.find((s) => s.id === selectedSource) || trackerSources[0];

  useEffect(() => {
    const srvSource = snapshot?.trackerSync?.selectedSource;
    if (srvSource && !pullingList) {
      setSelectedSource(srvSource);
    }
  }, [snapshot?.trackerSync?.selectedSource]);

  const handlePullPublicList = async () => {
    if (pullingList) return;
    setPullingList(true);
    try {
      await onAction({
        type: 'pullPublicTrackers',
        sourceId: selectedSource,
        protocol: protocolFilter
      });
    } finally {
      setPullingList(false);
    }
  };

  const connStatus = snapshot?.transfer?.status || 'unknown';
  const listenPort = snapshot?.prefs?.listenPort || 0;
  const extIp = snapshot?.transfer?.extIpv4 || '';

  const natBadge =
    connStatus === 'connected'
      ? { cls: 'bg-pill-lime text-pill-lime-ink', label: `NAT Open${listenPort ? ` · :${listenPort}` : ''}` }
      : connStatus === 'firewalled'
        ? { cls: 'bg-pill-amber text-pill-amber-ink', label: `NAT Firewalled${listenPort ? ` · :${listenPort}` : ''}` }
        : { cls: 'bg-pill-neutral text-pill-neutral-ink', label: `NAT ${connStatus}` };

  const st = snapshot?.storage || {};
  const driveLabel = st.driveRoot ? `Drive ${st.driveRoot.replace(/\\+$/, '')}` : 'Storage';
  const storageBadge =
    st.unpackHeadroom === 'low_dl'
      ? {
          cls: 'bg-pill-coral text-pill-coral-ink',
          text: `${driveLabel} · ${formatBytes(st.freeBytes)} free (low for remaining DL)`
        }
      : st.unpackHeadroom === 'tight_unpack'
        ? {
            cls: 'bg-pill-amber text-pill-amber-ink',
            text: `${driveLabel} · ${formatBytes(st.freeBytes)} free (+${formatBytes(st.afterDlFreeBytes)} after DL · tight unpack)`
          }
        : st.freeBytes > 0
          ? {
              cls: 'bg-pill-lime text-pill-lime-ink',
              text: `${driveLabel} · ${formatBytes(st.freeBytes)} free (+${formatBytes(st.afterDlFreeBytes)} after DL)`
            }
          : null;

  const md5 = snapshot?.md5Summary || { verified: 0, total: 0, verifying: null, mismatch: 0 };
  const trackers = snapshot?.trackers || [];
  const workingTrackers = trackers.filter((t) => t.status === 2).length;
  const peers = snapshot?.peers || [];

  const handleAddTracker = async (e) => {
    e.preventDefault();
    if (!trackerUrl.trim()) return;
    setBusy(true);
    try {
      await onAction({ type: 'addTracker', url: trackerUrl.trim() });
      setTrackerUrl('');
    } finally {
      setBusy(false);
    }
  };

  const handleAddPeer = async (e) => {
    e.preventDefault();
    if (!peerAddr.trim()) return;
    setBusy(true);
    try {
      await onAction({ type: 'addPeer', peer: peerAddr.trim() });
      setPeerAddr('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="System storage, NAT reachability, trackers, and peer inspector"
      className="flex flex-col rounded-[20px] bg-surface px-5 py-3.5 text-ink"
    >
      <NumberFlowGroup>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            title={extIp ? `External IPv4: ${extIp}` : 'BitTorrent incoming port reachability'}
            className={`num inline-flex h-[28px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ${natBadge.cls}`}
          >
            <Radio size={12} strokeWidth={1.75} />
            <span>{natBadge.label}</span>
          </span>

          {storageBadge && (
            <span
              title="Real-time target drive headroom for download completion and repack extraction"
              className={`num inline-flex h-[28px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ${storageBadge.cls}`}
            >
              <HardDrive size={12} strokeWidth={1.75} />
              <span>{storageBadge.text}</span>
            </span>
          )}

          <span className="num inline-flex h-[28px] items-center gap-1.5 rounded-full bg-raised px-3 text-[12px] text-muted">
            <span>
              I/O queue <NumberFlow value={st.queuedIoJobs || 0} className="num" /> · Buffer {formatBytes(st.bufferBytes || 0)}
            </span>
          </span>

          {md5.total > 0 && (
            <span
              className={`num inline-flex h-[28px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ${
                md5.mismatch > 0
                  ? 'bg-pill-coral text-pill-coral-ink'
                  : md5.verified > 0
                    ? 'bg-pill-lime text-pill-lime-ink'
                    : 'bg-pill-cyan text-pill-cyan-ink'
              }`}
            >
              <ShieldCheck size={12} strokeWidth={1.75} />
              <span>
                MD5 <NumberFlow value={md5.verified || 0} plugins={[continuous]} className="num" />/{md5.total} verified{md5.verifying ? ` (${md5.verifying})` : ''}
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={pullingList}
            title="Open public BitTorrent tracker lists (ngosang, newTrackon, XIU2, mrgusux, torrenttrackerslist) or pull fresh trackers"
            onClick={() => {
              if (!open) {
                onToggleOpen();
              } else {
                handlePullPublicList();
              }
            }}
            className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-pill-cyan px-3 text-[12px] font-medium text-pill-cyan-ink hover:brightness-110 disabled:opacity-50"
          >
            {pullingList ? (
              <RefreshCw size={12} strokeWidth={1.75} className="animate-spin" />
            ) : (
              <Download size={12} strokeWidth={1.75} />
            )}
            <span>{pullingList ? 'Pulling…' : open ? 'Pull Fresh' : 'Public Lists'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            aria-expanded={open}
            onClick={onToggleOpen}
            className={`num inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ${
              open ? 'bg-ink text-ground' : 'bg-raised text-ink hover:bg-active'
            }`}
          >
            <span>
              Trackers &amp; Peers (<NumberFlow value={workingTrackers} className="num" /> active)
            </span>
            <ChevronDown
              size={13}
              strokeWidth={1.75}
              className={`transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            aria-pressed={alertsEnabled}
            title="Play audio chime and browser notification when archives verify or download completes"
            onClick={onToggleAlerts}
            className={`inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ${
              alertsEnabled ? 'bg-pill-cyan text-pill-cyan-ink' : 'bg-raised text-muted hover:bg-active hover:text-ink'
            }`}
          >
            {alertsEnabled ? <Bell size={12} strokeWidth={1.75} /> : <BellOff size={12} strokeWidth={1.75} />}
            <span>{alertsEnabled ? 'Chime on' : 'Chime'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            title="Toggle fullscreen OLED Cinema HUD [F]"
            onClick={onToggleFullscreen}
            className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[12px] font-medium text-muted hover:bg-active hover:text-ink"
          >
            {isFullscreen ? <Minimize2 size={12} strokeWidth={1.75} /> : <Maximize2 size={12} strokeWidth={1.75} />}
            <span>{isFullscreen ? 'Exit HUD' : 'HUD [F]'}</span>
          </motion.button>
        </div>
      </div>
      </NumberFlowGroup>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <div className="mt-3.5 grid grid-cols-1 gap-3.5 border-t border-rule pt-3.5 lg:grid-cols-2">
              {/* Left Column: Public Tracker Lists + Live Trackers */}
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[14px] font-medium">
                    Announce trackers &amp; public lists ({workingTrackers}/{trackers.length} working)
                  </h3>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => onAction({ type: 'torrentControl', op: 'recheck' })}
                    className="inline-flex h-[26px] cursor-pointer items-center gap-1 rounded-full bg-raised px-2.5 text-[12px] font-medium text-ink hover:bg-active"
                  >
                    <RefreshCw size={11} strokeWidth={1.75} />
                    <span>Force SHA-1 recheck</span>
                  </motion.button>
                </div>

                {/* Active Public Tracker Lists Sync Box */}
                <div className="flex flex-col gap-2 rounded-xl bg-ground p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-ink">Active public tracker feeds</span>
                      {activeFeed?.cadence && (
                        <span className="inline-flex h-[20px] items-center rounded-full bg-pill-cyan px-2 text-[12px] font-medium text-pill-cyan-ink">
                          {activeFeed.cadence}
                        </span>
                      )}
                    </div>

                    {activeFeed?.homepage && (
                      <a
                        href={activeFeed.homepage}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink"
                      >
                        <span>Feed source</span>
                        <ExternalLink size={11} strokeWidth={1.75} />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Select active public BitTorrent tracker list"
                      value={selectedSource}
                      disabled={pullingList}
                      onChange={(e) => setSelectedSource(e.target.value)}
                      className="h-[32px] min-w-[210px] flex-1 rounded-full border border-control bg-surface px-3 text-[13px] text-ink"
                    >
                      {trackerSources.map((src) => (
                        <option key={src.id} value={src.id}>
                          {src.label}
                        </option>
                      ))}
                    </select>

                    <div
                      role="group"
                      aria-label="Tracker announce protocol filter"
                      className="inline-flex rounded-full bg-raised p-0.5"
                    >
                      {PROTOCOL_FILTERS.map((pf) => {
                        const isSel = protocolFilter === pf.id;
                        return (
                          <button
                            key={pf.id}
                            type="button"
                            onClick={() => setProtocolFilter(pf.id)}
                            className={`inline-flex h-[28px] cursor-pointer items-center rounded-full px-2.5 text-[12px] font-medium transition-colors ${
                              isSel ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                            }`}
                          >
                            {pf.label}
                          </button>
                        );
                      })}
                    </div>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      disabled={pullingList}
                      onClick={handlePullPublicList}
                      className="inline-flex h-[32px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-pill-lime px-3.5 text-[12px] font-medium text-pill-lime-ink hover:brightness-110 disabled:opacity-50"
                    >
                      {pullingList ? (
                        <RefreshCw size={12} strokeWidth={1.75} className="animate-spin" />
                      ) : (
                        <Download size={12} strokeWidth={1.75} />
                      )}
                      <span>{pullingList ? 'Pulling…' : 'Pull Fresh'}</span>
                    </motion.button>
                  </div>

                  <p className="text-[12px] text-faint">
                    {activeFeed?.notes}
                  </p>

                  {lastSync && (
                    <div className="num flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-1.5 text-[12px] text-muted">
                      <span>
                        Last pull <span className="text-ink">{lastSync.time}</span> · {lastSync.sourceLabel}
                        {lastSync.protocol && lastSync.protocol !== 'all' ? ` (${lastSync.protocol.toUpperCase()})` : ''}
                      </span>
                      <span className="text-lime">
                        +{lastSync.added} new ({lastSync.totalCandidates} unique · {lastSync.feedsSucceeded}/{lastSync.feedsTotal} feeds)
                      </span>
                    </div>
                  )}
                </div>

                <form onSubmit={handleAddTracker} className="flex gap-2" autoComplete="off">
                  <input
                    type="text"
                    value={trackerUrl}
                    onChange={(e) => setTrackerUrl(e.target.value)}
                    disabled={busy}
                    placeholder="Add udp:// or https:// tracker announce URL"
                    aria-label="Custom tracker announce URL"
                    className="h-[32px] min-w-0 flex-1 rounded-full border border-control bg-ground px-3.5 text-[13px] text-ink placeholder:text-faint"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex h-[32px] cursor-pointer items-center gap-1 rounded-full bg-raised px-3 text-[12px] font-medium text-ink hover:bg-active"
                  >
                    <Plus size={12} strokeWidth={1.75} />
                    <span>Add</span>
                  </button>
                </form>

                <div className="flex max-h-[216px] flex-col overflow-y-auto rounded-xl bg-ground">
                  {[...trackers]
                    .sort((a, b) => (b.status === 2) - (a.status === 2) || b.seeds - a.seeds)
                    .map((tr, i) => {
                      const pill =
                        tr.status === 2
                          ? 'bg-pill-lime text-pill-lime-ink'
                          : tr.status === 3
                            ? 'bg-pill-cyan text-pill-cyan-ink'
                            : tr.status === 4
                              ? 'bg-pill-coral text-pill-coral-ink'
                              : 'bg-pill-neutral text-pill-neutral-ink';
                      return (
                        <div
                          key={`${tr.url}-${i}`}
                          className="flex items-center justify-between gap-2 border-b border-rule px-3 py-2 text-[12px] last:border-b-0"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className={`inline-flex h-[20px] shrink-0 items-center rounded-full px-2 font-medium ${pill}`}>
                              {tr.statusLabel}
                            </span>
                            <span className="truncate text-ink" title={tr.msg || tr.url}>
                              {tr.url}
                            </span>
                          </div>
                          <span className="num shrink-0 text-muted">
                            {tr.seeds.toLocaleString()}S / {tr.leeches.toLocaleString()}L
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Right Column: Top Connected Peers + Direct Dial & Ban */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-medium">Top active peers &amp; endpoint firewall</h3>
                  <span className="num text-[12px] text-faint">
                    Showing fastest {Math.min(25, peers.length)} of {peers.length}
                  </span>
                </div>

                <form onSubmit={handleAddPeer} className="flex gap-2" autoComplete="off">
                  <input
                    type="text"
                    value={peerAddr}
                    onChange={(e) => setPeerAddr(e.target.value)}
                    disabled={busy}
                    placeholder="Direct connect peer IP:port (e.g. 185.21.10.4:51413)"
                    aria-label="Direct peer IP and port"
                    className="h-[32px] min-w-0 flex-1 rounded-full border border-control bg-ground px-3.5 text-[13px] text-ink placeholder:text-faint"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex h-[32px] cursor-pointer items-center gap-1 rounded-full bg-raised px-3 text-[12px] font-medium text-ink hover:bg-active"
                  >
                    <Plus size={12} strokeWidth={1.75} />
                    <span>Dial</span>
                  </button>
                </form>

                <div className="flex max-h-[216px] flex-col overflow-y-auto rounded-xl bg-ground">
                  {peers.slice(0, 25).map((p) => (
                    <div
                      key={p.key}
                      className="flex items-center justify-between gap-2 border-b border-rule px-3 py-2 text-[12px] last:border-b-0"
                    >
                      <div className="flex min-w-0 flex-col">
                        <span className="num truncate font-medium text-ink">
                          [{p.countryCode}] {p.ip}:{p.port} · <span className="font-normal text-muted">{p.client} ({p.connection})</span>
                        </span>
                        <span className="num text-faint">
                          Has {(p.progress * 100).toFixed(0)}% · Down <strong className="text-lime">{formatRate(p.dlSpeed)}</strong> · Up {formatRate(p.upSpeed)}
                        </span>
                      </div>
                      <button
                        type="button"
                        title={`Ban ${p.ip}:${p.port} for this qBittorrent session`}
                        onClick={() => onAction({ type: 'banPeer', peer: `${p.ip}:${p.port}` })}
                        className="inline-flex h-[24px] shrink-0 cursor-pointer items-center gap-1 rounded-full bg-pill-coral px-2.5 text-[12px] font-medium text-pill-coral-ink hover:brightness-110"
                      >
                        <Ban size={11} strokeWidth={1.75} />
                        <span>Ban</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
