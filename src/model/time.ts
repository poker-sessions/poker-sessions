// Times are stored as ISO strings with the local UTC offset ("2026-12-19T21:30:00+01:00"), so the stored text
// shows the wall-clock time at the table. Compare times with Date.parse, never as strings.

const pad = (n: number) => String(n).padStart(2, '0');

export function toLocalIso(d: Date): string {
  const off = -d.getTimezoneOffset();
  const a = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${off >= 0 ? '+' : '-'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
  );
}

export const nowIso = () => toLocalIso(new Date());

/** ISO → value for <input type="datetime-local"> ("2026-12-19T21:30"), in device local time. */
export function toInputValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const HOUR = 3600_000;

/**
 * <input type="datetime-local"> value → ISO with offset. On the night the clocks go back one hour comes twice, and the
 * text does not say which is meant: the later one, unless that is still to come.
 */
export function fromInputValue(v: string, now = new Date()): string | undefined {
  if (!v) return undefined;
  const d = new Date(v); // no zone in the string: parsed as local time, the first of the two
  if (isNaN(d.getTime())) return undefined;
  const again = new Date(d.getTime() + HOUR);
  return toLocalIso(toInputValue(toLocalIso(again)) === toInputValue(toLocalIso(d)) && again <= now ? again : d);
}

/**
 * The end of a session from another app, which has clock times without an offset. On the night the clocks change these
 * can be an hour off, so when the file also says how long the session was and that is an hour more or less, the end
 * moves by that hour.
 */
export function endAfter(start: Date, end: Date, minutes: number | undefined): Date {
  const off = minutes ? minutes - minutesBetween(start.toISOString(), end) : 0;
  return Math.abs(Math.abs(off) - 60) <= 1.5 ? new Date(end.getTime() + Math.sign(off) * HOUR) : end;
}

export function minutesBetween(a: string, b: string | Date): number {
  const end = typeof b === 'string' ? Date.parse(b) : b.getTime();
  return (end - Date.parse(a)) / 60000;
}

/** 245 → "4h 05m", 40 → "40m". */
export function formatDuration(minutes: number): string {
  const t = Math.max(0, Math.round(minutes));
  const h = Math.floor(t / 60);
  const m = t % 60;
  return h ? `${h}h ${pad(m)}m` : `${m}m`;
}

/** Elapsed time for the live timer: "3:07:42". */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const dateFmtYear = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.getFullYear() === new Date().getFullYear() ? dateFmt.format(d) : dateFmtYear.format(d);
}
export const formatTime = (iso: string) => timeFmt.format(new Date(iso));

/** Midnight on the same day `n` months earlier; the last day of that month when it is shorter (31 May − 3 → 28 Feb). */
export function monthsAgo(n: number, now = new Date()): Date {
  const lastDay = new Date(now.getFullYear(), now.getMonth() - n + 1, 0).getDate();
  return new Date(now.getFullYear(), now.getMonth() - n, Math.min(now.getDate(), lastDay));
}

export function monthKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export const yearKey = (iso: string) => String(new Date(iso).getFullYear());
export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return monthFmt.format(new Date(y, m - 1, 1));
}
