import NumberFlow, { NumberFlowGroup } from '@number-flow/react';

const TWO_DIGIT = { minimumIntegerDigits: 2 };
const CLOCK_SIXTY = { 1: { max: 5 } };
const RATE_MB = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
const RATE_KB = { minimumFractionDigits: 1, maximumFractionDigits: 1 };

export function FlowClock({ timeStr = '', className = '' }) {
  const m = typeof timeStr === 'string' ? timeStr.match(/^(\d{2}):(\d{2}):(\d{2})\s*(.*)$/) : null;
  if (!m) {
    return <time className={`num ${className}`}>{timeStr || '--:--:-- IST'}</time>;
  }
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const ss = Number(m[3]);
  const tz = m[4] || 'IST';

  return (
    <NumberFlowGroup>
      <time className={`num inline-flex items-baseline ${className}`}>
        <NumberFlow value={hh} format={TWO_DIGIT} trend={1} />
        <span>:</span>
        <NumberFlow value={mm} format={TWO_DIGIT} digits={CLOCK_SIXTY} trend={1} />
        <span>:</span>
        <NumberFlow value={ss} format={TWO_DIGIT} digits={CLOCK_SIXTY} trend={1} willChange />
        {tz ? <span className="ml-1">{tz}</span> : null}
      </time>
    </NumberFlowGroup>
  );
}

export function FlowRate({ bytesPerSec = 0, suffix = '' }) {
  if (!bytesPerSec || bytesPerSec <= 0) {
    return <span className="num">0 KiB/s{suffix}</span>;
  }
  const isMib = bytesPerSec >= 1024 * 1024;
  const val = isMib ? bytesPerSec / (1024 * 1024) : bytesPerSec / 1024;
  const unit = isMib ? ` MiB/s${suffix}` : ` KiB/s${suffix}`;

  return (
    <NumberFlow
      value={val}
      format={isMib ? RATE_MB : RATE_KB}
      suffix={unit}
      willChange
      className="num"
    />
  );
}
