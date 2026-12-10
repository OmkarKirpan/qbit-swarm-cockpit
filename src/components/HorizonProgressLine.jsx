import { motion } from 'motion/react';

export function HorizonProgressLine({ progress = 0, dlSpeedMbps = 0 }) {
  const clamped = Math.max(0, Math.min(1, progress));
  const isFlowing = dlSpeedMbps > 0.05 && clamped < 1;
  const sweepDuration = Math.max(0.85, 2.6 - Math.min(1.75, (dlSpeedMbps / 50) * 1.75));

  return (
    <div
      aria-hidden="true"
      className="sticky top-0 z-40 h-[3px] w-full overflow-hidden bg-rule"
    >
      <div
        className="relative flex h-full w-full origin-left overflow-hidden transition-transform duration-300 ease-out"
        style={{ transform: `scaleX(${clamped})` }}
      >
        <span className="h-full flex-[4] bg-lime" />
        <span className="h-full flex-[3] bg-cyan" />
        <span className="h-full flex-[2] bg-amber" />
        <span className="h-full flex-[1] bg-coral" />

        {isFlowing && (
          <motion.span
            initial={{ x: '-100%' }}
            animate={{ x: '420%' }}
            transition={{
              repeat: Infinity,
              ease: 'linear',
              duration: sweepDuration
            }}
            className="pointer-events-none absolute inset-y-0 w-1/4 rounded-full bg-white/65"
          />
        )}
      </div>
    </div>
  );
}
