import { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import NumberFlow, { NumberFlowGroup, continuous } from '@number-flow/react';
import { Plus, Terminal, Bot, Wifi, Cable, QrCode, RotateCcw, Upload, Box, Layers } from 'lucide-react';
import { useSwarmTelemetry } from './hooks/useSwarmTelemetry';
import { FlowClock, FlowRate } from './components/FlowClock';
import { PhoneDrawer } from './components/PhoneDrawer';
import { CompassRadar } from './components/CompassRadar';
import { ThroughputChart } from './components/ThroughputChart';
import { PieceWafer } from './components/PieceWafer';
import { CopilotPanel } from './components/CopilotPanel';
import { ManifestTable } from './components/ManifestTable';
import { SwarmInspectorDrawer } from './components/SwarmInspectorDrawer';
import { MobileCompanion } from './components/MobileCompanion';
import { HorizonProgressLine } from './components/HorizonProgressLine';
import { TransferProgressBar, PROGRESS_MODES } from './components/TransferProgressBar';
import { formatBytes, formatRate, formatEtaWithLocalTime, EASE_OUT, SPRING_SNAPPY } from './lib/format';
import { resolveHome } from './lib/geo3d';
import {
  loadCockpitPrefs,
  saveCockpitPrefs,
  requestAlertPermission,
  triggerDesktopAlert,
  playTelemetryChime
} from './lib/sound';

const FusionConduit3D = lazy(() =>
  import('./components/three/FusionConduit3D').then((m) => ({ default: m.FusionConduit3D }))
);

export default function App() {
  const {
    snapshot,
    bannerError,
    needsAccessToken,
    getPairingPath,
    setBannerError,
    sendAction,
    sendCommand,
    uploadTorrent,
    addMagnet
  } = useSwarmTelemetry();

  const { code: homeCode, lat: homeLat, lon: homeLon } = snapshot?.home ?? {};
  const home = useMemo(
    () => resolveHome(homeCode === undefined ? null : { code: homeCode, lat: homeLat, lon: homeLon }),
    [homeCode, homeLat, homeLon]
  );

  const [isMobileRoute, setIsMobileRoute] = useState(() =>
    window.location.pathname.replace(/\/+$/, '') === '/mobile'
  );
  const [commandText, setCommandText] = useState('');
  const [submittingCmd, setSubmittingCmd] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [highlightedFileIndex, setHighlightedFileIndex] = useState(null);
  const [draggingFile, setDraggingFile] = useState(false);

  const savedPrefs = useRef(loadCockpitPrefs());

  const [modes, setModes] = useState(
    () =>
      savedPrefs.current?.modes || {
        globe: '3d',
        wafer: '3d',
        waterfall: '3d',
        conduit: '3d'
      }
  );
  const [progressMode, setProgressMode] = useState(
    () => savedPrefs.current?.progressMode || 'plasma'
  );
  const [historyWindow, setHistoryWindow] = useState(
    () => savedPrefs.current?.historyWindow || '90s'
  );
  const [inspectorOpen, setInspectorOpen] = useState(
    () => Boolean(savedPrefs.current?.inspectorOpen)
  );
  const [alertsEnabled, setAlertsEnabled] = useState(
    () => Boolean(savedPrefs.current?.alertsEnabled)
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [globalResetSeq, setGlobalResetSeq] = useState(0);
  const [progressHover, setProgressHover] = useState(null);

  const prevMd5VerifiedRef = useRef(null);
  const prevTorrentCompleteRef = useRef(null);

  useEffect(() => {
    saveCockpitPrefs({
      modes,
      progressMode,
      historyWindow,
      inspectorOpen,
      alertsEnabled
    });
  }, [modes, progressMode, historyWindow, inspectorOpen, alertsEnabled]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleToggleAlerts = async () => {
    const next = !alertsEnabled;
    setAlertsEnabled(next);
    if (next) {
      playTelemetryChime('verify');
      await requestAlertPermission();
    }
  };

  const setSingleMode = (key, val) => {
    setModes((prev) => ({ ...prev, [key]: val }));
  };

  const setAllModes = (val) => {
    setModes({ globe: val, wafer: val, waterfall: val, conduit: val });
    setProgressMode(val === '3d' ? 'plasma' : 'dna');
  };

  const all3D =
    modes.globe === '3d' &&
    modes.wafer === '3d' &&
    modes.waterfall === '3d' &&
    modes.conduit === '3d' &&
    progressMode === 'plasma';
  const all2D =
    modes.globe === '2d' &&
    modes.wafer === '2d' &&
    modes.waterfall === '2d' &&
    modes.conduit === '2d' &&
    progressMode !== 'plasma';

  const cmdInputRef = useRef(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    const onPop = () => {
      setIsMobileRoute(window.location.pathname.replace(/\/+$/, '') === '/mobile');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigateRoute = (toMobile) => {
    const nextPath = toMobile ? '/mobile' : '/';
    window.history.pushState({}, '', nextPath);
    setIsMobileRoute(toMobile);
  };

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        cmdInputRef.current?.focus();
        return;
      }
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === '1') setProgressMode('plasma');
      else if (k === '2') setProgressMode('dna');
      else if (k === '3') setProgressMode('vu');
      else if (k === '4') setProgressMode('geo');
      else if (k === 'r') setGlobalResetSeq((n) => n + 1);
      else if (k === 'i') setInspectorOpen((v) => !v);
      else if (k === 'f') toggleFullscreen();
      else if (k === ' ') {
        e.preventDefault();
        const cur = snapshot?.torrents?.find((t) => t.hash === snapshot?.selectedHash) || snapshot?.torrents?.[0];
        if (cur) {
          const paused = /paused|stopped/i.test(cur.state);
          sendAction({ type: 'torrentControl', op: paused ? 'resume' : 'pause' });
        }
      }
    };

    const onDragEnter = (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        dragDepthRef.current += 1;
        setDraggingFile(true);
      }
    };
    const onDragOver = (e) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    };
    const onDragLeave = () => {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDraggingFile(false);
    };
    const onDrop = async (e) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setDraggingFile(false);
      const file = [...(e.dataTransfer?.files || [])].find((x) => x.name.toLowerCase().endsWith('.torrent'));
      if (file) {
        uploadTorrent(file).catch((err) => setBannerError(err.message));
      } else {
        const text = (e.dataTransfer?.getData('text/plain') || '').trim();
        if (text.startsWith('magnet:?')) {
          addMagnet(text).catch((err) => setBannerError(err.message));
        }
      }
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [uploadTorrent, addMagnet, setBannerError, snapshot, sendAction]);

  // Fire chime & notification on MD5 verification milestones or 100% torrent completion
  useEffect(() => {
    const md5Done = snapshot?.md5Summary?.verified ?? null;
    if (md5Done !== null) {
      if (alertsEnabled && prevMd5VerifiedRef.current !== null && md5Done > prevMd5VerifiedRef.current) {
        triggerDesktopAlert(
          'Archive MD5 Verified',
          `${md5Done} of ${snapshot.md5Summary.total} payload archive(s) passed checksum verification.`,
          'verify'
        );
      }
      prevMd5VerifiedRef.current = md5Done;
    }

    const cur = snapshot?.torrents?.find((t) => t.hash === snapshot?.selectedHash) || snapshot?.torrents?.[0];
    if (cur) {
      const done = cur.progress >= 1;
      if (alertsEnabled && prevTorrentCompleteRef.current === false && done) {
        triggerDesktopAlert('Transfer 100% Complete', `${cur.name} finished downloading.`, 'complete');
      }
      prevTorrentCompleteRef.current = done;
    }
  }, [snapshot, alertsEnabled]);

  if (needsAccessToken) {
    return (
      <main className="grid min-h-screen place-items-center bg-ground p-4 text-ink">
        <form method="get" action={isMobileRoute ? '/mobile' : '/'} className="flex w-full max-w-sm flex-col gap-3 rounded-xl bg-surface p-5">
          <label htmlFor="access-token" className="text-lg font-medium">Enter access token</label>
          <input id="access-token" name="token" type="password" autoComplete="current-password" required className="rounded-lg border border-control bg-raised px-3 py-2" />
          <button type="submit" className="rounded-lg bg-ink px-3 py-2 font-medium text-ground">Continue</button>
        </form>
      </main>
    );
  }

  if (isMobileRoute) {
    return (
      <MotionConfig reducedMotion="user">
        <MobileCompanion
          snapshot={snapshot}
          home={home}
          bannerError={bannerError}
          onAction={sendAction}
          onCommand={sendCommand}
          onSwitchToDesktop={() => navigateRoute(false)}
        />
      </MotionConfig>
    );
  }

  const eth = snapshot?.netMerge?.adapters?.find((a) => a.lane === 'ethernet');
  const hot = snapshot?.netMerge?.adapters?.find((a) => a.lane === 'hotspot');
  const qbitDlMbps = ((snapshot?.transfer?.dlSpeed || 0) * 8) / 1e6;
  const qbitUpMbps = ((snapshot?.transfer?.upSpeed || 0) * 8) / 1e6;

  const nmOn = Boolean(snapshot?.netMerge?.active);
  const netMergeAvailable = snapshot?.netMergeAvailable !== false;
  const dualLinkAvailable = netMergeAvailable && Boolean(snapshot?.netMerge?.dualLinkAvailable || (eth && hot));
  const dualLinkActive = Boolean(snapshot?.netMerge?.dualLinkActive ?? (nmOn && dualLinkAvailable));
  const showDualConduit = dualLinkActive || dualLinkAvailable;

  const primaryLinkName = snapshot?.netMerge?.primaryLink?.name || 'Ethernet';
  const primaryLinkIp = snapshot?.netMerge?.primaryLink?.v4 || '';

  const ethMbpsVal = eth ? eth.downMbps : qbitDlMbps;
  const hotMbpsVal = hot ? hot.downMbps : 0;
  const combinedMbps = (eth || hot) ? (ethMbpsVal + hotMbpsVal) : qbitDlMbps;
  const autoOn = Boolean(snapshot?.autopilotEnabled);

  // Clean 2D proportion bars (zero fake cyan sliver when Hotspot is 0)
  const dualBarEth = ethMbpsVal > 0.01 ? ethMbpsVal : (hotMbpsVal > 0.01 ? 0 : 1);
  const dualBarHot = hotMbpsVal > 0.01 ? hotMbpsVal : 0;
  const singleBarDown = Math.max(0.08, ethMbpsVal);
  const singleBarUp = qbitUpMbps > 0.02 ? qbitUpMbps : 0;

  const activeTorrent = snapshot?.torrents?.find((t) => t.hash === snapshot?.selectedHash) || snapshot?.torrents?.[0];
  const doneBytes = activeTorrent ? activeTorrent.size * activeTorrent.progress : 0;

  const ethGiB = ((snapshot?.metering?.ethBytes || 0) / (1024 ** 3)).toFixed(2);
  const hotGiB = (snapshot?.metering?.hotspotGiB || 0).toFixed(2);
  const capGiB = snapshot?.metering?.hotspotCapGiB || 0;
  const sessionDlBytes = snapshot?.transfer?.dlData || snapshot?.metering?.ethBytes || 0;
  const sessionUpBytes = snapshot?.transfer?.upData || 0;

  const statusMessage =
    bannerError ||
    (snapshot && !snapshot.qbitOnline
      ? `qBittorrent local API unreachable: ${snapshot.error || 'Verify qBittorrent is running on port 18080'}`
      : '');

  const largestFile = snapshot?.files?.reduce((largest, file) => !largest || file.size > largest.size ? file : largest, null);
  const ruleTarget = largestFile?.shortName || 'torrent';
  const ruleAction = showDualConduit ? 'hotspot' : 'torrent';
  const cmdPlaceholder = `Paste magnet:?, ask 'why slow?', or set rule ('when ${ruleTarget} finishes pause ${ruleAction}') [Ctrl+K]`;

  const handleCommandSubmit = async (e) => {
    e.preventDefault();
    if (!commandText.trim()) return;
    setSubmittingCmd(true);
    try {
      await sendCommand(commandText.trim());
      setCommandText('');
    } finally {
      setSubmittingCmd(false);
      cmdInputRef.current?.focus();
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh bg-ground text-ink">
        <HorizonProgressLine
          progress={activeTorrent?.progress || 0}
          dlSpeedMbps={combinedMbps}
        />
        <AnimatePresence>
          {draggingFile && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: EASE_OUT }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-10"
            >
              <div className="flex flex-col items-center gap-2 rounded-[20px] border border-cyan bg-surface px-10 py-8 text-center">
                <Upload size={22} strokeWidth={1.75} className="text-cyan" />
                <h2 className="text-[16px] font-medium">Drop .torrent file to queue transfer</h2>
                <p className="text-[14px] text-muted">Swarm Cockpit forwards the payload directly into local qBittorrent.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <header className="grid min-h-[64px] grid-cols-1 items-center gap-3.5 border-b border-rule bg-ground px-4 py-3 md:px-7 xl:grid-cols-[minmax(0,1fr)_auto] min-[112rem]:grid-cols-[auto_minmax(320px,1fr)_auto]">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5 xl:col-start-1 xl:row-start-1">
            <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" className="shrink-0">
              <rect x="1" y="1" width="9" height="9" rx="2.5" fill="#c6f24e" />
              <rect x="12" y="1" width="9" height="9" rx="2.5" fill="#38bdf8" />
              <rect x="1" y="12" width="9" height="9" rx="2.5" fill="#f5b041" />
              <rect x="12" y="12" width="9" height="9" rx="2.5" fill="#f06277" />
            </svg>
            <h1 className="whitespace-nowrap text-[20px] font-semibold tracking-[-0.02em]">Swarm Cockpit</h1>
            {snapshot?.demo && (
              <span title="Synthetic data from the built-in demo qBittorrent. Start without --demo to connect your own." className="shrink-0 rounded-full border border-amber/40 bg-amber/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-amber">Demo data</span>
            )}

            <select
              aria-label="Active transfer"
              value={snapshot?.selectedHash || ''}
              onChange={(e) => sendAction({ type: 'selectTorrent', hash: e.target.value })}
              className="h-[36px] max-w-[170px] cursor-pointer rounded-full border border-control bg-surface px-3.5 text-[14px] text-ink sm:max-w-[210px]"
            >
              {!snapshot?.torrents?.length ? (
                <option value="">Loading active swarm…</option>
              ) : (
                snapshot.torrents.map((t) => (
                  <option key={t.hash} value={t.hash}>{t.name}</option>
                ))
              )}
            </select>

            <label
              htmlFor="torrentUploadInput"
              className="inline-flex h-[32px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-active"
            >
              <Plus size={14} strokeWidth={1.75} />
              <span>Add .torrent</span>
            </label>
            <input
              id="torrentUploadInput"
              type="file"
              accept=".torrent"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) uploadTorrent(f).catch((err) => setBannerError(err.message));
                e.target.value = '';
              }}
            />
          </div>

          <form onSubmit={handleCommandSubmit} className="flex min-w-0 items-center gap-2 xl:col-span-2 xl:row-start-2 min-[112rem]:col-span-1 min-[112rem]:col-start-2 min-[112rem]:row-start-1" autoComplete="off">
            <div className="relative flex min-w-0 flex-1 items-center">
              <Terminal size={14} strokeWidth={1.75} className="pointer-events-none absolute left-3.5 text-faint" />
              <input
                ref={cmdInputRef}
                type="text"
                value={commandText}
                onChange={(e) => setCommandText(e.target.value)}
                disabled={submittingCmd}
                aria-label="Command, conditional trigger, diagnostic question, or magnet URI"
                placeholder={cmdPlaceholder}
                className="h-[36px] w-full min-w-0 rounded-full border border-control bg-surface pl-9 pr-4 text-[14px] text-ink placeholder:text-faint hover:border-muted disabled:opacity-45"
              />
            </div>
            <motion.button
              type="submit"
              whileTap={{ scale: 0.97 }}
              disabled={submittingCmd}
              className="inline-flex h-[36px] cursor-pointer items-center justify-center rounded-full bg-ink px-4 text-[14px] font-semibold text-ground hover:bg-[#e6e6e6] disabled:opacity-45"
            >
              Execute
            </motion.button>
          </form>

          <div className="flex flex-wrap items-center gap-2 xl:col-start-2 xl:row-start-1 xl:justify-end min-[112rem]:col-start-3">
            <div
              className="inline-flex rounded-full bg-raised p-0.5"
              role="group"
              aria-label="Global 3D WebGL or 2D Canvas engine switch"
            >
              {[
                { id: '3d', label: 'All 3D', active: all3D, Icon: Box },
                { id: '2d', label: 'All 2D', active: all2D, Icon: Layers }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAllModes(opt.id)}
                  className={`relative inline-flex h-[32px] cursor-pointer items-center gap-1 rounded-full px-2.5 text-[13px] font-medium transition-colors ${
                    opt.active ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                  }`}
                >
                  {opt.active && (
                    <motion.span
                      layoutId="globalRenderModeIndicator"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-full bg-ink"
                    />
                  )}
                  <opt.Icon size={13} strokeWidth={1.75} className="relative z-10" />
                  <span className="relative z-10">{opt.label}</span>
                </button>
              ))}
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              aria-pressed={autoOn}
              onClick={() => sendAction({ type: 'toggleAutopilot', enabled: !autoOn })}
              className={`inline-flex h-[36px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium ${
                autoOn ? 'bg-pill-lime text-pill-lime-ink' : 'bg-raised text-muted hover:bg-active hover:text-ink'
              }`}
            >
              <Bot size={15} strokeWidth={1.75} />
              <span>{autoOn ? 'Autopilot on' : 'Autopilot off'}</span>
            </motion.button>

            {showDualConduit ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                aria-pressed={nmOn}
                onClick={() => sendAction({ type: 'toggleNetMerge', enable: !nmOn })}
                className={`inline-flex h-[36px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium ${
                  nmOn ? 'bg-pill-cyan text-pill-cyan-ink' : 'bg-raised text-ink hover:bg-active'
                }`}
              >
                <Wifi size={15} strokeWidth={1.75} />
                <span>{nmOn ? 'Dual-link on' : 'Enable dual-link'}</span>
              </motion.button>
            ) : (
              <span
                title={netMergeAvailable ? 'Connect Wi-Fi or USB hotspot to enable dual-link bonding.' : 'net-merge is unavailable'}
                className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-raised px-3.5 text-[13px] font-medium text-muted"
              >
                <Cable size={14} strokeWidth={1.75} className="text-lime" />
                <span>Single link · {primaryLinkName}</span>
              </span>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              aria-expanded={phoneOpen}
              onClick={() => setPhoneOpen((v) => !v)}
              className={`inline-flex h-[36px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium ${
                phoneOpen ? 'bg-pill-cyan text-pill-cyan-ink' : 'bg-raised text-ink hover:bg-active'
              }`}
            >
              <QrCode size={15} strokeWidth={1.75} />
              <span>Phone QR</span>
            </motion.button>

            <FlowClock
              timeStr={snapshot?.time || '--:--:--'}
              className="pl-1 text-[14px] text-muted"
            />
          </div>
        </header>

        <PhoneDrawer
          open={phoneOpen}
          endpoints={snapshot?.companionEndpoints || []}
          tokenRequired={snapshot?.tokenRequired}
          getPairingPath={getPairingPath}
          onOpenMobileView={() => navigateRoute(true)}
        />

        {statusMessage && (
          <div role="status" className="mx-4 mt-3.5 rounded-xl bg-pill-coral px-4 py-2.5 text-[14px] text-pill-coral-ink md:mx-7">
            {statusMessage}
          </div>
        )}

        <main className="mx-auto flex max-w-[1400px] flex-col gap-3.5 px-4 pb-9 pt-3.5 md:px-7">
          <NumberFlowGroup>
            <section
              aria-label="Live throughput and link measurements"
              className="grid grid-cols-1 rounded-[20px] bg-surface sm:grid-cols-2 xl:grid-cols-4"
            >
              <div className="flex flex-col justify-between gap-2 border-b border-rule p-5 sm:border-r xl:border-b-0">
                <span className="text-[14px] font-medium text-muted">
                  {dualLinkActive ? 'Combined download' : `${primaryLinkName} download`}
                </span>
                <div className="flex items-baseline gap-1.5">
                  <NumberFlow
                    value={Number.isFinite(combinedMbps) ? combinedMbps : 0}
                    format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                    willChange
                    className="num text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink"
                  />
                  <span className="text-[14px] text-muted">Mbit/s</span>
                </div>
                <span className="num truncate text-[13px] text-faint">
                  Payload <FlowRate bytesPerSec={snapshot?.transfer?.dlSpeed || 0} /> down,{' '}
                  <FlowRate bytesPerSec={snapshot?.transfer?.upSpeed || 0} /> up
                </span>
              </div>

            <div className="flex flex-col justify-between gap-2 border-b border-rule p-5 xl:border-b-0 xl:border-r">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[14px] font-medium text-muted">
                  {showDualConduit ? 'Dual-link conduit' : `${primaryLinkName} conduit`}
                </span>
                <div className="flex items-center gap-1">
                  <div className="inline-flex rounded-full bg-raised p-0.5" role="group" aria-label="Conduit 3D or 2D view">
                    {[
                      { id: '3d', label: '3D' },
                      { id: '2d', label: '2D' }
                    ].map((opt) => {
                      const active = modes.conduit === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSingleMode('conduit', opt.id)}
                          className={`relative inline-flex h-[24px] cursor-pointer items-center rounded-full px-2 text-[12px] font-medium transition-colors ${
                            active ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="conduitDimensionModeIndicator"
                              transition={SPRING_SNAPPY}
                              className="absolute inset-0 rounded-full bg-ink"
                            />
                          )}
                          <span className="relative z-10">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {showDualConduit ? (
                    <>
                      <select
                        aria-label="Hotspot data cap"
                        value={String(capGiB)}
                        onChange={(e) => sendAction({ type: 'setHotspotCap', capGiB: Number(e.target.value) })}
                        className="h-[26px] cursor-pointer rounded-full border border-control bg-surface px-2 text-[12px] text-ink"
                      >
                        <option value="0">No cap</option>
                        <option value="2">2 GiB</option>
                        <option value="5">5 GiB</option>
                        <option value="10">10 GiB</option>
                        <option value="20">20 GiB</option>
                        <option value="50">50 GiB</option>
                      </select>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        title="Reset session GiB counters"
                        onClick={() => sendAction({ type: 'resetMeter' })}
                        className="inline-flex h-[26px] cursor-pointer items-center gap-1 rounded-full bg-raised px-2 text-[12px] font-medium text-ink hover:bg-active"
                      >
                        <RotateCcw size={11} strokeWidth={1.75} />
                        <span>Reset</span>
                      </motion.button>
                    </>
                  ) : (
                    primaryLinkIp && (
                      <span className="num inline-flex h-[24px] items-center rounded-full bg-raised px-2.5 text-[12px] text-muted">
                        {primaryLinkIp}
                      </span>
                    )
                  )}
                </div>
              </div>

              {showDualConduit ? (
                <div className="flex justify-between gap-2 text-[14px]">
                  <span>
                    <NumberFlow
                      value={Number.isFinite(ethMbpsVal) ? ethMbpsVal : 0}
                      format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                      willChange
                      className="num font-semibold text-lime"
                    />{' '}
                    <span className="text-[12px] text-muted">Mbit/s Eth</span>
                  </span>
                  <span>
                    <NumberFlow
                      value={Number.isFinite(hotMbpsVal) ? hotMbpsVal : 0}
                      format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                      willChange
                      className="num font-semibold text-cyan"
                    />{' '}
                    <span className="text-[12px] text-muted">Mbit/s Hot</span>
                  </span>
                </div>
              ) : (
                <div className="flex justify-between gap-2 text-[14px]">
                  <span>
                    <NumberFlow
                      value={Number.isFinite(ethMbpsVal) ? ethMbpsVal : 0}
                      format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                      willChange
                      className="num font-semibold text-lime"
                    />{' '}
                    <span className="text-[12px] text-muted">Mbit/s down</span>
                  </span>
                  <span>
                    <NumberFlow
                      value={Number.isFinite(qbitUpMbps) ? qbitUpMbps : 0}
                      format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                      willChange
                      className="num font-semibold text-amber"
                    />{' '}
                    <span className="text-[12px] text-muted">Mbit/s up</span>
                  </span>
                </div>
              )}

              {modes.conduit === '3d' ? (
                <Suspense fallback={<div className="h-[42px] w-full rounded-lg bg-ground" />}>
                  <FusionConduit3D
                    ethMbps={ethMbpsVal}
                    hotMbps={hotMbpsVal}
                    upMbps={qbitUpMbps}
                    dualLink={dualLinkActive}
                  />
                </Suspense>
              ) : showDualConduit ? (
                <div className="flex h-2 gap-[3px] overflow-hidden rounded-full bg-raised" aria-hidden="true">
                  {dualBarEth > 0 && <div className="bg-lime" style={{ flexGrow: dualBarEth }} />}
                  {dualBarHot > 0 && <div className="bg-cyan" style={{ flexGrow: dualBarHot }} />}
                </div>
              ) : (
                <div className="flex h-2 gap-[3px] overflow-hidden rounded-full bg-raised" aria-hidden="true">
                  <div className="bg-lime" style={{ flexGrow: singleBarDown }} />
                  {singleBarUp > 0 && <div className="bg-amber" style={{ flexGrow: singleBarUp }} />}
                </div>
              )}

              <span className="num truncate text-[13px] text-faint">
                {showDualConduit
                  ? `Hotspot ${hotGiB} GiB${capGiB > 0 ? ` / ${capGiB} GiB` : ''}, Ethernet ${ethGiB} GiB`
                  : `Session ${formatBytes(sessionDlBytes)} down, ${formatBytes(sessionUpBytes)} up`}
              </span>
            </div>

            <div className="flex flex-col justify-between gap-2 border-b border-rule p-5 sm:border-b-0 sm:border-r">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-[14px] font-medium text-muted">Transfer completion</span>
                <div
                  className="inline-flex rounded-full bg-raised p-0.5"
                  role="group"
                  aria-label="Progress bar visualization mode"
                >
                  {PROGRESS_MODES.map((opt) => {
                    const active = progressMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setProgressMode(opt.id);
                          setProgressHover(null);
                        }}
                        className={`relative inline-flex h-[24px] cursor-pointer items-center rounded-full px-2 text-[12px] font-medium transition-colors ${
                          active ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="transferProgressModeIndicator"
                            transition={SPRING_SNAPPY}
                            className="absolute inset-0 rounded-full bg-ink"
                          />
                        )}
                        <span className="relative z-10">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-1">
                  <NumberFlow
                    value={activeTorrent ? activeTorrent.progress * 100 : 0}
                    format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                    plugins={[continuous]}
                    willChange
                    className="num text-[18px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink"
                  />
                  <span className="text-[12px] text-muted">%</span>
                </div>
                <span className="num text-[12px] text-muted">
                  <NumberFlow
                    value={snapshot?.pieces?.counts?.done || 0}
                    plugins={[continuous]}
                    willChange
                    className="num"
                  />{' '}
                  / {(snapshot?.pieces?.total || 0).toLocaleString()} pcs
                </span>
              </div>

              <TransferProgressBar
                mode={progressMode}
                progress={activeTorrent?.progress || 0}
                dlSpeedMbps={combinedMbps}
                dlSpeedBytes={snapshot?.transfer?.dlSpeed || 0}
                totalSize={activeTorrent?.size || 0}
                pieces={snapshot?.pieces}
                files={snapshot?.files || []}
                peers={snapshot?.peers || []}
                onHoverInfo={setProgressHover}
                heightClass="h-[42px]"
              />

              <span className="num truncate text-[13px] text-faint">
                {progressHover ||
                  (activeTorrent
                    ? `${formatBytes(doneBytes)} / ${formatBytes(activeTorrent.size)}, ${formatEtaWithLocalTime(activeTorrent.eta)}`
                    : '0 B / 0 B')}
              </span>
            </div>

            <div className="flex flex-col justify-between gap-2 p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-medium text-muted">Geo-swarm &amp; binding</span>
                <select
                  aria-label="qBittorrent network interface"
                  value={snapshot?.prefs?.interfaceId || ''}
                  onChange={(e) => {
                    const opt = e.target.options[e.target.selectedIndex];
                    sendAction({
                      type: 'setInterface',
                      interfaceId: e.target.value,
                      interfaceName: e.target.value ? opt.textContent : ''
                    });
                  }}
                  className="h-[28px] max-w-[136px] cursor-pointer rounded-full border border-control bg-surface px-2.5 text-[13px] text-ink"
                >
                  <option value="">Any interface</option>
                  {(snapshot?.interfaces || []).map((item) => (
                    <option key={item.value} value={item.value}>{item.name}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-baseline gap-1.5">
                <NumberFlow
                  value={snapshot?.peerTotals?.connected || 0}
                  willChange
                  className="num text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink"
                />
                <span className="text-[14px] text-muted">peers</span>
              </div>

              <span className="num truncate text-[13px] text-faint">
                <NumberFlow value={snapshot?.peerTotals?.activeDl || 0} className="num" /> sending,{' '}
                <NumberFlow value={snapshot?.peerTotals?.stalled60s || 0} className="num" /> stalled, DHT{' '}
                <NumberFlow value={snapshot?.transfer?.dhtNodes || 0} className="num" />
              </span>
            </div>
            </section>
          </NumberFlowGroup>

          <SwarmInspectorDrawer
            snapshot={snapshot}
            open={inspectorOpen}
            onToggleOpen={() => setInspectorOpen((v) => !v)}
            alertsEnabled={alertsEnabled}
            onToggleAlerts={handleToggleAlerts}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
            onAction={sendAction}
          />

          <section
            aria-label="Geographic peer globe and interactive silicon wafer"
            className="grid grid-cols-1 items-start gap-3.5 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
          >
            <article className="flex min-w-0 flex-col gap-3 rounded-[20px] bg-surface p-5 text-ink">
              <CompassRadar
                snapshot={snapshot}
                home={home}
                onAction={sendAction}
                mode={modes.globe}
                onModeChange={(m) => setSingleMode('globe', m)}
                dualLinkActive={dualLinkActive}
                primaryLinkName={primaryLinkName}
                externalResetSeq={globalResetSeq}
              />
              <ThroughputChart
                history={snapshot?.history || []}
                historyWindows={snapshot?.historyWindows}
                windowKey={historyWindow}
                onWindowChange={setHistoryWindow}
                dualLinkActive={dualLinkActive}
                primaryLinkName={primaryLinkName}
                mode={modes.waterfall}
                onModeChange={(m) => setSingleMode('waterfall', m)}
                resetSeq={globalResetSeq}
              />
            </article>

            <article className="flex min-w-0 flex-col gap-3 rounded-[20px] bg-surface p-5 text-ink">
              <PieceWafer
                pieces={snapshot?.pieces}
                files={snapshot?.files || []}
                activeTorrent={activeTorrent}
                highlightedFileIndex={highlightedFileIndex}
                onHighlightFile={setHighlightedFileIndex}
                onAction={sendAction}
                mode={modes.wafer}
                onModeChange={(m) => setSingleMode('wafer', m)}
                externalResetSeq={globalResetSeq}
              />
              <CopilotPanel
                rules={snapshot?.automationRules || []}
                logs={snapshot?.copilotLog || []}
                dualLinkAvailable={showDualConduit}
                onCommand={sendCommand}
                onAction={sendAction}
              />
            </article>
          </section>

          <ManifestTable
            files={snapshot?.files || []}
            pieces={snapshot?.pieces}
            findings={snapshot?.securityFindings || []}
            highlightedFileIndex={highlightedFileIndex}
            onHighlightFile={setHighlightedFileIndex}
            onAction={sendAction}
          />
        </main>
      </div>
    </MotionConfig>
  );
}
