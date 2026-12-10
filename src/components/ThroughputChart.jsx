import { useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { motion } from 'motion/react';
import { Box, Layers } from 'lucide-react';
import { PALETTE, SPRING_SNAPPY } from '../lib/format';

const WaterfallChart3D = lazy(() =>
  import('./three/WaterfallChart3D').then((m) => ({ default: m.WaterfallChart3D }))
);

const WINDOW_OPTIONS = [
  { id: '90s', label: '90s' },
  { id: '15m', label: '15m' },
  { id: 'session', label: 'Session' }
];

function eventDotColor(kind) {
  if (kind === 'command') return PALETTE.cyan;
  if (kind === 'security') return PALETTE.amber;
  if (kind === 'error') return PALETTE.coral;
  return PALETTE.lime;
}

export function ThroughputChart({
  history = [],
  historyWindows,
  windowKey = '90s',
  onWindowChange,
  dualLinkActive = false,
  primaryLinkName = 'Ethernet',
  mode = '3d',
  onModeChange,
  resetSeq = 0
}) {
  const canvasRef = useRef(null);
  const activeSeries = historyWindows?.[windowKey] || history;

  const showHotspot = Boolean(
    dualLinkActive || activeSeries.some((pt) => (pt.hotDownMbps || 0) > 0.05)
  );

  const pinnedEvents = useMemo(
    () => activeSeries.filter((pt) => pt.event).map((pt) => pt.event).slice(-3),
    [activeSeries]
  );

  useEffect(() => {
    if (mode !== '2d') return undefined;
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

      const padL = 46;
      const padR = 14;
      const padT = 14;
      const padB = 22;
      const plotW = Math.max(10, width - padL - padR);
      const plotH = Math.max(10, height - padT - padB);

      let maxMbps = 10;
      for (const pt of activeSeries) {
        const sum = (pt.ethDownMbps || 0) + (showHotspot ? (pt.hotDownMbps || 0) : 0);
        const up = pt.qbitUpMbps || 0;
        if (sum > maxMbps) maxMbps = sum;
        if (up > maxMbps) maxMbps = up;
      }
      maxMbps = Math.ceil(maxMbps / 10) * 10;

      ctx.strokeStyle = PALETTE.rule;
      ctx.lineWidth = 1;
      ctx.font = `11px ${PALETTE.font}`;
      ctx.fillStyle = PALETTE.faint;
      for (const frac of [0, 0.5, 1]) {
        const y = padT + plotH * (1 - frac);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillText(`${Math.round(maxMbps * frac)}M`, 8, y + 4);
      }

      if (activeSeries.length >= 2) {
        const slots = 90;
        const stepX = plotW / (slots - 1);
        const startOffset = Math.max(0, slots - activeSeries.length);
        const barW = Math.max(2, stepX - 1.2);

        for (let i = 0; i < activeSeries.length; i++) {
          const pt = activeSeries[i];
          const x = padL + (startOffset + i) * stepX;
          const ethH = ((pt.ethDownMbps || 0) / maxMbps) * plotH;
          const hotH = showHotspot ? ((pt.hotDownMbps || 0) / maxMbps) * plotH : 0;
          if (ethH > 0.4) {
            ctx.fillStyle = PALETTE.lime;
            ctx.fillRect(x, padT + plotH - ethH, barW, ethH);
          }
          if (hotH > 0.4) {
            ctx.fillStyle = PALETTE.cyan;
            ctx.fillRect(x, padT + plotH - ethH - hotH, barW, hotH);
          }
          // Event pin marker along top track
          if (pt.event) {
            ctx.strokeStyle = eventDotColor(pt.event.kind);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x + barW * 0.5, padT - 4);
            ctx.lineTo(x + barW * 0.5, padT + plotH);
            ctx.stroke();
            ctx.fillStyle = eventDotColor(pt.event.kind);
            ctx.beginPath();
            ctx.arc(x + barW * 0.5, padT - 4, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.strokeStyle = PALETTE.amber;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < activeSeries.length; i++) {
          const pt = activeSeries[i];
          const x = padL + (startOffset + i) * stepX + barW * 0.5;
          const upY = padT + plotH - ((pt.qbitUpMbps || 0) / maxMbps) * plotH;
          if (i === 0) ctx.moveTo(x, upY);
          else ctx.lineTo(x, upY);
        }
        ctx.stroke();

        ctx.fillStyle = PALETTE.faint;
        ctx.fillText(activeSeries[0].t, padL, height - 6);
        const lastT = activeSeries[activeSeries.length - 1].t;
        ctx.fillText(lastT, padL + plotW - ctx.measureText(lastT).width, height - 6);
      }

      ctx.restore();
    };

    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [activeSeries, mode, showHotspot]);

  return (
    <div className="flex flex-col gap-2.5 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[14px] font-medium">
            {mode === '3d' ? '3D waterfall spectrogram' : 'Throughput & upload timeline'}
          </h3>

          <div className="inline-flex rounded-full bg-raised p-0.5" role="group" aria-label="Throughput chart 3D or 2D mode">
            {[
              { id: '3d', label: '3D', Icon: Box },
              { id: '2d', label: '2D', Icon: Layers }
            ].map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onModeChange && onModeChange(opt.id)}
                  className={`relative inline-flex h-[24px] cursor-pointer items-center gap-1 rounded-full px-2 text-[12px] font-medium transition-colors ${
                    active ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="waterfallDimensionModeIndicator"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-full bg-ink"
                    />
                  )}
                  <opt.Icon size={11} strokeWidth={1.75} className="relative z-10" />
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="inline-flex rounded-full bg-raised p-0.5" role="group" aria-label="Timeline window range">
            {WINDOW_OPTIONS.map((win) => {
              const active = windowKey === win.id;
              return (
                <button
                  key={win.id}
                  type="button"
                  onClick={() => onWindowChange && onWindowChange(win.id)}
                  className={`relative inline-flex h-[24px] cursor-pointer items-center rounded-full px-2 text-[12px] font-medium transition-colors ${
                    active ? 'bg-ink text-ground' : 'text-muted hover:text-ink'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="historyWindowRangeIndicator"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-full bg-ink"
                    />
                  )}
                  <span className="relative z-10">{win.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2 w-2 rounded-full bg-lime" />
            {showHotspot ? 'Ethernet' : `${primaryLinkName} down`}
          </span>
          {showHotspot && (
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block h-2 w-2 rounded-full bg-cyan" />
              Hotspot
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2 w-2 rounded-full bg-amber" />
            Upload
          </span>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl bg-ground">
        {mode === '3d' ? (
          <Suspense
            fallback={
              <div className="flex h-[132px] w-full items-center justify-center bg-ground text-[13px] text-faint">
                Loading 3D spectrogram…
              </div>
            }
          >
            <WaterfallChart3D history={activeSeries} showHotspot={showHotspot} resetSeq={resetSeq} />
          </Suspense>
        ) : (
          <canvas
            ref={canvasRef}
            aria-label="Throughput timeline with autopilot event pins"
            className="block h-[132px] w-full"
          />
        )}
      </div>

      {pinnedEvents.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
          {pinnedEvents.map((ev, i) => {
            const dotCls =
              ev.kind === 'command'
                ? 'bg-cyan'
                : ev.kind === 'security'
                  ? 'bg-amber'
                  : ev.kind === 'error'
                    ? 'bg-coral'
                    : 'bg-lime';
            return (
              <span
                key={`${ev.time}-${i}`}
                className="num inline-flex items-center gap-1.5 rounded-full bg-raised px-2.5 py-0.5"
              >
                <i className={`inline-block h-1.5 w-1.5 rounded-full ${dotCls}`} />
                <span className="text-faint">{ev.time.replace(' IST', '')}</span>
                <span className="truncate max-w-[210px] text-ink">{ev.title}</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
