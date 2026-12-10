import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { motion } from 'motion/react';
import { Globe, Box, Layers, Radio, RefreshCw, Play, Pause, Sparkles, LocateFixed } from 'lucide-react';
import { PALETTE, formatRate, SPRING_SNAPPY } from '../lib/format';
import { formatHomeCoords } from '../lib/geo3d';

const SwarmGlobe3D = lazy(() =>
  import('./three/SwarmGlobe3D').then((m) => ({ default: m.SwarmGlobe3D }))
);

export function CompassRadar({
  snapshot,
  home,
  onAction,
  mode = '3d',
  onModeChange,
  dualLinkActive = false,
  primaryLinkName = 'Ethernet',
  externalResetSeq = 0
}) {
  const [colorMode, setColorMode] = useState('region'); // 'region' | 'lane'
  const [localResetSeq, setLocalResetSeq] = useState(0);
  const effectiveColorMode = dualLinkActive ? colorMode : 'region';
  const combinedResetSeq = externalResetSeq + localResetSeq;

  const [readout, setReadout] = useState(
    mode === '3d'
      ? 'Drag to orbit globe.gl · Scroll to zoom · Click any 3D peer pillar or arc to lock telemetry'
      : 'Hover or click any peer contact to lock country, client, and live bitrate'
  );
  const [injecting, setInjecting] = useState(false);

  const canvasRef = useRef(null);
  const peersMapRef = useRef(new Map());
  const snapshotRef = useRef(snapshot);
  const colorModeRef = useRef(effectiveColorMode);
  const dualActiveRef = useRef(dualLinkActive);
  const primaryNameRef = useRef(primaryLinkName);
  const hoveredKeyRef = useRef(null);
  const lockedKeyRef = useRef(null);

  snapshotRef.current = snapshot;
  colorModeRef.current = effectiveColorMode;
  dualActiveRef.current = dualLinkActive;
  primaryNameRef.current = primaryLinkName;

  const updateReadoutText = () => {
    const key = lockedKeyRef.current || hoveredKeyRef.current;
    const map = peersMapRef.current;
    if (!key || !map.has(key)) {
      setReadout('Hover or click any peer contact to lock country, client, and live bitrate');
      return;
    }
    const p = map.get(key).peer;
    const laneLabel = dualActiveRef.current
      ? (p.lane === 'hotspot' ? 'Hotspot Wi-Fi' : 'Wired Ethernet')
      : primaryNameRef.current;
    const prefix = lockedKeyRef.current ? 'Locked: ' : '';
    setReadout(
      `${prefix}[${p.countryCode}] ${p.country} · ${p.ip}:${p.port} · ${p.client} (${p.connection}) · ${laneLabel} · Down ${formatRate(p.dlSpeed)}, Up ${formatRate(p.upSpeed)} · Has ${(p.progress * 100).toFixed(1)}%`
    );
  };

  useEffect(() => {
    if (mode !== '2d') return;
    const peers = snapshot?.peers || [];
    const map = peersMapRef.current;
    const seen = new Set();

    for (const p of peers) {
      seen.add(p.key);
      const angle = typeof p.angle === 'number' ? p.angle : p.angleSeed * Math.PI * 2;
      let targetR = 0.87;
      if (p.dlSpeed > 0) {
        const logRate = Math.min(1, Math.log10(1 + p.dlSpeed / 1024) / 3.2);
        targetR = 0.74 - logRate * 0.56;
      } else if (p.upSpeed > 0) {
        targetR = 0.79;
      }
      const existing = map.get(p.key);
      if (existing) {
        existing.targetR = targetR;
        existing.angle = angle;
        existing.peer = p;
      } else {
        map.set(p.key, {
          angle,
          r: targetR,
          targetR,
          phase: p.angleSeed * 10,
          peer: p,
          screenX: 0,
          screenY: 0
        });
      }
    }

    for (const k of map.keys()) {
      if (!seen.has(k)) map.delete(k);
    }

    updateReadoutText();
  }, [snapshot, mode]);

  useEffect(() => {
    if (mode !== '2d') return undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;

    const getPeerHue = (peer) => {
      if (colorModeRef.current === 'lane') {
        return peer.lane === 'hotspot' ? PALETTE.cyan : PALETTE.lime;
      }
      if (peer.region === 'asia') return PALETTE.lime;
      if (peer.region === 'europe') return PALETTE.cyan;
      if (peer.region === 'americas') return PALETTE.amber;
      return PALETTE.coral;
    };

    const render = (ts) => {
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
      const maxR = Math.min(width, height) * 0.44;

      ctx.strokeStyle = PALETTE.rule;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(width, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, height);
      ctx.stroke();

      ctx.font = `500 12px ${PALETTE.font}`;
      ctx.fillStyle = PALETTE.cyan;
      ctx.fillText('NW · Europe (NL, DE, GB)', 14, 22);

      ctx.fillStyle = PALETTE.lime;
      const neText = 'NE · Asia (JP, SG, IN)';
      ctx.fillText(neText, width - 14 - ctx.measureText(neText).width, 22);

      ctx.fillStyle = PALETTE.amber;
      ctx.fillText('SW · Americas (US, CA, BR)', 14, height - 14);

      ctx.fillStyle = PALETTE.coral;
      const seText = 'SE · Oceania & MEA (AU, ZA)';
      ctx.fillText(seText, width - 14 - ctx.measureText(seText).width, height - 14);

      const rings = [
        { frac: 0.25, label: '512+ KiB/s' },
        { frac: 0.50, label: '64 KiB/s' },
        { frac: 0.74, label: '4 KiB/s' },
        { frac: 0.91, label: 'Handshake' }
      ];
      ctx.font = `400 11px ${PALETTE.font}`;
      ctx.fillStyle = PALETTE.faint;
      for (const rg of rings) {
        const r = maxR * rg.frac;
        ctx.strokeStyle = rg.frac === 0.50 ? PALETTE.control : PALETTE.rule;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillText(rg.label, cx + 6, cy - r + 13);
      }

      const snap = snapshotRef.current;
      const eth = snap?.netMerge?.adapters?.find((a) => a.lane === 'ethernet');
      const hot = snap?.netMerge?.adapters?.find((a) => a.lane === 'hotspot');
      const qbitMbps = ((snap?.transfer?.dlSpeed || 0) * 8) / 1e6;
      const qbitUpMbps = ((snap?.transfer?.upSpeed || 0) * 8) / 1e6;
      const ethMbps = eth ? eth.downMbps : qbitMbps;
      const hotMbps = hot ? hot.downMbps : 0;
      const isDual = dualActiveRef.current;

      // Left axis: Primary/Ethernet download
      ctx.strokeStyle = PALETTE.lime;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(14, cy);
      ctx.lineTo(cx - 14, cy);
      ctx.stroke();
      ctx.fillStyle = PALETTE.lime;
      ctx.font = `500 12px ${PALETTE.font}`;
      ctx.fillText(`${primaryNameRef.current} ${ethMbps.toFixed(1)} Mbit/s`, 16, cy - 8);

      // Right axis: Hotspot download in Dual-link mode, OR Upload in Single-link mode (no dead Hotspot 0.0 line!)
      ctx.strokeStyle = isDual ? PALETTE.cyan : PALETTE.amber;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(width - 14, cy);
      ctx.lineTo(cx + 14, cy);
      ctx.stroke();
      const rightLabel = isDual
        ? `Hotspot ${hotMbps.toFixed(1)} Mbit/s`
        : `Upload ${qbitUpMbps.toFixed(1)} Mbit/s`;
      ctx.fillStyle = isDual ? PALETTE.cyan : PALETTE.amber;
      ctx.fillText(rightLabel, width - 16 - ctx.measureText(rightLabel).width, cy - 8);

      const tSec = (ts || 0) / 1000;
      const activeKey = lockedKeyRef.current || hoveredKeyRef.current;

      for (const [key, node] of peersMapRef.current) {
        node.r += (node.targetR - node.r) * (reduced ? 1 : 0.08);
        const pr = node.r * maxR;
        const px = cx + Math.cos(node.angle) * pr;
        const py = cy + Math.sin(node.angle) * pr;
        node.screenX = px;
        node.screenY = py;

        const p = node.peer;
        const color = getPeerHue(p);
        const isDl = p.dlSpeed > 0;
        const isSel = key === activeKey;

        if (isDl || isSel) {
          ctx.strokeStyle = isSel ? PALETTE.text : color;
          ctx.globalAlpha = isSel ? 0.9 : 0.22;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(cx, cy);
          ctx.stroke();
          ctx.globalAlpha = 1;

          if (isDl && !reduced) {
            const speedFactor = 0.35 + Math.min(1.8, Math.log10(1 + p.dlSpeed / 1024) * 0.55);
            const packetCount = p.dlSpeed > 256 * 1024 ? 3 : p.dlSpeed > 32 * 1024 ? 2 : 1;
            ctx.fillStyle = color;
            for (let i = 0; i < packetCount; i++) {
              const prog = (tSec * speedFactor + node.phase + i / packetCount) % 1;
              const bx = px + (cx - px) * prog;
              const by = py + (cy - py) * prog;
              ctx.beginPath();
              ctx.arc(bx, by, 2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        const radius = isDl ? Math.min(5.5, 2.5 + Math.log10(1 + p.dlSpeed / 1024) * 1.1) : 1.8;
        ctx.fillStyle = color;
        ctx.globalAlpha = isDl ? 0.96 : 0.36;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        if (isSel) {
          ctx.strokeStyle = PALETTE.text;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px, py, radius + 5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = PALETTE.text;
          ctx.font = `500 12px ${PALETTE.font}`;
          const tag = `[${p.countryCode}] ${p.ip} (${formatRate(p.dlSpeed)})`;
          ctx.fillText(tag, Math.min(width - 210, Math.max(8, Math.round(px) + 10)), Math.round(py) + 4);
        }
      }

      ctx.fillStyle = PALETTE.surface;
      ctx.strokeStyle = PALETTE.text;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (isDual) {
        ctx.fillStyle = PALETTE.lime;
        ctx.beginPath();
        ctx.arc(cx - 3, cy, 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = PALETTE.cyan;
        ctx.beginPath();
        ctx.arc(cx + 3, cy, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = PALETTE.lime;
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
      if (!reduced) rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [mode]);

  const findPeer = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let bestKey = null;
    let bestDist = 14;
    for (const [key, node] of peersMapRef.current) {
      const d = Math.hypot(node.screenX - x, node.screenY - y);
      if (d < bestDist) {
        bestDist = d;
        bestKey = key;
      }
    }
    return bestKey;
  };

  const activeTorrent = snapshot?.torrents?.find((t) => t.hash === snapshot?.selectedHash) || snapshot?.torrents?.[0];
  const isPaused = activeTorrent ? /paused|stopped/i.test(activeTorrent.state) : false;

  const topRegionsText = snapshot?.topCountries?.length
    ? `Top regions: ${snapshot.topCountries
        .slice(0, 5)
        .map((c) => `${c.code} ${((c.dlSpeed * 8) / 1e6).toFixed(1)}M (${c.count})`)
        .join(', ')}`
    : '450-peer directional plot across Asia, Europe, Americas, and Oceania';

  const handleBoostTrackers = async () => {
    setInjecting(true);
    try {
      await onAction({ type: 'injectTrackers' });
    } finally {
      setInjecting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-[16px] font-medium tracking-[-0.01em]">
            {mode === '3d' ? 'Planetary 3D swarm globe' : 'Geographic compass radar'}
          </h2>
          <p className="num text-[13px] text-faint">{topRegionsText}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-full bg-raised p-0.5" role="group" aria-label="Globe 3D or 2D view mode">
            {[
              { id: '3d', label: '3D Globe', Icon: Box },
              { id: '2d', label: '2D Radar', Icon: Layers }
            ].map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onModeChange && onModeChange(opt.id)}
                  className={`relative inline-flex h-[26px] cursor-pointer items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-colors ${
                    active ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="radarDimensionModeIndicator"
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

          {dualLinkActive && (
            <div className="inline-flex rounded-full bg-raised p-0.5" role="group" aria-label="Peer color encoding">
              {[
                { id: 'region', label: 'Region' },
                { id: 'lane', label: 'ISP lane' }
              ].map((m) => {
                const active = effectiveColorMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setColorMode(m.id)}
                    className={`relative inline-flex h-[26px] cursor-pointer items-center gap-1 rounded-full px-2.5 text-[12px] font-medium transition-colors ${
                      active ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="radarColorModeIndicator"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-ink"
                      />
                    )}
                    <Globe size={12} strokeWidth={1.75} className="relative z-10" />
                    <span className="relative z-10">{m.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={injecting}
            onClick={handleBoostTrackers}
            className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-active disabled:opacity-45"
          >
            <Sparkles size={13} strokeWidth={1.75} />
            <span>{injecting ? 'Injecting…' : 'Boost trackers'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onAction({ type: 'recyclePeers' })}
            className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-active"
          >
            <RefreshCw size={13} strokeWidth={1.75} />
            <span>Recycle</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onAction({ type: 'torrentControl', op: isPaused ? 'resume' : 'pause' })}
            className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-active"
          >
            {isPaused ? <Play size={13} strokeWidth={1.75} /> : <Pause size={13} strokeWidth={1.75} />}
            <span>{isPaused ? 'Resume' : 'Pause'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onAction({ type: 'torrentControl', op: 'reannounce' })}
            className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-active"
          >
            <Radio size={13} strokeWidth={1.75} />
            <span>Reannounce</span>
          </motion.button>

          {mode === '3d' && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              title={`Recenter 3D camera over ${home.name} receiver station [R]`}
              onClick={() => setLocalResetSeq((n) => n + 1)}
              className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-active"
            >
              <LocateFixed size={13} strokeWidth={1.75} />
              <span>Recenter</span>
            </motion.button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
        <div className="flex flex-wrap items-center gap-3.5">
          {effectiveColorMode === 'region' ? (
            <>
              <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-lime" />Asia</span>
              <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-cyan" />Europe</span>
              <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-amber" />Americas</span>
              <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-coral" />Oceania &amp; MEA</span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-lime" />Wired Ethernet lane</span>
              <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full bg-cyan" />Hotspot Wi-Fi lane</span>
            </>
          )}
        </div>
        {mode === '3d' && (
          <span className="text-[12px] text-faint">
            {home.name} {dualLinkActive ? 'dual-link hub' : `${primaryLinkName} station`} ({formatHomeCoords(home)})
          </span>
        )}
      </div>

      <div className="flex flex-col overflow-hidden rounded-xl bg-ground">
        {mode === '3d' ? (
          <Suspense
            fallback={
              <div className="flex h-[420px] w-full items-center justify-center bg-ground text-[13px] text-faint">
                Loading 3D planetary globe…
              </div>
            }
          >
            <SwarmGlobe3D
              snapshot={snapshot}
              home={home}
              colorMode={effectiveColorMode}
              dualLinkActive={dualLinkActive}
              primaryLinkName={primaryLinkName}
              resetSeq={combinedResetSeq}
              onReadoutChange={setReadout}
              heightClass="h-[420px]"
            />
          </Suspense>
        ) : (
          <canvas
            ref={canvasRef}
            aria-label="Geographic compass radar plotting connected peers by continent and live throughput"
            onMouseMove={(e) => {
              hoveredKeyRef.current = findPeer(e);
              updateReadoutText();
            }}
            onMouseLeave={() => {
              hoveredKeyRef.current = null;
              updateReadoutText();
            }}
            onClick={(e) => {
              const hit = findPeer(e);
              lockedKeyRef.current = hit && lockedKeyRef.current === hit ? null : hit;
              updateReadoutText();
            }}
            className="block h-[420px] w-full cursor-crosshair"
          />
        )}
        <div className="num flex min-h-[36px] items-center bg-raised px-3.5 py-2 text-[13px] text-muted">
          {readout}
        </div>
      </div>
    </div>
  );
}
