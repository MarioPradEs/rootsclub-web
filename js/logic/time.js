// Dates travel as 'YYYY-MM-DD' text and times as 'HH:MM:SS' in the TEAM's time zone (teams.timezone),
// exactly as the Android app compares them. Plain string comparison then orders them correctly.

const pad = (n) => String(n).padStart(2, '0');

/** Date and time of [instant] as seen in [timeZone]: { date: 'YYYY-MM-DD', time: 'HH:MM:SS', stamp: 'YYYY-MM-DDTHH:MM:SS' }. */
export function zoned(instant, timeZone = 'Europe/Madrid') {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(instant);
  } catch {
    if (timeZone === 'Europe/Madrid') throw new Error('Intl time zones missing');
    return zoned(instant, 'Europe/Madrid');
  }
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  const time = `${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}`;
  return { date, time, stamp: `${date}T${time}` };
}

/** A timestamptz text from PostgREST ('2026-12-10T19:00:00+00:00') as the team's local 'YYYY-MM-DDTHH:MM:SS'; null if unreadable. */
export function localStamp(text, timeZone) {
  if (!text) return null;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? null : zoned(d, timeZone).stamp;
}

/** 'HH:MM' or 'HH:MM:SS' → 'HH:MM:SS'; null when not a time. */
export function timeText(raw) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(raw ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]), s = Number(m[3] ?? 0);
  if (h > 23 || min > 59 || s > 59) return null;
  return `${pad(h)}:${pad(min)}:${pad(s)}`;
}

/** 'HH:MM:SS' → 'HH:MM' (what the screens show). */
export const shortTime = (t) => (t ? t.slice(0, 5) : '');

const utc = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export function addDays(date, n) { const d = utc(date); d.setUTCDate(d.getUTCDate() + n); return iso(d); }

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date) { const w = utc(date).getUTCDay(); return w === 0 ? 7 : w; }

/** The Sunday of the week of [date] (the date itself on a Sunday). */
export const sundayOf = (date) => addDays(date, 7 - isoWeekday(date));

const locale = (lang) => (lang === 'en' ? 'en-GB' : 'es-ES');

/** "mié 10 dic" / "Wed 10 Dec". */
export function formatDate(date, lang, { weekday = 'short', month = 'short', year = false } = {}) {
  const opts = { timeZone: 'UTC', day: 'numeric', month };
  if (weekday) opts.weekday = weekday;
  if (year) opts.year = 'numeric';
  return new Intl.DateTimeFormat(locale(lang), opts).format(utc(date)).replace(/\./g, '').replace(/,/g, '');
}

/** Short weekday + day number for the calendar badge: { wd: 'MIÉ', day: '10' }. */
export function badge(date, lang) {
  const wd = new Intl.DateTimeFormat(locale(lang), { timeZone: 'UTC', weekday: 'short' }).format(utc(date)).replace('.', '');
  const mon = new Intl.DateTimeFormat(locale(lang), { timeZone: 'UTC', month: 'short' }).format(utc(date)).replace('.', '');
  return { wd: wd.toUpperCase(), day: String(Number(date.slice(8, 10))), mon: mon.toUpperCase() };
}

/** 'today' | 'tomorrow' | null, for the agenda headings. */
export function relativeDay(date, today) {
  if (date === today) return 'today';
  if (date === addDays(today, 1)) return 'tomorrow';
  return null;
}
