import { motion, AnimatePresence } from 'motion/react';
import { Zap, Activity, Power, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { EASE_OUT } from '../lib/format';

function badgeForKind(kind) {
  if (kind === 'autopilot') return { cls: 'bg-pill-lime text-pill-lime-ink', label: 'Autopilot' };
  if (kind === 'command') return { cls: 'bg-pill-cyan text-pill-cyan-ink', label: 'Command' };
  if (kind === 'security') return { cls: 'bg-pill-amber text-pill-amber-ink', label: 'Audit' };
  if (kind === 'error') return { cls: 'bg-pill-coral text-pill-coral-ink', label: 'Alert' };
  return { cls: 'bg-pill-neutral text-pill-neutral-ink', label: 'System' };
}

export function CopilotPanel({
  rules = [],
  logs = [],
  dualLinkAvailable = false,
  onCommand,
  onAction
}) {
  const quickActions = [
    { label: 'Full boost', cmd: 'boost speed', Icon: Zap },
    { label: 'Diagnose', cmd: 'diagnose swarm', Icon: Activity },
    dualLinkAvailable
      ? { label: 'Stop hotspot at 100%', cmd: 'when torrent finishes pause bonding', Icon: Power }
      : { label: 'Pause at 100%', cmd: 'when torrent finishes pause torrent', Icon: Power },
    { label: 'Recover <15M', cmd: 'if speed under 15 mbps boost trackers', Icon: RotateCcw },
    { label: 'Verify SHA-256', cmd: 'audit security', Icon: ShieldCheck }
  ];

  return (
    <div className="flex flex-col gap-2.5 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-medium">Conditional triggers &amp; diagnostic copilot</h3>
        <span className="text-[13px] text-faint">Autonomous choke recovery &amp; overnight rules</span>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick swarm and automation actions">
        {quickActions.map(({ label, cmd, Icon }) => (
          <motion.button
            key={cmd}
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onCommand(cmd)}
            className="inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full bg-raised px-3 text-[13px] font-medium text-ink hover:bg-active"
          >
            <Icon size={13} strokeWidth={1.75} />
            <span>{label}</span>
          </motion.button>
        ))}
      </div>

      <AnimatePresence initial={false}>
        {rules.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            className="flex flex-col gap-1.5 rounded-xl bg-pill-amber px-3 py-2.5 text-pill-amber-ink"
          >
            {rules.map((r) => (
              <div
                key={r.id}
                className={`flex items-center justify-between gap-2 text-[13px] ${r.triggered ? 'opacity-65' : ''}`}
              >
                <span className="num">{r.triggered ? 'Fired: ' : 'Armed: '}{r.label}</span>
                <button
                  type="button"
                  onClick={() => onAction({ type: 'deleteRule', ruleId: r.id })}
                  aria-label={`Remove rule ${r.label}`}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-black/35 px-2.5 text-[12px] text-pill-amber-ink hover:bg-black/55"
                >
                  <X size={12} strokeWidth={1.75} />
                  <span>Remove</span>
                </button>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <div
        aria-live="polite"
        className="flex h-[222px] flex-col overflow-y-auto rounded-xl bg-ground"
      >
        {logs.length === 0 ? (
          <div className="p-4 text-[14px] text-faint">Awaiting telemetry stream…</div>
        ) : (
          <AnimatePresence initial={false}>
            {logs.slice(0, 30).map((item) => {
              const badge = badgeForKind(item.kind);
              return (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, ease: EASE_OUT }}
                  className="flex flex-col gap-1 border-b border-rule px-3.5 py-2.5 last:border-b-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`inline-flex h-[22px] shrink-0 items-center rounded-full px-2.5 text-[12px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="truncate text-[14px] font-medium text-ink">{item.title}</span>
                    </div>
                    <time className="num shrink-0 text-[12px] text-faint">{item.time}</time>
                  </div>
                  <p className="break-words text-[13px] leading-[1.45] text-muted">{item.detail}</p>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}
