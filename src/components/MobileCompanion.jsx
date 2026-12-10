import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import NumberFlow, { NumberFlowGroup, continuous } from '@number-flow/react';
import { Wifi, WifiOff, RefreshCw, Play, Pause, Zap, Power, Monitor, Send, Box, Layers, Sun, Download } from 'lucide-react';
import { PALETTE, formatBytes, formatRate, formatEtaWithLocalTime, EASE_OUT, SPRING_SNAPPY } from '../lib/format';
import { FlowClock, FlowRate } from './FlowClock';
import { HorizonProgressLine } from './HorizonProgressLine';
import { TransferProgressBar, PROGRESS_MODES } from './TransferProgressBar';

const SwarmGlobe3D = lazy(() =>
  import('./three/SwarmGlobe3D').then((m) => ({ default: m.SwarmGlobe3D }))
);
const FusionConduit3D = lazy(() =>
  import('./three/FusionConduit3D').then((m) => ({ default: m.FusionConduit3D }))
);

export function MobileCompanion({
  snapshot,
  home,
  bannerError,
  onAction,
  onCommand,
  onSwitchToDesktop
}) {
  const [cmdText, setCmdText] = useState('');
  const [sending, setSending] = useState(false);
  const [pullingTrackers, setPullingTrackers] = useState(false);
  const [trackerSource, setTrackerSource] = useState(
    () => snapshot?.trackerSync?.selectedSource || 'curated_bundle'
  );
  const [viewMode, setViewMode] = useState('3d'); // '3d' | '2d'
  const [progressMode, setProgressMode] = useState('plasma');
  const [wakeLockOn, setWakeLockOn] = useState(false);
  const [peerReadout, setPeerReadout] = useState('Drag to orbit 3D globe or tap any peer pillar to inspect telemetry');

  const wakeLockSentinelRef = useRef(null);

  // Screen Wake Lock management for desk OLED companion display
  useEffect(() => {
    if (!wakeLockOn || !('wakeLock' in navigator)) return undefined;
    let cancelled = false;

    const acquire = async () => {
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelled) {
          sentinel.release().catch(() => {});
          return;
        }
        wakeLockSentinelRef.current = sentinel;
      } catch {
        setWakeLockOn(false);
      }
    };

    acquire();
    const onVis = () => {
      if (!document.hidden && wakeLockOn) acquire();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      wakeLockSentinelRef.current?.release?.().catch(() => {});
      wakeLockSentinelRef.current = null;
    };
  }, [wakeLockOn]);

  const canvasRef = useRef(null);
  const peersRef = useRef(new Map());
  const selectedKeyRef = useRef(null);

  useEffect(() => {
    if (viewMode !== '2d') return;
    const seen = new Set();
    for (const p of (snapshot?.peers || [])) {
      seen.add(p.key);
      const angle = typeof p.angle === 'number' ? p.angle : p.angleSeed * Math.PI * 2;
      const targetR = p.dlSpeed > 0
        ? 0.76 - Math.min(1, Math.log10(1 + p.dlSpeed / 1024) / 3.2) * 0.56
        : 0.88;
      const ex = peersRef.current.get(p.key);
      if (ex) {
        ex.targetR = targetR;
        ex.angle = angle;
        ex.peer = p;
      } else {
        peersRef.current.set(p.key, { angle, r: targetR, targetR, peer: p, x: 0, y: 0 });
      }
    }
    for (const k of peersRef.current.keys()) {
      if (!seen.has(k)) peersRef.current.delete(k);
    }
  }, [snapshot, viewMode]);

  useEffect(() => {
    if (viewMode !== '2d') return undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;

    const regionColor = (region) => {
      if (region === 'asia') return PALETTE.lime;
      if (region === 'europe') return PALETTE.cyan;
      if (region === 'americas') return PALETTE.amber;
      return PALETTE.coral;
    };

    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const ctx = canvas.getContext('2d');
      const width = rect.width;
      const height = rect.height;
      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = PALETTE.ground;
      ctx.fillRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;
      const maxR = Math.min(width, height) * 0.43;

      ctx.strokeStyle = PALETTE.rule;
      ctx.beginPath();
      ctx.moveTo(0, cy); ctx.lineTo(width, cy);
      ctx.moveTo(cx, 0); ctx.lineTo(cx, height);
      ctx.stroke();

      for (const frac of [0.3, 0.6, 0.9]) {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * frac, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.font = `500 11px ${PALETTE.font}`;
      ctx.fillStyle = PALETTE.cyan;
      ctx.fillText('Europe', 10, 17);
      ctx.fillStyle = PALETTE.lime;
      ctx.fillText('Asia / IN', width - 58, 17);
      ctx.fillStyle = PALETTE.amber;
      ctx.fillText('Americas', 10, height - 9);
      ctx.fillStyle = PALETTE.coral;
      ctx.fillText('Oceania', width - 54, height - 9);

      for (const [k, node] of peersRef.current) {
        node.r += (node.targetR - node.r) * (reduced ? 1 : 0.1);
        const px = cx + Math.cos(node.angle) * node.r * maxR;
        const py = cy + Math.sin(node.angle) * node.r * maxR;
        node.x = px;
        node.y = py;

        const p = node.peer;
        const color = regionColor(p.region);
        const isAct = p.dlSpeed > 0;
        const sel = k === selectedKeyRef.current;

        if (isAct || sel) {
          ctx.strokeStyle = sel ? PALETTE.text : color;
          ctx.globalAlpha = sel ? 0.9 : 0.25;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(cx, cy);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        ctx.fillStyle = color;
        ctx.globalAlpha = isAct ? 0.95 : 0.35;
        ctx.beginPath();
        ctx.arc(px, py, isAct ? 3.2 : 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        if (sel) {
          ctx.strokeStyle = PALETTE.text;
          ctx.beginPath();
          ctx.arc(px, py, 7, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      ctx.fillStyle = PALETTE.surface;
      ctx.strokeStyle = PALETTE.text;
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
      if (!reduced) raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [viewMode]);

  const active = snapshot?.torrents?.find((t) => t.hash === snapshot?.selectedHash) || snapshot?.torrents?.[0];
  const eth = snapshot?.netMerge?.adapters?.find((a) => a.lane === 'ethernet');
  const hot = snapshot?.netMerge?.adapters?.find((a) => a.lane === 'hotspot');
  const qbitMbps = ((snapshot?.transfer?.dlSpeed || 0) * 8) / 1e6;
  const qbitUpMbps = ((snapshot?.transfer?.upSpeed || 0) * 8) / 1e6;

  const nmOn = Boolean(snapshot?.netMerge?.active);
  const dualLinkAvailable = snapshot?.netMergeAvailable !== false && Boolean(snapshot?.netMerge?.dualLinkAvailable || (eth && hot));
  const dualLinkActive = Boolean(snapshot?.netMerge?.dualLinkActive ?? (nmOn && dualLinkAvailable));
  const showDual = dualLinkActive || dualLinkAvailable;

  const primaryLinkName = snapshot?.netMerge?.primaryLink?.name || 'Ethernet';
  const primaryLinkIp = snapshot?.netMerge?.primaryLink?.v4 || '';

  const ethVal = eth ? eth.downMbps : qbitMbps;
  const hotVal = hot ? hot.downMbps : 0;
  const combined = (eth || hot) ? (ethVal + hotVal) : qbitMbps;
  const paused = active ? /paused|stopped/i.test(active.state) : false;

  const dualEthGrow = ethVal > 0.01 ? ethVal : (hotVal > 0.01 ? 0 : 1);
  const dualHotGrow = hotVal > 0.01 ? hotVal : 0;
  const singleDownGrow = Math.max(0.08, ethVal);
  const singleUpGrow = qbitUpMbps > 0.02 ? qbitUpMbps : 0;

  const sessionDlBytes = snapshot?.transfer?.dlData || snapshot?.metering?.ethBytes || 0;
  const topStr = (snapshot?.topCountries || []).slice(0, 3).map((c) => `${c.code} ${c.count}`).join(', ');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!cmdText.trim()) return;
    setSending(true);
    try {
      await onCommand(cmdText.trim());
      setCmdText('');
    } finally {
      setSending(false);
    }
  };

  const handlePullTrackers = async () => {
    if (pullingTrackers) return;
    setPullingTrackers(true);
    try {
      await onAction({ type: 'pullPublicTrackers', sourceId: trackerSource, protocol: 'all' });
    } finally {
      setPullingTrackers(false);
    }
  };

  return (
    <div className="min-h-dvh bg-ground text-ink">
      <HorizonProgressLine
        progress={active?.progress || 0}
        dlSpeedMbps={combined}
      />
      <header className="flex min-h-[52px] flex-wrap items-center justify-between gap-2.5 border-b border-rule bg-ground px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <svg width="18" height="18" viewBox="0 0 22 22" aria-hidden="true" className="shrink-0">
            <rect x="1" y="1" width="9" height="9" rx="2.5" fill="#c6f24e" />
            <rect x="12" y="1" width="9" height="9" rx="2.5" fill="#38bdf8" />
            <rect x="1" y="12" width="9" height="9" rx="2.5" fill="#f5b041" />
            <rect x="12" y="12" width="9" height="9" rx="2.5" fill="#f06277" />
          </svg>
          <h1 className="whitespace-nowrap text-[16px] font-semibold tracking-[-0.02em]">Swarm Remote</h1>
            {snapshot?.demo && (
              <span title="Synthetic data from the built-in demo qBittorrent. Start without --demo to connect your own." className="shrink-0 rounded-full border border-amber/40 bg-amber/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-amber">Demo data</span>
            )}
          <FlowClock timeStr={snapshot?.time || '--:--:--'} className="whitespace-nowrap text-[12px] text-faint" />
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-full bg-raised p-0.5" role="group" aria-label="Mobile 3D or 2D mode">
            {[
              { id: '3d', label: '3D', Icon: Box },
              { id: '2d', label: '2D', Icon: Layers }
            ].map((opt) => {
              const isAct = viewMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setViewMode(opt.id);
                    setProgressMode(opt.id === '3d' ? 'plasma' : 'dna');
                  }}
                  className={`relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-colors ${
                    isAct ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                  }`}
                >
                  {isAct && (
                    <motion.span
                      layoutId="mobileDimensionModeIndicator"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-full bg-ink"
                    />
                  )}
                  <opt.Icon size={12} strokeWidth={1.75} className="relative z-10" />
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          {'wakeLock' in navigator && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              aria-pressed={wakeLockOn}
              onClick={() => setWakeLockOn((v) => !v)}
              className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[12px] font-medium ${
                wakeLockOn ? 'bg-pill-amber text-pill-amber-ink' : 'bg-raised text-muted'
              }`}
            >
              <Sun size={12} strokeWidth={1.75} />
              <span>{wakeLockOn ? 'Awake' : 'Keep on'}</span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={onSwitchToDesktop}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink"
          >
            <Monitor size={13} strokeWidth={1.75} />
            <span>Desktop</span>
          </motion.button>
        </div>
      </header>

      {bannerError && (
        <div role="status" className="mx-4 mt-3 rounded-xl bg-pill-coral px-3.5 py-2.5 text-[13px] text-pill-coral-ink">
          {bannerError}
        </div>
      )}

      <main className="mx-auto flex max-w-[680px] flex-col gap-3.5 px-4 py-3.5 lg:grid lg:max-w-[1240px] lg:grid-cols-2 lg:items-start">
        <section aria-label="Live speed and completion" className="flex flex-col overflow-hidden rounded-[20px] bg-surface">
          <p className="truncate border-b border-rule px-4 py-3 text-[13px] font-medium text-muted">
            {active ? active.name : 'Connecting to desktop swarm…'}
          </p>

          <NumberFlowGroup>
          <div className="grid grid-cols-2 border-b border-rule">
            <div className="flex flex-col gap-1 border-r border-rule px-4 py-3.5">
              <span className="text-[13px] font-medium text-muted">
                {dualLinkActive ? 'Combined speed' : `${primaryLinkName} speed`}
              </span>
              <div className="flex items-baseline gap-1.5">
                <NumberFlow
                  value={Number.isFinite(combined) ? combined : 0}
                  format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                  willChange
                  className="num text-[26px] font-semibold leading-[1.1] tracking-[-0.02em]"
                />
                <span className="text-[13px] text-muted">Mbit/s</span>
              </div>
              <span className="num truncate text-[13px] text-faint">
                <FlowRate bytesPerSec={snapshot?.transfer?.dlSpeed || 0} /> down,{' '}
                <FlowRate bytesPerSec={snapshot?.transfer?.upSpeed || 0} /> up
              </span>
            </div>

            <div className="flex flex-col gap-1 px-4 py-3.5">
              <span className="text-[13px] font-medium text-muted">Completion</span>
              <div className="flex items-baseline gap-1">
                <NumberFlow
                  value={active ? active.progress * 100 : 0}
                  format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  plugins={[continuous]}
                  willChange
                  className="num text-[26px] font-semibold leading-[1.1] tracking-[-0.02em]"
                />
                <span className="text-[13px] text-muted">%</span>
              </div>
              <span className="num truncate text-[13px] text-faint">
                {active ? formatEtaWithLocalTime(active.eta, true) : 'calculating window'}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2 border-b border-rule px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="num text-[12px] text-muted">
                <NumberFlow
                  value={snapshot?.pieces?.counts?.done || 0}
                  plugins={[continuous]}
                  className="num"
                />{' '}
                / {(snapshot?.pieces?.total || 0).toLocaleString()} pieces verified
              </span>
              <div className="inline-flex rounded-full bg-raised p-0.5" role="group" aria-label="Mobile progress bar mode">
                {PROGRESS_MODES.map((opt) => {
                  const isAct = progressMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setProgressMode(opt.id)}
                      className={`relative inline-flex h-[22px] cursor-pointer items-center rounded-full px-2 text-[12px] font-medium transition-colors ${
                        isAct ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                      }`}
                    >
                      {isAct && (
                        <motion.span
                          layoutId="mobileProgressModeIndicator"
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

            <TransferProgressBar
              mode={progressMode}
              progress={active?.progress || 0}
              dlSpeedMbps={combined}
              dlSpeedBytes={snapshot?.transfer?.dlSpeed || 0}
              totalSize={active?.size || 0}
              pieces={snapshot?.pieces}
              files={snapshot?.files || []}
              peers={snapshot?.peers || []}
              heightClass="h-[34px]"
            />
          </div>

          <div className="flex flex-col gap-2.5 px-4 py-3.5">
            {showDual ? (
              <div className="flex justify-between gap-2 text-[14px]">
                <span>
                  <NumberFlow
                    value={Number.isFinite(ethVal) ? ethVal : 0}
                    format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                    willChange
                    className="num font-semibold text-lime"
                  />{' '}
                  <span className="text-[13px] text-muted">Mbit/s Ethernet</span>
                </span>
                <span>
                  <NumberFlow
                    value={Number.isFinite(hotVal) ? hotVal : 0}
                    format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                    willChange
                    className="num font-semibold text-cyan"
                  />{' '}
                  <span className="text-[13px] text-muted">Mbit/s Hotspot</span>
                </span>
              </div>
            ) : (
              <div className="flex justify-between gap-2 text-[14px]">
                <span>
                  <NumberFlow
                    value={Number.isFinite(ethVal) ? ethVal : 0}
                    format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                    willChange
                    className="num font-semibold text-lime"
                  />{' '}
                  <span className="text-[13px] text-muted">Mbit/s down</span>
                </span>
                <span>
                  <NumberFlow
                    value={Number.isFinite(qbitUpMbps) ? qbitUpMbps : 0}
                    format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                    willChange
                    className="num font-semibold text-amber"
                  />{' '}
                  <span className="text-[13px] text-muted">Mbit/s up</span>
                </span>
              </div>
            )}

            {viewMode === '3d' ? (
              <Suspense fallback={<div className="h-[42px] w-full rounded-lg bg-ground" />}>
                <FusionConduit3D
                  ethMbps={ethVal}
                  hotMbps={hotVal}
                  upMbps={qbitUpMbps}
                  dualLink={dualLinkActive}
                />
              </Suspense>
            ) : showDual ? (
              <div className="flex h-1.5 gap-[3px] overflow-hidden rounded-full bg-raised" aria-hidden="true">
                {dualEthGrow > 0 && <div className="bg-lime" style={{ flexGrow: dualEthGrow }} />}
                {dualHotGrow > 0 && <div className="bg-cyan" style={{ flexGrow: dualHotGrow }} />}
              </div>
            ) : (
              <div className="flex h-1.5 gap-[3px] overflow-hidden rounded-full bg-raised" aria-hidden="true">
                <div className="bg-lime" style={{ flexGrow: singleDownGrow }} />
                {singleUpGrow > 0 && <div className="bg-amber" style={{ flexGrow: singleUpGrow }} />}
              </div>
            )}

            {showDual ? (
              <div className="flex items-center justify-between gap-2">
                <span className="num text-[13px] text-faint">
                  Hotspot {(snapshot?.metering?.hotspotGiB || 0).toFixed(2)} GiB used
                  {snapshot?.metering?.hotspotCapGiB > 0 ? ` / ${snapshot.metering.hotspotCapGiB} GiB` : ''}
                </span>

                <select
                  aria-label="Hotspot data cap"
                  value={String(snapshot?.metering?.hotspotCapGiB || 0)}
                  onChange={(e) => onAction({ type: 'setHotspotCap', capGiB: Number(e.target.value) })}
                  className="h-8 rounded-full border border-control bg-raised px-3 text-[13px] text-ink"
                >
                  <option value="0">No cap</option>
                  <option value="2">2 GiB</option>
                  <option value="5">5 GiB</option>
                  <option value="10">10 GiB</option>
                  <option value="20">20 GiB</option>
                </select>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="num truncate text-[13px] text-faint">
                  {primaryLinkName}{primaryLinkIp ? ` (${primaryLinkIp})` : ''}
                  {snapshot?.storage?.freeBytes > 0
                    ? ` · ${snapshot.storage.driveRoot?.replace(/\\+$/, '') || 'Disk'} ${formatBytes(snapshot.storage.freeBytes)} free`
                    : ''}
                </span>
                <span className="num shrink-0 text-[13px] text-lime">
                  {snapshot?.md5Summary?.total > 0 ? (
                    <>
                      MD5 <NumberFlow value={snapshot.md5Summary.verified || 0} plugins={[continuous]} className="num" />/
                      {snapshot.md5Summary.total}
                    </>
                  ) : (
                    `Session ${formatBytes(sessionDlBytes)}`
                  )}
                </span>
              </div>
            )}
          </div>
          </NumberFlowGroup>
        </section>

        <section aria-label="Remote controls" className="grid grid-cols-2 gap-2.5 lg:col-span-2 lg:grid-cols-4">
          {showDual ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => onAction({ type: 'toggleNetMerge', enable: !nmOn })}
              className={`inline-flex h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full px-3.5 text-[14px] font-medium ${
                nmOn ? 'bg-pill-cyan text-pill-cyan-ink' : 'bg-surface text-ink'
              }`}
            >
              {nmOn ? <WifiOff size={15} strokeWidth={1.75} /> : <Wifi size={15} strokeWidth={1.75} />}
              <span>{nmOn ? 'Pause Hotspot' : 'Enable Dual-Link'}</span>
            </motion.button>
          ) : (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => onAction({ type: 'recyclePeers' })}
              className="inline-flex h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-surface px-3.5 text-[14px] font-medium text-ink"
            >
              <RefreshCw size={15} strokeWidth={1.75} />
              <span>Recycle Stalled</span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onAction({ type: 'torrentControl', op: paused ? 'resume' : 'pause' })}
            className="inline-flex h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-surface px-3.5 text-[14px] font-medium text-ink"
          >
            {paused ? <Play size={15} strokeWidth={1.75} /> : <Pause size={15} strokeWidth={1.75} />}
            <span>{paused ? 'Resume Torrent' : 'Pause Torrent'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onCommand('boost speed')}
            className="inline-flex h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-ink px-3.5 text-[14px] font-semibold text-ground"
          >
            <Zap size={15} strokeWidth={1.75} />
            <span>Boost + Trackers</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() =>
              onCommand(showDual ? 'when torrent finishes pause bonding' : 'when torrent finishes pause torrent')
            }
            className="inline-flex h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-pill-amber px-3.5 text-[14px] font-medium text-pill-amber-ink"
          >
            <Power size={15} strokeWidth={1.75} />
            <span>{showDual ? 'Stop Hot at 100%' : 'Pause at 100%'}</span>
          </motion.button>
        </section>

        <section aria-label="Touch geographic swarm globe" className="flex flex-col gap-2.5 rounded-[20px] bg-surface p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="shrink-0 whitespace-nowrap text-[16px] font-medium">{viewMode === '3d' ? '3D swarm globe' : 'Geographic swarm'}</h2>
            <span className="num min-w-0 truncate text-[13px] text-faint">
              <NumberFlow value={snapshot?.peerTotals?.activeDl || 0} className="num" />/
              <NumberFlow value={snapshot?.peerTotals?.connected || 0} className="num" /> peers{topStr ? ` (${topStr})` : ''}
            </span>
          </div>

          <div className="flex flex-wrap gap-3 text-[13px] text-muted">
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-lime" />Asia</span>
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-cyan" />Europe</span>
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-amber" />Americas</span>
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-coral" />Oceania</span>
          </div>

          <div className="overflow-hidden rounded-xl bg-ground">
            {viewMode === '3d' ? (
              <Suspense
                fallback={
                  <div className="flex h-[256px] w-full items-center justify-center bg-ground text-[13px] text-faint">
                    Loading 3D globe…
                  </div>
                }
              >
                <SwarmGlobe3D
                  snapshot={snapshot}
                  home={home}
                  colorMode="region"
                  dualLinkActive={dualLinkActive}
                  primaryLinkName={primaryLinkName}
                  onReadoutChange={setPeerReadout}
                  heightClass="h-[256px]"
                />
              </Suspense>
            ) : (
              <canvas
                ref={canvasRef}
                aria-label="Touch polar radar showing live BitTorrent peers by region"
                onClick={(e) => {
                  const rect = canvasRef.current.getBoundingClientRect();
                  const x = e.clientX - rect.left;
                  const y = e.clientY - rect.top;
                  let best = null;
                  let bestD = 22;
                  for (const [k, node] of peersRef.current) {
                    const d = Math.hypot(node.x - x, node.y - y);
                    if (d < bestD) { bestD = d; best = k; }
                  }
                  selectedKeyRef.current = best;
                  if (best && peersRef.current.has(best)) {
                    const p = peersRef.current.get(best).peer;
                    const laneStr = dualLinkActive ? (p.lane === 'hotspot' ? 'Hotspot' : 'Ethernet') : primaryLinkName;
                    setPeerReadout(`[${p.countryCode}] ${p.country} · ${p.client} · ${laneStr} · ${formatRate(p.dlSpeed)}`);
                  } else {
                    setPeerReadout('Tap any peer contact on radar to inspect country and speed');
                  }
                }}
                className="block h-[256px] w-full"
              />
            )}
            <div className="num bg-raised px-3 py-2 text-[13px] text-muted">{peerReadout}</div>
          </div>
        </section>

        <section aria-label="Command bar and live log" className="flex flex-col gap-2.5 rounded-[20px] bg-surface p-4">
          <h2 className="text-[16px] font-medium">Command &amp; public trackers</h2>

          <div className="flex items-center gap-2">
            <select
              aria-label="Public BitTorrent tracker feed"
              value={trackerSource}
              disabled={pullingTrackers}
              onChange={(e) => setTrackerSource(e.target.value)}
              className="h-[38px] min-w-0 flex-1 rounded-full border border-control bg-ground px-3.5 text-[13px] text-ink"
            >
              {(snapshot?.trackerSync?.sources || [
                { id: 'curated_bundle', label: 'Curated Multi-Feed (Best)' },
                { id: 'newtrackon_stable', label: 'newTrackon Stable (≥95%)' },
                { id: 'xiu2_best', label: 'XIU2 Collection · Best' },
                { id: 'ngosang_all', label: 'ngosang · All (~93)' },
                { id: 'ttl_best', label: 'torrenttrackerslist · Tier-1' },
                { id: 'mrgusux_udp', label: 'mrgusux 6h · UDP' },
                { id: 'all_active', label: 'All 5 Active Providers' }
              ]).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortLabel ? `${s.shortLabel} · ${s.cadence}` : s.label}
                </option>
              ))}
            </select>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={pullingTrackers}
              onClick={handlePullTrackers}
              className="inline-flex h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-pill-cyan px-3.5 text-[13px] font-medium text-pill-cyan-ink disabled:opacity-50"
            >
              {pullingTrackers ? (
                <RefreshCw size={13} strokeWidth={1.75} className="animate-spin" />
              ) : (
                <Download size={13} strokeWidth={1.75} />
              )}
              <span>{pullingTrackers ? 'Pulling…' : 'Pull List'}</span>
            </motion.button>
          </div>

          <form onSubmit={handleSubmit} className="flex gap-2" autoComplete="off">
            <input
              type="text"
              value={cmdText}
              onChange={(e) => setCmdText(e.target.value)}
              placeholder={showDual ? "Command ('cap hotspot 15', 'diagnose', magnet:?)" : "Command ('diagnose', 'limit up 2 mbps', magnet:?)"}
              aria-label="Command, trigger, or magnet link"
              className="h-[44px] min-w-0 flex-1 rounded-full border border-control bg-ground px-4 text-[14px] text-ink placeholder:text-faint"
            />
            <motion.button
              type="submit"
              whileTap={{ scale: 0.97 }}
              disabled={sending}
              className="inline-flex h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-ink px-4 text-[14px] font-semibold text-ground disabled:opacity-45"
            >
              <Send size={14} strokeWidth={1.75} />
              <span>Send</span>
            </motion.button>
          </form>

          <div aria-live="polite" className="flex max-h-[224px] flex-col overflow-y-auto rounded-xl bg-ground">
            {(!snapshot?.copilotLog || snapshot.copilotLog.length === 0) ? (
              <div className="p-3.5 text-[13px] text-faint">Streaming desktop telemetry…</div>
            ) : (
              <AnimatePresence initial={false}>
                {snapshot.copilotLog.slice(0, 15).map((l) => (
                  <motion.div
                    key={l.id}
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.15, ease: EASE_OUT }}
                    className="flex flex-col gap-1 border-b border-rule px-3 py-2.5 last:border-b-0"
                  >
                    <div className="flex justify-between gap-2 text-[13px]">
                      <span
                        className={`font-medium ${
                          l.kind === 'command' ? 'text-cyan' : l.kind === 'security' ? 'text-amber' : 'text-lime'
                        }`}
                      >
                        {l.title}
                      </span>
                      <time className="num text-[12px] text-faint">{l.time}</time>
                    </div>
                    <p className="break-words text-[13px] leading-[1.45] text-muted">{l.detail}</p>
                  </motion.div>
                ))}
              </AnimatePresence>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
