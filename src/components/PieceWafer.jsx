import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { motion } from 'motion/react';
import NumberFlow, { NumberFlowGroup, continuous } from '@number-flow/react';
import { Box, Layers, LocateFixed } from 'lucide-react';
import { PALETTE, formatBytes, SPRING_SNAPPY } from '../lib/format';

const WaferTerrain3D = lazy(() =>
  import('./three/WaferTerrain3D').then((m) => ({ default: m.WaferTerrain3D }))
);

function prioName(val) {
  if (val === 0) return 'Skip';
  if (val >= 6) return 'High';
  return 'Normal';
}

export function PieceWafer({
  pieces,
  files = [],
  activeTorrent,
  highlightedFileIndex,
  onHighlightFile,
  onAction,
  mode = '3d',
  onModeChange,
  externalResetSeq = 0
}) {
  const [hoveredPiece, setHoveredPiece] = useState(null);
  const [localResetSeq, setLocalResetSeq] = useState(0);
  const combinedResetSeq = externalResetSeq + localResetSeq;
  const [readout, setReadout] = useState(
    mode === '3d'
      ? 'Drag to tilt 3D wafer · Scroll to zoom · Click any voxel to toggle High priority boost'
      : 'Hover wafer cells to inspect piece offset; click any cell to toggle High priority boost'
  );
  const canvasRef = useRef(null);
  const geomRef = useRef({ cols: 1, rows: 1, cellW: 1, cellH: 1, pad: 10, total: 0 });

  const draw = useCallback(() => {
    if (mode !== '2d') return;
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

    const raw = pieces?.raw || '';
    const total = raw.length;
    if (!total) {
      ctx.fillStyle = PALETTE.faint;
      ctx.font = `13px ${PALETTE.font}`;
      ctx.fillText('Awaiting piece state matrix…', 16, height * 0.5);
      ctx.restore();
      return;
    }

    const pad = 10;
    const availW = Math.max(40, width - pad * 2);
    const availH = Math.max(40, height - pad * 2);
    const aspect = availW / availH;
    const cols = Math.max(16, Math.ceil(Math.sqrt(total * aspect)));
    const rows = Math.ceil(total / cols);
    const cellW = availW / cols;
    const cellH = availH / rows;

    geomRef.current = { cols, rows, cellW, cellH, pad, total };

    ctx.fillStyle = PALETTE.waferBase;
    ctx.fillRect(pad, pad, availW, availH);

    for (const f of files) {
      if (!f.pieceRange) continue;
      const isHigh = f.priority >= 6;
      const isSkip = f.priority === 0;
      if (!isHigh && !isSkip) continue;

      ctx.fillStyle = isHigh ? PALETTE.waferHigh : PALETTE.waferSkip;
      const p0 = Math.max(0, f.pieceRange[0]);
      const p1 = Math.min(total - 1, f.pieceRange[1]);
      const rStart = (p0 / cols) | 0;
      const rEnd = (p1 / cols) | 0;
      for (let r = rStart; r <= rEnd; r++) {
        const c0 = r === rStart ? (p0 % cols) : 0;
        const c1 = r === rEnd ? (p1 % cols) : (cols - 1);
        ctx.fillRect(pad + c0 * cellW, pad + r * cellH, (c1 - c0 + 1) * cellW, cellH);
      }
    }

    const drawW = Math.max(1, cellW - (cellW > 3 ? 0.6 : 0));
    const drawH = Math.max(1, cellH - (cellH > 3 ? 0.6 : 0));

    ctx.fillStyle = PALETTE.lime;
    for (let i = 0; i < total; i++) {
      if (raw.charCodeAt(i) === 50) {
        const c = i % cols;
        const r = (i / cols) | 0;
        ctx.fillRect(pad + c * cellW, pad + r * cellH, drawW, drawH);
      }
    }

    ctx.fillStyle = PALETTE.cyan;
    for (let i = 0; i < total; i++) {
      if (raw.charCodeAt(i) === 49) {
        const c = i % cols;
        const r = (i / cols) | 0;
        ctx.fillRect(pad + c * cellW - 0.4, pad + r * cellH - 0.4, Math.max(2.4, drawW + 0.8), Math.max(2.4, drawH + 0.8));
      }
    }

    if (highlightedFileIndex !== null) {
      const hf = files.find((f) => f.index === highlightedFileIndex);
      if (hf && hf.pieceRange) {
        const hlStart = Math.max(0, hf.pieceRange[0]);
        const hlEnd = Math.min(total - 1, hf.pieceRange[1]);
        ctx.fillStyle = PALETTE.text;
        ctx.globalAlpha = 0.25;
        const rStart = (hlStart / cols) | 0;
        const rEnd = (hlEnd / cols) | 0;
        for (let r = rStart; r <= rEnd; r++) {
          const c0 = r === rStart ? (hlStart % cols) : 0;
          const c1 = r === rEnd ? (hlEnd % cols) : (cols - 1);
          ctx.fillRect(pad + c0 * cellW, pad + r * cellH, (c1 - c0 + 1) * cellW, cellH);
        }
        ctx.globalAlpha = 1;
      }
    }

    if (hoveredPiece !== null && hoveredPiece < total) {
      const c = hoveredPiece % cols;
      const r = (hoveredPiece / cols) | 0;
      ctx.strokeStyle = PALETTE.text;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(pad + c * cellW - 2, pad + r * cellH - 2, Math.max(5, cellW + 4), Math.max(5, cellH + 4));
    }

    ctx.restore();
  }, [pieces, files, highlightedFileIndex, hoveredPiece, mode]);

  useEffect(() => {
    if (mode !== '2d') return undefined;
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [draw, mode]);

  const pieceFromEvent = (e) => {
    const { cols, cellW, cellH, pad, total } = geomRef.current;
    if (!total || !canvasRef.current) return null;
    const rect = canvasRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left - pad;
    const my = e.clientY - rect.top - pad;
    if (mx < 0 || my < 0) return null;
    const col = Math.floor(mx / cellW);
    const row = Math.floor(my / cellH);
    if (col < 0 || col >= cols || row < 0) return null;
    const idx = row * cols + col;
    return idx >= 0 && idx < total ? idx : null;
  };

  const totalCount = pieces?.total || 0;
  const eachBytes = activeTorrent && totalCount > 0 ? Math.round(activeTorrent.size / totalCount) : 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-[16px] font-medium tracking-[-0.01em]">
            {mode === '3d' ? '3D silicon voxel wafer' : 'Interactive silicon piece matrix'}
          </h2>
          <p className="num text-[13px] text-faint">
            {totalCount > 0 ? (
              <NumberFlowGroup>
                <span>
                  {totalCount.toLocaleString()} pieces ({formatBytes(eachBytes)}):{' '}
                  <NumberFlow value={pieces.counts?.done || 0} plugins={[continuous]} className="num" /> verified,{' '}
                  <NumberFlow value={pieces.counts?.active || 0} className="num" /> arriving
                </span>
              </NumberFlowGroup>
            ) : (
              'Click any wafer slice to cycle its file download priority'
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {mode === '3d' && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              title="Reset 3D wafer isometric camera [R]"
              onClick={() => setLocalResetSeq((n) => n + 1)}
              className="inline-flex h-[28px] cursor-pointer items-center gap-1 rounded-full bg-raised px-2.5 text-[12px] font-medium text-ink hover:bg-active"
            >
              <LocateFixed size={12} strokeWidth={1.75} />
              <span>Recenter</span>
            </motion.button>
          )}

          <div className="inline-flex rounded-full bg-raised p-0.5" role="group" aria-label="Silicon wafer 3D or 2D mode">
            {[
              { id: '3d', label: '3D Wafer', Icon: Box },
              { id: '2d', label: '2D Matrix', Icon: Layers }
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
                      layoutId="waferDimensionModeIndicator"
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
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3.5 text-[13px] text-muted">
        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-[2px] bg-lime" />Verified</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-[2px] bg-cyan" />Arriving live</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-[2px] bg-amber" />High priority</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-[2px] border border-control bg-raised" />Normal pending</span>
      </div>

      <div className="flex flex-col overflow-hidden rounded-xl bg-ground">
        {mode === '3d' ? (
          <Suspense
            fallback={
              <div className="flex h-[272px] w-full items-center justify-center bg-ground text-[13px] text-faint">
                Loading 3D silicon wafer…
              </div>
            }
          >
            <WaferTerrain3D
              pieces={pieces}
              files={files}
              activeTorrent={activeTorrent}
              highlightedFileIndex={highlightedFileIndex}
              onHighlightFile={onHighlightFile}
              onAction={onAction}
              resetSeq={combinedResetSeq}
              onReadoutChange={setReadout}
            />
          </Suspense>
        ) : (
          <canvas
            ref={canvasRef}
            aria-label="Interactive 1-to-1 piece state wafer matrix; click cells to toggle High priority boost"
            onMouseMove={(e) => {
              const idx = pieceFromEvent(e);
              if (idx === null || !pieces?.raw) return;
              setHoveredPiece(idx);
              const code = pieces.raw.charCodeAt(idx);
              const statusLabel = code === 50 ? 'Verified' : code === 49 ? 'Arriving' : 'Pending';
              const pieceBytes = activeTorrent ? activeTorrent.size / geomRef.current.total : 0;
              const owner = files.find((f) => idx >= f.pieceRange[0] && idx <= f.pieceRange[1]);
              if (owner) onHighlightFile(owner.index);
              setReadout(
                `Piece #${idx.toLocaleString()} @ ${formatBytes(idx * pieceBytes)} · ${statusLabel}${
                  owner ? ` · ${owner.shortName} [${prioName(owner.priority)}] (click to toggle High boost)` : ''
                }`
              );
            }}
            onMouseLeave={() => {
              setHoveredPiece(null);
              onHighlightFile(null);
              setReadout('Hover wafer cells to inspect piece offset; click any cell to toggle High priority boost');
            }}
            onClick={async (e) => {
              const idx = pieceFromEvent(e);
              if (idx === null) return;
              const owner = files.find((f) => idx >= f.pieceRange[0] && idx <= f.pieceRange[1]);
              if (!owner) return;
              const nextPrio = owner.priority === 0 ? 1 : owner.priority >= 6 ? 1 : 6;
              await onAction({ type: 'filePriority', fileIndex: owner.index, priority: nextPrio });
              setReadout(`Updated ${owner.shortName} priority to ${prioName(nextPrio)} via piece #${idx}`);
            }}
            className="block h-[272px] w-full cursor-pointer"
          />
        )}
        <div className="num flex min-h-[36px] items-center bg-raised px-3.5 py-2 text-[13px] text-muted">
          {readout}
        </div>
      </div>
    </div>
  );
}
