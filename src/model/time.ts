// Times are stored as ISO strings with the UTC offset of the place and moment they were written
// ("2026-12-19T21:30:00+01:00"), so the stored text shows the clock at the table. That clock is what the app shows,
// sorts and groups by, wherever the phone is later: a session played abroad is never converted to the phone's time
// zone. The offset is for what needs the real moment: how long a session lasted, and comparing with now
// (Date.parse, never the strings).

const pad = (n: number) => String(n).padStart(2, '0');

const STAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/;

/**
 * The clock reading a stamp was written with, as a Date whose UTC fields hold it: for the UTC getters or a formatter
 * set to UTC, never as a moment. Text in another form is read as a moment on this device's clock.
 */
export function wallClock(iso: string): Date {
  const m = STAMP.exec(iso);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)));
  const d = new Date(iso);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()));
}

/** "2026-12-19": the day at the table. */
export function wallDay(iso: string): string {
  if (STAMP.test(iso)) return iso.slice(0, 10);
  const d = wallClock(iso);
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/**
 * The stamp's clock reading as a moment on this device's clock: where a session goes on a chart, whose date scale
 * is the device's. The same moment as the stamp itself for everything written in the device's own time zone.
 */
export function onDeviceClock(iso: string): number {
  const c = wallClock(iso);
  return new Date(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate(), c.getUTCHours(), c.getUTCMinutes(), c.getUTCSeconds()).getTime();
}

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

/** "2026-12-19": the day on this device's clock. */
export const localDay = (d: Date) => toLocalIso(d).slice(0, 10);

/** ISO → value for <input type="datetime-local"> ("2026-12-19T21:30"): the clock at the table. */
export function toInputValue(iso?: string): string {
  if (!iso) return '';
  const d = wallClock(iso);
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16);
}

const HOUR = 3600_000;

/** "+01:00" as a stamp ends ("Z" is "+00:00"), or undefined when it has no offset. */
function offsetOf(iso: string): string | undefined {
  const m = /(Z|[+-]\d{2}:\d{2})$/.exec(iso);
  return m ? (m[1] === 'Z' ? '+00:00' : m[1]) : undefined;
}

/**
 * <input type="datetime-local"> value → ISO with offset. The value is a clock time at the table.
 * Where the table is in this device's time zone, the device knows the offset, also across a clock change. On the
 * night the clocks go back one hour comes twice, and the text does not say which is meant: the later one, unless that
 * is still to come.
 * `like` is a time the session already has. When that was written in another time zone (a session played abroad and
 * edited at home), the new time keeps its offset: it is a time on that table's clock, not on this device's.
 */
export function fromInputValue(v: string, o: { now?: Date; like?: string } = {}): string | undefined {
  if (!v) return undefined;
  const d = new Date(v); // no zone in the string: parsed as local time, the first of the two
  if (isNaN(d.getTime())) return undefined;
  const there = o.like && offsetOf(o.like);
  const typed = STAMP.exec(v);
  if (there && typed && there !== offsetOf(toLocalIso(new Date(o.like!)))) {
    return `${typed[1]}-${typed[2]}-${typed[3]}T${typed[4]}:${typed[5]}:${typed[6] ?? '00'}${there}`;
  }
  const again = new Date(d.getTime() + HOUR);
  return toLocalIso(toInputValue(toLocalIso(again)) === toInputValue(toLocalIso(d)) && again <= (o.now ?? new Date()) ? again : d);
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

// Set to UTC because they are given `wallClock` dates: they print the clock at the table as it is.
const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateFmtYear = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

/** "Sat, Dec 19", with the year instead of the weekday when it is not this year. */
export function formatDate(iso: string): string {
  const d = wallClock(iso);
  return d.getUTCFullYear() === new Date().getFullYear() ? dateFmt.format(d) : dateFmtYear.format(d);
}
/** "Dec 19, 2026", always with the year. */
export const formatDay = (iso: string) => dateFmtYear.format(wallClock(iso));
export const formatTime = (iso: string) => timeFmt.format(wallClock(iso));

/** Midnight on the same day `n` months earlier; the last day of that month when it is shorter (31 May − 3 → 28 Feb). */
export function monthsAgo(n: number, now = new Date()): Date {
  const lastDay = new Date(now.getFullYear(), now.getMonth() - n + 1, 0).getDate();
  return new Date(now.getFullYear(), now.getMonth() - n, Math.min(now.getDate(), lastDay));
}

export const monthKey = (iso: string) => wallDay(iso).slice(0, 7);
export const yearKey = (iso: string) => wallDay(iso).slice(0, 4);
export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return monthFmt.format(new Date(y, m - 1, 1));
}
