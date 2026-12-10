import { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import NumberFlow, { continuous } from '@number-flow/react';
import { ExternalLink, ShieldCheck, ShieldAlert, FileCode2, RefreshCw, Zap, Crosshair, X } from 'lucide-react';
import { formatBytes, SPRING_SNAPPY } from '../lib/format';

const PRIO_LEVELS = [
  { label: 'Skip', val: 0, pillCls: 'bg-pill-coral text-pill-coral-ink' },
  { label: 'Normal', val: 1, pillCls: 'bg-pill-cyan text-pill-cyan-ink' },
  { label: 'High', val: 6, pillCls: 'bg-pill-amber text-pill-amber-ink' }
];

const MICRO_BUCKETS = 20;

function prioLabel(val) {
  if (val === 0) return 'Skip';
  if (val >= 6) return 'High';
  return 'Normal';
}

export function ManifestTable({
  files = [],
  pieces,
  findings = [],
  highlightedFileIndex,
  onHighlightFile,
  onAction
}) {
  const [hoveredSliceIdx, setHoveredSliceIdx] = useState(null);
  const [pinnedSliceIdx, setPinnedSliceIdx] = useState(null);
  const rowRefs = useRef(new Map());
  const findingByIdx = useMemo(() => new Map(findings.map((f) => [f.fileIndex, f])), [findings]);

  const totalPayloadBytes = useMemo(
    () => files.reduce((sum, f) => sum + (f.size || 0), 0),
    [files]
  );

  // Sample per-file live arriving piece counts & 20-bucket spatial piece density from pieces.raw
  const fileTelemetry = useMemo(() => {
    const raw = pieces?.raw || '';
    const rawLen = raw.length;
    const map = new Map();

    for (let idx = 0; idx < files.length; idx++) {
      const f = files[idx];
      const p0 = Math.max(0, f.pieceRange?.[0] ?? 0);
      const p1 = Math.min(rawLen - 1, f.pieceRange?.[1] ?? -1);

      if (!rawLen || p1 < p0) {
        map.set(f.index, {
          activeCount: 0,
          buckets: Array.from({ length: MICRO_BUCKETS }, () =>
            f.progress >= 0.999 ? 'done' : 'empty'
          )
        });
        continue;
      }

      const span = p1 - p0 + 1;
      let activeCount = 0;
      for (let p = p0; p <= p1; p++) {
        if (raw.charCodeAt(p) === 49) activeCount++;
      }

      const buckets = new Array(MICRO_BUCKETS);
      for (let b = 0; b < MICRO_BUCKETS; b++) {
        const bStart = p0 + Math.floor((b / MICRO_BUCKETS) * span);
        const bEnd = Math.max(bStart, p0 + Math.floor(((b + 1) / MICRO_BUCKETS) * span) - 1);
        let bDone = 0;
        let bAct = 0;
        const bTotal = bEnd - bStart + 1;
        for (let p = bStart; p <= bEnd; p++) {
          const c = raw.charCodeAt(p);
          if (c === 50) bDone++;
          else if (c === 49) bAct++;
        }
        if (bAct > 0) buckets[b] = 'active';
        else if (bDone === bTotal) buckets[b] = 'done';
        else if (bDone > 0) buckets[b] = 'partial';
        else buckets[b] = 'empty';
      }

      map.set(f.index, { activeCount, buckets });
    }
    return map;
  }, [files, pieces]);

  const activeFilesCount = useMemo(() => {
    let c = 0;
    for (const v of fileTelemetry.values()) {
      if (v.activeCount > 0) c++;
    }
    return c;
  }, [fileTelemetry]);

  const inspectedIdx = hoveredSliceIdx ?? pinnedSliceIdx ?? highlightedFileIndex ?? null;
  const inspectedFile = useMemo(
    () => (inspectedIdx !== null ? files.find((f) => f.index === inspectedIdx) || null : null),
    [files, inspectedIdx]
  );

  const focusFileRow = (fileIdx) => {
    const rowEl = rowRefs.current.get(fileIdx);
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const defaultSpineText =
    files.length > 0
      ? `Proportional archive map (${files.length} files, ${formatBytes(totalPayloadBytes)}) · ${activeFilesCount} archive${
          activeFilesCount === 1 ? '' : 's'
        } receiving live chunks — hover to inspect, click to pin & locate`
      : 'Awaiting payload manifest…';

  return (
    <section
      aria-label="Payload manifest and cryptographic verification"
      className="flex flex-col gap-3.5 rounded-[20px] bg-surface p-5 text-ink"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[16px] font-medium tracking-[-0.01em]">
            Payload manifest &amp; cryptographic verification
          </h2>
          <p className="text-[13px] text-faint">
            Hover rows or spine slices to illuminate 3D wafer spans; executables show Authenticode status and SHA-256 VirusTotal lookup
          </p>
        </div>

        <span
          className={`num inline-flex h-[24px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ${
            findings.length > 0 ? 'bg-pill-amber text-pill-amber-ink' : 'bg-pill-lime text-pill-lime-ink'
          }`}
        >
          {findings.length > 0 ? <ShieldAlert size={13} strokeWidth={1.75} /> : <ShieldCheck size={13} strokeWidth={1.75} />}
          <span>{findings.length} {findings.length === 1 ? 'advisory' : 'advisories'}</span>
        </span>
      </div>

      {/* Rank #3: Multi-File Proportional Archive Spine */}
      {files.length > 0 && (
        <div
          onMouseLeave={() => {
            setHoveredSliceIdx(null);
            onHighlightFile(pinnedSliceIdx);
          }}
          className="flex flex-col gap-2 rounded-xl bg-ground p-3"
        >
          <div
            role="group"
            aria-label="Proportional multi-file archive progress spine"
            className="flex h-[30px] w-full gap-[3px] overflow-hidden rounded-lg"
          >
            {files.map((f) => {
              const pct = Math.max(0, Math.min(1, f.progress || 0));
              const isDone = pct >= 0.999;
              const isSkip = f.priority === 0;
              const isHigh = f.priority >= 6;
              const isPinned = pinnedSliceIdx === f.index;
              const isHl = highlightedFileIndex === f.index || isPinned;
              const tele = fileTelemetry.get(f.index) || { activeCount: 0, buckets: [] };
              const rawSharePct =
                totalPayloadBytes > 0 ? (f.size / totalPayloadBytes) * 100 : 100 / Math.max(1, files.length);
              const sharePct = rawSharePct >= 1 ? rawSharePct.toFixed(1) : rawSharePct.toFixed(2);
              // Normalized 0..100 flex-grow weight prevents 32-bit CSS float clamping on multi-GiB files
              const weight = Math.max(0.38, Number(rawSharePct.toFixed(3)));

              const fillCls = isSkip
                ? 'bg-coral'
                : isDone
                  ? 'bg-lime'
                  : isHigh
                    ? 'bg-amber'
                    : 'bg-cyan';

              return (
                <button
                  key={f.index}
                  type="button"
                  aria-pressed={isPinned}
                  style={{ flexGrow: weight, flexBasis: 0 }}
                  title={`${f.shortName} · ${formatBytes(f.size)} (${sharePct}%) · ${(pct * 100).toFixed(1)}% complete [${prioLabel(f.priority)}]`}
                  aria-label={`${f.shortName}: ${(pct * 100).toFixed(1)}% complete (${sharePct}% of payload)`}
                  onMouseEnter={() => {
                    setHoveredSliceIdx(f.index);
                    onHighlightFile(f.index);
                  }}
                  onFocus={() => {
                    setHoveredSliceIdx(f.index);
                    onHighlightFile(f.index);
                  }}
                  onClick={() => {
                    const nextPin = pinnedSliceIdx === f.index ? null : f.index;
                    setPinnedSliceIdx(nextPin);
                    onHighlightFile(nextPin ?? f.index);
                    if (nextPin !== null) focusFileRow(f.index);
                  }}
                  className={`relative flex h-full min-w-[5px] basis-0 cursor-pointer items-center overflow-hidden rounded-[6px] bg-raised p-0 text-left transition-colors sm:min-w-[8px] ${
                    isHl ? 'ring-1 ring-ink' : 'hover:bg-active'
                  }`}
                >
                  {/* Left-anchored clipped completion fill */}
                  <motion.div
                    initial={false}
                    animate={{ width: `${(pct * 100).toFixed(2)}%` }}
                    transition={SPRING_SNAPPY}
                    className={`pointer-events-none absolute inset-y-0 left-0 overflow-hidden ${fillCls}`}
                  >
                    {tele.activeCount > 0 && !isDone && !isSkip && (
                      <motion.span
                        initial={{ x: '-100%' }}
                        animate={{ x: '300%' }}
                        transition={{ repeat: Infinity, duration: 1.45, ease: 'linear' }}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-white/30"
                      />
                    )}
                  </motion.div>

                  {/* Crisp completion frontier cursor on in-progress archives */}
                  {pct > 0.015 && !isDone && !isSkip && (
                    <motion.span
                      initial={false}
                      animate={{ left: `${(pct * 100).toFixed(2)}%` }}
                      transition={SPRING_SNAPPY}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 bg-ink"
                    />
                  )}

                  {/* Inline high-contrast archive chip on major slices */}
                  {rawSharePct >= 10 && (
                    <span className="num pointer-events-none relative z-10 ml-1.5 hidden h-[18px] max-w-[calc(100%-12px)] items-center gap-1.5 truncate rounded bg-ground px-1.5 text-[12px] font-medium text-ink md:inline-flex">
                      <span className="truncate">{f.shortName}</span>
                      <span className="shrink-0 text-muted">{(pct * 100).toFixed(1)}%</span>
                    </span>
                  )}

                  {/* Spatial 20-bucket live piece-density strip along bottom edge of major archives */}
                  {rawSharePct >= 4.5 && tele.buckets.length > 0 && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 hidden h-[3px] gap-[1px] bg-ground px-[1px] pt-[1px] sm:flex"
                    >
                      {tele.buckets.map((bState, bIdx) => (
                        <i
                          key={bIdx}
                          className={`flex-1 ${
                            bState === 'active'
                              ? 'bg-cyan'
                              : bState === 'done'
                                ? 'bg-lime'
                                : bState === 'partial'
                                  ? 'bg-amber'
                                  : 'bg-raised'
                          }`}
                        />
                      ))}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="num flex flex-wrap items-center justify-between gap-2 px-0.5 text-[12px] text-muted">
            {inspectedFile ? (() => {
              const pct = Math.max(0, Math.min(1, inspectedFile.progress || 0));
              const tele = fileTelemetry.get(inspectedFile.index) || { activeCount: 0 };
              const rawShare = totalPayloadBytes > 0 ? (inspectedFile.size / totalPayloadBytes) * 100 : 0;
              const shareStr = rawShare >= 1 ? rawShare.toFixed(1) : rawShare.toFixed(2);
              const isHigh = inspectedFile.priority >= 6;
              const isDone = pct >= 0.999;
              return (
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="truncate text-ink">
                    <strong className="font-medium">{inspectedFile.shortName}</strong>
                    {' · '}
                    {formatBytes(inspectedFile.size)} ({shareStr}% of payload) · {(pct * 100).toFixed(1)}% verified
                    {tele.activeCount > 0 ? ` · +${tele.activeCount} pieces live` : ''}
                    {` · [${prioLabel(inspectedFile.priority)}]`}
                  </span>

                  {pinnedSliceIdx === inspectedFile.index && (
                    <span className="inline-flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => focusFileRow(inspectedFile.index)}
                        className="inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-full bg-raised px-2.5 text-[12px] font-medium text-ink hover:bg-active"
                      >
                        <Crosshair size={11} strokeWidth={1.75} />
                        <span>Row</span>
                      </button>

                      {!isDone && (
                        <button
                          type="button"
                          onClick={() =>
                            onAction({
                              type: 'filePriority',
                              fileIndex: inspectedFile.index,
                              priority: isHigh ? 1 : 6
                            })
                          }
                          className={`inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-full px-2.5 text-[12px] font-medium ${
                            isHigh
                              ? 'bg-pill-amber text-pill-amber-ink'
                              : 'bg-pill-cyan text-pill-cyan-ink'
                          }`}
                        >
                          <Zap size={11} strokeWidth={1.75} />
                          <span>{isHigh ? 'High boost ON' : 'Boost to High'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        aria-label="Unpin selected archive slice"
                        onClick={() => {
                          setPinnedSliceIdx(null);
                          onHighlightFile(null);
                        }}
                        className="inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-full bg-raised px-2 text-[12px] text-muted hover:bg-active hover:text-ink"
                      >
                        <X size={11} strokeWidth={1.75} />
                        <span>Unpin</span>
                      </button>
                    </span>
                  )}
                </div>
              );
            })() : (
              <span className="truncate">{defaultSpineText}</span>
            )}

            <span className="hidden shrink-0 items-center gap-3 text-faint sm:inline-flex">
              <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-full bg-lime" />100%</span>
              <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-full bg-amber" />High</span>
              <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-full bg-cyan" />Active</span>
              <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-full bg-coral" />Skip</span>
            </span>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[14px]">
          <thead>
            <tr className="border-b border-control text-[13px] font-normal text-faint">
              <th scope="col" className="h-[38px] px-3 font-normal">File payload</th>
              <th scope="col" className="num h-[38px] px-3 text-right font-normal">Piece span</th>
              <th scope="col" className="num h-[38px] px-3 text-right font-normal">Size</th>
              <th scope="col" className="num h-[38px] px-3 text-right font-normal">Completion</th>
              <th scope="col" className="h-[38px] px-3 font-normal">Cryptographic audit</th>
              <th scope="col" className="num h-[38px] px-3 text-right font-normal">Priority</th>
            </tr>
          </thead>
          <tbody>
            {files.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-6 text-faint">Loading torrent payload manifest…</td>
              </tr>
            ) : (
              files.map((f) => {
                const finding = findingByIdx.get(f.index);
                const isHighlighted = highlightedFileIndex === f.index;
                const clamped = Math.max(0, Math.min(1, f.progress || 0));
                const isDone = clamped >= 0.999;
                const isHigh = f.priority >= 6;
                const isSkip = f.priority === 0;
                const tele = fileTelemetry.get(f.index) || { activeCount: 0, buckets: [] };
                const isHot = tele.activeCount > 0 && !isDone;

                const barColorCls = isSkip
                  ? 'bg-coral'
                  : isDone
                    ? 'bg-lime'
                    : isHigh
                      ? 'bg-amber'
                      : 'bg-cyan';

                return (
                  <tr
                    key={f.index}
                    ref={(el) => {
                      if (el) rowRefs.current.set(f.index, el);
                      else rowRefs.current.delete(f.index);
                    }}
                    onMouseEnter={() => onHighlightFile(f.index)}
                    onMouseLeave={() => {
                      if (highlightedFileIndex === f.index) onHighlightFile(pinnedSliceIdx);
                    }}
                    className={`border-b border-rule transition-colors last:border-b-0 ${
                      isHighlighted || pinnedSliceIdx === f.index ? 'bg-raised' : 'hover:bg-raised'
                    }`}
                  >
                    <td className="h-[48px] max-w-[320px] truncate px-3 font-medium text-ink" title={f.name}>
                      <div className="flex items-center gap-2">
                        <span className="truncate">{f.shortName}</span>
                        {isHot && (
                          <span
                            title={`${tele.activeCount} pieces actively arriving in ${f.shortName}`}
                            className="num inline-flex h-[18px] shrink-0 items-center rounded-full bg-pill-cyan px-1.5 text-[12px] font-medium text-pill-cyan-ink"
                          >
                            <NumberFlow value={tele.activeCount} prefix="+" className="num" />
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="num h-[48px] whitespace-nowrap px-3 text-right text-muted">
                      {f.pieceRange[0].toLocaleString()} to {f.pieceRange[1].toLocaleString()}
                    </td>

                    <td className="num h-[48px] whitespace-nowrap px-3 text-right text-ink">
                      {formatBytes(f.size)}
                    </td>

                    {/* Rank #1: Per-File Live Comet + Piece-Density Micro-Bar */}
                    <td className="num h-[48px] px-3 text-right">
                      <div className="inline-flex min-w-[178px] items-center justify-end gap-2.5">
                        <div className="flex w-[112px] flex-col gap-[3px]">
                          <div className="relative h-[7px] w-full overflow-hidden rounded-full bg-ground">
                            <motion.div
                              initial={false}
                              animate={{ width: `${(clamped * 100).toFixed(2)}%` }}
                              transition={SPRING_SNAPPY}
                              className={`pointer-events-none absolute inset-y-0 left-0 overflow-hidden rounded-full ${barColorCls}`}
                            >
                              {isHot && (
                                <motion.span
                                  initial={{ x: '-100%' }}
                                  animate={{ x: '300%' }}
                                  transition={{ repeat: Infinity, duration: 1.2, ease: 'linear' }}
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-y-0 left-0 w-1/3 rounded-full bg-white/45"
                                />
                              )}
                            </motion.div>

                            {isHot && clamped > 0.02 && (
                              <motion.span
                                initial={false}
                                animate={{
                                  left: `${(clamped * 100).toFixed(2)}%`,
                                  opacity: [0.55, 1, 0.55]
                                }}
                                transition={{
                                  left: SPRING_SNAPPY,
                                  opacity: { repeat: Infinity, duration: 0.85, ease: 'easeInOut' }
                                }}
                                aria-hidden="true"
                                className="pointer-events-none absolute top-0 h-full w-[5px] -translate-x-1/2 rounded-full bg-ink"
                              />
                            )}
                          </div>

                          <div className="flex h-[3px] w-full gap-[1px]" aria-hidden="true">
                            {tele.buckets.map((bState, bIdx) => (
                              <span
                                key={bIdx}
                                className={`flex-1 rounded-[1px] ${
                                  bState === 'active'
                                    ? 'bg-cyan'
                                    : bState === 'done'
                                      ? 'bg-lime'
                                      : bState === 'partial'
                                        ? 'bg-lime/45'
                                        : 'bg-ground'
                                }`}
                              />
                            ))}
                          </div>
                        </div>

                        <NumberFlow
                          value={clamped * 100}
                          format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                          suffix="%"
                          plugins={[continuous]}
                          className="num w-[50px] text-right"
                        />
                      </div>
                    </td>

                    <td className="h-[48px] px-3">
                      {finding ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            title={`${finding.verdict}${finding.sha256 ? `\nSHA-256: ${finding.sha256}` : ''}${finding.preview ? `\nContent:\n${finding.preview}` : ''}`}
                            className={`inline-flex h-[22px] items-center gap-1 rounded-full px-2.5 text-[12px] font-medium ${
                              finding.sigStatus === 'Valid'
                                ? 'bg-pill-lime text-pill-lime-ink'
                                : finding.preview
                                  ? 'bg-pill-coral text-pill-coral-ink'
                                  : 'bg-pill-amber text-pill-amber-ink'
                            }`}
                          >
                            {finding.preview ? (
                              <FileCode2 size={12} strokeWidth={1.75} />
                            ) : finding.sigStatus === 'Valid' ? (
                              <ShieldCheck size={12} strokeWidth={1.75} />
                            ) : (
                              <ShieldAlert size={12} strokeWidth={1.75} />
                            )}
                            <span>
                              {finding.preview
                                ? `Batch: ${finding.preview.replace(/\r?\n/g, ' / ').slice(0, 26)}`
                                : finding.sigStatus
                                  ? finding.sigStatus === 'Valid'
                                    ? 'Signed binary'
                                    : `Unsigned (${finding.sigStatus})`
                                  : f.progress >= 1
                                    ? 'Hashing SHA-256…'
                                    : 'Executable pending'}
                            </span>
                          </span>

                          {finding.vtUrl && finding.sha256 && (
                            <a
                              href={finding.vtUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Open SHA-256 hash ${finding.sha256} on VirusTotal`}
                              className="num inline-flex h-[22px] items-center gap-1 rounded-full bg-pill-cyan px-2.5 text-[12px] font-medium text-pill-cyan-ink hover:brightness-110"
                            >
                              <span>VT {finding.sha256.slice(0, 8)}</span>
                              <ExternalLink size={11} strokeWidth={1.75} />
                            </a>
                          )}
                        </div>
                      ) : f.md5 ? (
                        f.md5.state === 'verified' ? (
                          <span
                            title={`MD5 checksum verified against torrent .md5 manifest: ${f.md5.actual}${
                              f.md5.verifiedAt ? ` at ${f.md5.verifiedAt}` : ''
                            }`}
                            className="num inline-flex h-[22px] items-center gap-1 rounded-full bg-pill-lime px-2.5 text-[12px] font-medium text-pill-lime-ink"
                          >
                            <ShieldCheck size={12} strokeWidth={1.75} />
                            <span>MD5 Verified · {f.md5.actual.slice(0, 8)}</span>
                          </span>
                        ) : f.md5.state === 'verifying' ? (
                          <span className="num inline-flex h-[22px] items-center gap-1 rounded-full bg-pill-cyan px-2.5 text-[12px] font-medium text-pill-cyan-ink">
                            <RefreshCw size={11} strokeWidth={1.75} className="animate-spin" />
                            <span>Verifying MD5 {f.md5.pct || 0}%…</span>
                          </span>
                        ) : f.md5.state === 'queued' ? (
                          <span className="num inline-flex h-[22px] items-center rounded-full bg-pill-cyan px-2.5 text-[12px] font-medium text-pill-cyan-ink">
                            MD5 queued…
                          </span>
                        ) : f.md5.state === 'mismatch' ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              title={`Expected ${f.md5.expected}, got ${f.md5.actual}`}
                              className="num inline-flex h-[22px] items-center gap-1 rounded-full bg-pill-coral px-2.5 text-[12px] font-medium text-pill-coral-ink"
                            >
                              <ShieldAlert size={12} strokeWidth={1.75} />
                              <span>MD5 Mismatch</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onAction({ type: 'torrentControl', op: 'recheck' })}
                              className="inline-flex h-[22px] cursor-pointer items-center rounded-full bg-raised px-2 text-[12px] font-medium text-ink hover:bg-active"
                            >
                              Recheck
                            </button>
                          </div>
                        ) : (
                          <span
                            title={`Armed against manifest MD5 ${f.md5.expected}; will auto-verify once file reaches 100%`}
                            className="num inline-flex h-[22px] items-center rounded-full bg-pill-neutral px-2.5 text-[12px] font-medium text-pill-neutral-ink"
                          >
                            MD5 armed ({f.md5.expected.slice(0, 8)})
                          </span>
                        )
                      ) : (
                        <span
                          className={`inline-flex h-[22px] items-center rounded-full px-2.5 text-[12px] font-medium ${
                            isDone ? 'bg-pill-lime text-pill-lime-ink' : 'bg-pill-neutral text-pill-neutral-ink'
                          }`}
                        >
                          {isDone ? 'Verified archive' : 'Data archive'}
                        </span>
                      )}
                    </td>

                    <td className="num h-[48px] px-3 text-right">
                      <div className="inline-flex justify-end gap-1">
                        {PRIO_LEVELS.map((lv) => {
                          const selected =
                            (lv.val === 0 && f.priority === 0) ||
                            (lv.val === 1 && (f.priority === 1 || f.priority === 4)) ||
                            (lv.val === 6 && f.priority >= 6);
                          return (
                            <motion.button
                              key={lv.val}
                              type="button"
                              whileTap={{ scale: 0.96 }}
                              onClick={() => onAction({ type: 'filePriority', fileIndex: f.index, priority: lv.val })}
                              className={`relative inline-flex h-[26px] cursor-pointer items-center rounded-full px-2.5 text-[12px] transition-colors ${
                                selected ? `${lv.pillCls} font-medium` : 'bg-raised text-muted hover:bg-active hover:text-ink'
                              }`}
                            >
                              {lv.label}
                            </motion.button>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
