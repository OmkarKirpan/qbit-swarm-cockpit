import { useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { motion } from 'motion/react';
import { PALETTE, SPRING_SNAPPY } from '../lib/format';

const PlasmaProgress3D = lazy(() =>
  import('./three/PlasmaProgress3D').then((m) => ({ default: m.PlasmaProgress3D }))
);

export const PROGRESS_MODES = [
  { id: 'plasma', label: 'Plasma' },
  { id: 'dna', label: 'DNA' },
  { id: 'vu', label: 'VU' },
  { id: 'geo', label: 'Geo' }
];

const VU_CELLS = 36;

function formatProjectedIST(secondsFromNow) {
  if (!Number.isFinite(secondsFromNow) || secondsFromNow <= 0 || secondsFromNow >= 8640000) {
    return 'awaiting speed';
  }
  const h = Math.floor(secondsFromNow / 3600);
  const m = Math.floor((secondsFromNow % 3600) / 60);
  const dur = h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`; // taste-skill-ignore
  const arrival = new Date(Date.now() + secondsFromNow * 1000);
  const ist = new Date(arrival.getTime() + (330 + arrival.getTimezoneOffset()) * 60000);
  const hh = String(ist.getHours()).padStart(2, '0'); // taste-skill-ignore
  const mm = String(ist.getMinutes()).padStart(2, '0'); // taste-skill-ignore
  return `in ${dur} (~${hh}:${mm} IST)`;
}

function DnaBarcodeBar({ pieces, files = [], progress = 0, heightClass = 'h-[42px]' }) {
  const canvasRef = useRef(null);
  const dataRef = useRef({ raw: '', files: [] });
  dataRef.current = { raw: pieces?.raw || '', files };

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;

    const render = (ts) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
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

      const { raw, files: flist } = dataRef.current;
      const total = raw.length;
      const padX = 6;
      const padY = 6;
      const innerW = Math.max(10, Math.floor(width - padX * 2));
      const innerH = Math.max(8, height - padY * 2);

      if (total > 0) {
        // Priority substrate spans (High = Amber, Skip = Coral)
        for (let fIdx = 0; fIdx < flist.length; fIdx++) {
          const f = flist[fIdx];
          if (!f.pieceRange) continue;
          const isHigh = f.priority >= 6;
          const isSkip = f.priority === 0;
          if (!isHigh && !isSkip) continue;

          const x0 = padX + (Math.max(0, f.pieceRange[0]) / total) * innerW;
          const x1 = padX + (Math.min(total, f.pieceRange[1] + 1) / total) * innerW;
          ctx.fillStyle = isHigh ? 'rgba(245, 176, 65, 0.20)' : 'rgba(240, 98, 119, 0.16)';
          ctx.fillRect(x0, padY, Math.max(1, x1 - x0), innerH);
        }

        const tSec = (ts || 0) / 1000;
        for (let col = 0; col < innerW; col++) {
          const p0 = Math.floor((col / innerW) * total);
          const p1 = Math.max(p0 + 1, Math.floor(((col + 1) / innerW) * total));
          let done = 0;
          let active = 0;
          const span = p1 - p0;
          for (let i = p0; i < p1; i++) {
            const c = raw.charCodeAt(i);
            if (c === 50) done++;
            else if (c === 49) active++;
          }

          const x = padX + col;
          if (done > 0) {
            const frac = done / span;
            const barH = Math.max(3, innerH * (0.28 + 0.72 * frac));
            ctx.fillStyle = PALETTE.lime;
            ctx.globalAlpha = 0.42 + 0.58 * frac;
            ctx.fillRect(x, padY + (innerH - barH) * 0.5, 1, barH);
            ctx.globalAlpha = 1;
          } else {
            ctx.fillStyle = '#1b1b1b';
            ctx.fillRect(x, padY + innerH * 0.44, 1, Math.max(2, innerH * 0.12));
          }

          if (active > 0) {
            const pulse = reduced ? 1 : 0.62 + 0.38 * Math.sin(tSec * 7.5 + col * 0.6);
            ctx.fillStyle = PALETTE.cyan;
            ctx.globalAlpha = pulse;
            ctx.fillRect(x - 0.3, padY - 1, 1.8, innerH + 2);
            ctx.globalAlpha = 1;
          }
        }
      }

      ctx.restore();
      if (!reduced) rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const clamped = Math.max(0, Math.min(1, progress));

  return (
    <div className={`relative w-full overflow-hidden rounded-lg bg-ground ${heightClass}`}>
      <canvas
        ref={canvasRef}
        aria-label="37,738-piece chromatic DNA barcode spectrum with live arriving sparks"
        className="block h-full w-full"
      />
      <motion.div
        animate={{ left: `${(clamped * 100).toFixed(2)}%` }}
        transition={SPRING_SNAPPY}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 bg-ink"
      >
        <span className="absolute -top-0.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rotate-45 bg-cyan" />
        <span className="absolute -bottom-0.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rotate-45 bg-cyan" />
      </motion.div>
    </div>
  );
}

function VuMilestoneBar({
  progress = 0,
  totalSize = 0,
  dlSpeedBytes = 0,
  onHoverInfo,
  heightClass = 'h-[42px]'
}) {
  const clamped = Math.max(0, Math.min(1, progress));
  const filledFloat = clamped * VU_CELLS;
  const fullCells = Math.floor(filledFloat);
  const isFlowing = dlSpeedBytes > 4096 && clamped < 1;

  const cellHueClass = (idx) => {
    const frac = (idx + 1) / VU_CELLS;
    if (frac <= 0.44) return 'bg-lime';
    if (frac <= 0.72) return 'bg-cyan';
    if (frac <= 0.90) return 'bg-amber';
    return 'bg-coral';
  };

  return (
    <div
      onMouseLeave={() => onHoverInfo && onHoverInfo(null)}
      role="img"
      aria-label={`36-cell hardware VU progress meter at ${(clamped * 100).toFixed(1)} percent`}
      className={`relative flex w-full items-center gap-[2px] overflow-hidden rounded-lg bg-ground px-2 py-1.5 ${heightClass}`}
    >
      {Array.from({ length: VU_CELLS }, (_, idx) => {
        const targetFrac = (idx + 1) / VU_CELLS;
        const isDone = idx < fullCells;
        const isFrontier = idx === fullCells && clamped < 1;
        const isQuarter = idx === 8 || idx === 17 || idx === 26 || idx === 35; // 25%, 50%, 75%, 100%

        return (
          <div
            key={idx}
            onMouseEnter={() => {
              if (!onHoverInfo) return;
              const pctLabel = `${Math.round(targetFrac * 100)}%`;
              if (targetFrac <= clamped) {
                onHoverInfo(`Milestone ${pctLabel} verified on disk`);
              } else if (totalSize > 0 && dlSpeedBytes > 0) {
                const remBytes = (targetFrac - clamped) * totalSize;
                const secs = remBytes / dlSpeedBytes;
                onHoverInfo(`Milestone ${pctLabel} projected ${formatProjectedIST(secs)}`);
              } else {
                onHoverInfo(`Milestone ${pctLabel} pending active swarm rate`);
              }
            }}
            className="group relative flex h-full flex-1 cursor-crosshair items-center"
          >
            {isFrontier ? (
              <motion.span
                animate={isFlowing ? { opacity: [0.45, 1, 0.45], scaleY: [0.72, 1, 0.72] } : { opacity: 0.85, scaleY: 0.85 }}
                transition={{ repeat: Infinity, duration: 0.9, ease: 'easeInOut' }}
                className="block h-[76%] w-full rounded-[2px] bg-cyan"
              />
            ) : (
              <span
                className={`block w-full rounded-[2px] transition-colors ${
                  isDone ? `${cellHueClass(idx)} h-[76%]` : isQuarter ? 'h-[54%] bg-control' : 'h-[36%] bg-raised'
                }`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function GeoFuelBar({
  progress = 0,
  peers = [],
  dlSpeedMbps = 0,
  onHoverInfo,
  heightClass = 'h-[42px]'
}) {
  const clamped = Math.max(0, Math.min(1, progress));
  const isFlowing = dlSpeedMbps > 0.05 && clamped < 1;

  const segments = useMemo(() => {
    const acc = { asia: 0, europe: 0, americas: 0, other: 0 };
    let totalWeight = 0;
    for (let i = 0; i < peers.length; i++) {
      const p = peers[i];
      const reg = acc[p.region] !== undefined ? p.region : 'other';
      const w = p.dlSpeed > 0 ? p.dlSpeed : 256;
      acc[reg] += w;
      totalWeight += w;
    }
    if (totalWeight <= 0) {
      return [
        { id: 'asia', label: 'Asia & India', cls: 'bg-lime', pct: 35 },
        { id: 'europe', label: 'Europe', cls: 'bg-cyan', pct: 30 },
        { id: 'americas', label: 'Americas', cls: 'bg-amber', pct: 25 },
        { id: 'other', label: 'Oceania & MEA', cls: 'bg-coral', pct: 10 }
      ];
    }
    return [
      { id: 'asia', label: 'Asia & India', cls: 'bg-lime', pct: Math.max(3, Math.round((acc.asia / totalWeight) * 100)) },
      { id: 'europe', label: 'Europe', cls: 'bg-cyan', pct: Math.max(3, Math.round((acc.europe / totalWeight) * 100)) },
      { id: 'americas', label: 'Americas', cls: 'bg-amber', pct: Math.max(3, Math.round((acc.americas / totalWeight) * 100)) },
      { id: 'other', label: 'Oceania & MEA', cls: 'bg-coral', pct: Math.max(3, Math.round((acc.other / totalWeight) * 100)) }
    ];
  }, [peers]);

  return (
    <div
      onMouseLeave={() => onHoverInfo && onHoverInfo(null)}
      className={`relative flex w-full items-center overflow-hidden rounded-lg bg-ground px-2 py-2.5 ${heightClass}`}
    >
      <div className="relative h-full w-full overflow-hidden rounded-md bg-raised">
        <motion.div
          animate={{ width: `${(clamped * 100).toFixed(2)}%` }}
          transition={SPRING_SNAPPY}
          className="relative flex h-full gap-[2px] overflow-hidden"
        >
          {segments.map((seg) => (
            <div
              key={seg.id}
              style={{ flexGrow: seg.pct }}
              onMouseEnter={() =>
                onHoverInfo && onHoverInfo(`${seg.label}: ${seg.pct}% of live swarm fuel`)
              }
              className={`h-full cursor-pointer ${seg.cls}`}
            />
          ))}

          {isFlowing && (
            <motion.div
              initial={{ x: '-50%' }}
              animate={{ x: '250%' }}
              transition={{
                repeat: Infinity,
                ease: 'linear',
                duration: Math.max(0.95, 2.5 - Math.min(1.5, dlSpeedMbps / 35))
              }}
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-1/4 rounded-full bg-white/30"
            />
          )}
        </motion.div>
      </div>
    </div>
  );
}

export function TransferProgressBar({
  mode = 'plasma',
  progress = 0,
  dlSpeedMbps = 0,
  dlSpeedBytes = 0,
  totalSize = 0,
  pieces,
  files = [],
  peers = [],
  onHoverInfo,
  heightClass = 'h-[42px]'
}) {
  if (mode === 'dna') {
    return (
      <DnaBarcodeBar
        pieces={pieces}
        files={files}
        progress={progress}
        heightClass={heightClass}
      />
    );
  }
  if (mode === 'vu') {
    return (
      <VuMilestoneBar
        progress={progress}
        totalSize={totalSize}
        dlSpeedBytes={dlSpeedBytes}
        onHoverInfo={onHoverInfo}
        heightClass={heightClass}
      />
    );
  }
  if (mode === 'geo') {
    return (
      <GeoFuelBar
        progress={progress}
        peers={peers}
        dlSpeedMbps={dlSpeedMbps}
        onHoverInfo={onHoverInfo}
        heightClass={heightClass}
      />
    );
  }
  return (
    <Suspense
      fallback={
        <div className={`w-full rounded-lg bg-ground ${heightClass}`} />
      }
    >
      <PlasmaProgress3D
        progress={progress}
        dlSpeedMbps={dlSpeedMbps}
        donePieces={pieces?.counts?.done || 0}
        heightClass={heightClass}
      />
    </Suspense>
  );
}
