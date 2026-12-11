// «Amistosos abiertos» / «pachangas» (migration 0060): an open friendly shared by WhatsApp as
// `<web>?pachanga=<CODE>`. The page keeps the code across the Google sign-in (sessionStorage, like the join links in
// join.js), then shows the match and one action. Every rule stays in the RPCs; pure helpers here, screen in pachanga-ui.js.

const KEY = 'roots_pachanga_code';

/** The code as the server reads it (open_match_code_normal: letters and digits, upper-cased); null when not a code. */
export function normalisePachanga(raw) {
  const code = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{6,12}$/.test(code) ? code : null;
}

/** The code of `?pachanga=…`, normalised, or null. */
export function pachangaFromSearch(search) {
  const raw = new URLSearchParams(search ?? '').get('pachanga');
  return raw == null ? null : normalisePachanga(raw);
}

/** The query string without `pachanga` (other parameters are kept). */
export function withoutPachanga(search) {
  const p = new URLSearchParams(search ?? '');
  if (!p.has('pachanga')) return search ?? '';
  p.delete('pachanga');
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** The code waiting for sign-in, in [storage] (sessionStorage in the page: this tab only, survives the redirect). */
export function pendingPachanga(storage) {
  return {
    save(code) { try { storage?.setItem(KEY, code); } catch { /* private mode */ } },
    load() { try { return normalisePachanga(storage?.getItem(KEY) ?? ''); } catch { return null; } },
    clear() { try { storage?.removeItem(KEY); } catch { /* private mode */ } },
  };
}

/** The Android app's own link for this match. */
export const pachangaAppLink = (code) => `rootsclub://pachanga/${encodeURIComponent(code)}`;

/** The RPC's jsonb as the screen reads it (null = not found or cancelled). */
export function openMatch(j) {
  if (!j || typeof j !== 'object' || !j.id) return null;
  const list = (x) => (Array.isArray(x) ? x : []);
  return {
    id: j.id,
    code: j.code ?? '',
    title: String(j.title ?? '').trim(),
    startsAt: j.starts_at ?? null,
    place: String(j.place ?? '').trim(),
    spots: Number(j.spots ?? 0),
    priceNote: String(j.price_note ?? '').trim(),
    notes: String(j.notes ?? '').trim(),
    status: j.status ?? 'open',
    organizerName: String(j.organizer_name ?? '').trim(),
    isOrganizer: j.is_organizer === true,
    taken: Number(j.taken ?? 0),
    reserves: Number(j.reserves ?? 0),
    myRow: j.my_row ?? null,
    myStatus: j.my_status ?? null,
    mySide: j.my_side ?? null,
    players: list(j.players).map((p) => ({ id: p.id, name: String(p.name ?? ''), status: p.status, side: p.side ?? null, guest: p.guest === true, me: p.me === true })),
    goals: list(j.goals).map((g) => ({ id: g.id, scorer: g.scorer ?? null, assist: g.assist ?? null, side: g.side ?? null, at: g.at ?? null })),
  };
}

/**
 * What the page shows under the match, one at a time:
 * gone | played | organizer | ask | pending | in | reserve | declined | closed (open no more, nothing of mine).
 */
export function pachangaState(m) {
  if (!m || m.status === 'cancelled') return 'gone';
  if (m.status === 'played') return 'played';
  if (m.isOrganizer) return 'organizer';
  const s = m.myStatus;
  if (s === 'pending' || s === 'in' || s === 'reserve' || s === 'declined') return s;
  return m.status === 'open' ? 'ask' : 'closed';
}

/** My place on the waiting list (1 = next in), from the order the server gives; null when I am not a reserve. */
export function reservePosition(players) {
  const reserves = (players ?? []).filter((p) => p.status === 'reserve');
  const i = reserves.findIndex((p) => p.me);
  return i < 0 ? null : i + 1;
}

/** Who is in by bib, the unassigned and the reserves (in the server's order). */
export function sides(players) {
  const all = players ?? [];
  const inn = all.filter((p) => p.status === 'in');
  return {
    peto: inn.filter((p) => p.side === 'peto'),
    sin: inn.filter((p) => p.side === 'sin'),
    none: inn.filter((p) => p.side !== 'peto' && p.side !== 'sin'),
    reserves: all.filter((p) => p.status === 'reserve'),
  };
}

/** The final score by side, counting goals by the scorer's side. */
export function scoreBySide(goals) {
  const out = { peto: 0, sin: 0 };
  for (const g of goals ?? []) if (g.side === 'peto' || g.side === 'sin') out[g.side] += 1;
  return out;
}

/** The goals with names: scorer and assist ids are player rows (unknown = null). */
export function scorers(goals, players) {
  const name = new Map((players ?? []).map((p) => [p.id, p.name]));
  return (goals ?? []).map((g) => ({ id: g.id, side: g.side, scorer: name.get(g.scorer) ?? null, assist: g.assist ? name.get(g.assist) ?? null : null }));
}

const locale = (lang) => (lang === 'en' ? 'en-GB' : 'es-ES');
const cap = (s) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);

/**
 * «Jue 18 dic · 20:30» / «Thu 18 Dec · 20:30»: the instant in the viewer's own time zone (or [timeZone]).
 * '' when unreadable.
 */
export function pachangaWhen(iso, lang, timeZone) {
  const d = new Date(iso ?? '');
  if (!iso || Number.isNaN(d.getTime())) return '';
  const opts = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  if (timeZone) opts.timeZone = timeZone;
  let p;
  try { p = Object.fromEntries(new Intl.DateTimeFormat(locale(lang), opts).formatToParts(d).map((x) => [x.type, x.value])); } catch { return ''; }
  const clean = (s) => String(s ?? '').replace(/\./g, '');
  return `${cap(clean(p.weekday))} ${p.day} ${clean(p.month)} · ${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}

/** The RPC refusals the page explains (the rest are network / unknown). */
export const PACHANGA_ERRORS = ['open_match_not_found', 'open_match_closed', 'open_match_is_organizer'];

/** The refusal named in an RPC error message, else null. */
export function pachangaRefusal(text) {
  const s = String(text ?? '').toLowerCase();
  return PACHANGA_ERRORS.find((k) => s.includes(k)) ?? null;
}
