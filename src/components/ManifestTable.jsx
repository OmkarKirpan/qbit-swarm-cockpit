import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import NumberFlow, { continuous } from '@number-flow/react';
import { ExternalLink, ShieldCheck, ShieldAlert, FileCode2, RefreshCw } from 'lucide-react';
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
  const [spineCaption, setSpineCaption] = useState('');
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

  const defaultSpineText =
    files.length > 0
      ? `Proportional archive map (${files.length} files, ${formatBytes(totalPayloadBytes)}) · ${activeFilesCount} archive${
          activeFilesCount === 1 ? '' : 's'
        } receiving live chunks — hover or click any slice`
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
            setSpineCaption('');
            onHighlightFile(null);
          }}
          className="flex flex-col gap-1.5 rounded-xl bg-ground p-2.5"
        >
          <div
            role="group"
            aria-label="Proportional multi-file archive progress spine"
            className="flex h-[18px] w-full gap-[3px] overflow-hidden rounded-md"
          >
            {files.map((f) => {
              const pct = Math.max(0, Math.min(1, f.progress || 0));
              const isDone = pct >= 0.999;
              const isSkip = f.priority === 0;
              const isHigh = f.priority >= 6;
              const isHl = highlightedFileIndex === f.index;
              const tele = fileTelemetry.get(f.index) || { activeCount: 0 };
              const sharePct = totalPayloadBytes > 0 ? ((f.size / totalPayloadBytes) * 100).toFixed(1) : '0.0';
              // Minimum 1.4% visual width floor so small executables remain interactive slivers
              const weight = Math.max(totalPayloadBytes * 0.014, f.size || 1);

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
                  style={{ flexGrow: weight }}
                  aria-label={`${f.shortName}: ${(pct * 100).toFixed(1)}% complete`}
                  onMouseEnter={() => {
                    onHighlightFile(f.index);
                    setSpineCaption(
                      `${f.shortName} · ${formatBytes(f.size)} (${sharePct}% of payload) · ${(pct * 100).toFixed(1)}% verified${
                        tele.activeCount > 0 ? ` · ${tele.activeCount} pieces arriving live` : ''
                      } · [${prioLabel(f.priority)}] (click to cycle)`
                    );
                  }}
                  onClick={() => {
                    const nextPrio = f.priority === 0 ? 1 : f.priority >= 6 ? 0 : 6;
                    onAction({ type: 'filePriority', fileIndex: f.index, priority: nextPrio });
                  }}
                  className={`relative h-full min-w-[6px] cursor-pointer overflow-hidden rounded-[4px] bg-raised transition-transform ${
                    isHl ? 'ring-1 ring-ink' : ''
                  }`}
                >
                  <motion.div
                    animate={{ width: `${(pct * 100).toFixed(2)}%` }}
                    transition={SPRING_SNAPPY}
                    className={`relative h-full ${fillCls}`}
                  >
                    {tele.activeCount > 0 && !isDone && (
                      <motion.span
                        initial={{ x: '-80%' }}
                        animate={{ x: '240%' }}
                        transition={{ repeat: Infinity, duration: 1.35, ease: 'linear' }}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 w-1/3 rounded-full bg-white/35"
                      />
                    )}
                  </motion.div>
                </button>
              );
            })}
          </div>

          <div className="num flex items-center justify-between gap-2 px-0.5 text-[12px] text-muted">
            <span className="truncate">{spineCaption || defaultSpineText}</span>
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
                    onMouseEnter={() => onHighlightFile(f.index)}
                    onMouseLeave={() => {
                      if (highlightedFileIndex === f.index) onHighlightFile(null);
                    }}
                    className={`border-b border-rule transition-colors last:border-b-0 ${
                      isHighlighted ? 'bg-raised' : 'hover:bg-raised'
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
                              animate={{ width: `${(clamped * 100).toFixed(2)}%` }}
                              transition={SPRING_SNAPPY}
                              className={`relative h-full rounded-full ${barColorCls}`}
                            >
                              {isHot && (
                                <motion.span
                                  initial={{ x: '-90%' }}
                                  animate={{ x: '230%' }}
                                  transition={{ repeat: Infinity, duration: 1.2, ease: 'linear' }}
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-y-0 w-1/3 rounded-full bg-white/45"
                                />
                              )}
                            </motion.div>

                            {isHot && clamped > 0.02 && (
                              <motion.span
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
