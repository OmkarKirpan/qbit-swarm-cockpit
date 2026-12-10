export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatRate(bytesPerSec) {
  if (!bytesPerSec || bytesPerSec <= 0) return '0 KiB/s';
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MiB/s`;
  return `${(bytesPerSec / 1024).toFixed(1)} KiB/s`;
}

function resolveLocalTzTag(d) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d);
    const raw = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    if ((raw === 'GMT+5:30' || raw === 'UTC+5:30') && d.getTimezoneOffset() === -330) return 'IST';
    return raw || 'LOCAL';
  } catch {
    return d.getTimezoneOffset() === -330 ? 'IST' : 'LOCAL';
  }
}

export function formatEtaWithLocalTime(etaSeconds, short = false) {
  if (!etaSeconds || etaSeconds >= 8640000 || etaSeconds < 0) return 'window unbounded';
  const h = Math.floor(etaSeconds / 3600);
  const m = Math.floor((etaSeconds % 3600) / 60);
  const dur = h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
  if (short) return `${dur} left`;
  const arrival = new Date(Date.now() + etaSeconds * 1000);
  const hh = String(arrival.getHours()).padStart(2, '0');
  const mm = String(arrival.getMinutes()).padStart(2, '0');
  return `${dur} (ETA ${hh}:${mm} ${resolveLocalTzTag(arrival)})`;
}

export const formatEtaWithIST = formatEtaWithLocalTime;

export const PALETTE = {
  ground: '#000000',
  surface: '#111111',
  raised: '#1e1e1e',
  rule: '#1c1c1c',
  control: '#3a3a3a',
  text: '#ffffff',
  muted: '#b8b8b8',
  faint: '#9a9a9a',
  lime: '#c6f24e',
  cyan: '#38bdf8',
  amber: '#f5b041',
  coral: '#f06277',
  waferBase: '#191919',
  waferHigh: '#2d2310',
  waferSkip: '#0c0c0c',
  font: 'Inter, system-ui, sans-serif'
};

export const EASE_OUT = [0.23, 1, 0.32, 1];
export const SPRING_SNAPPY = { type: 'spring', stiffness: 520, damping: 38, mass: 0.8 };
