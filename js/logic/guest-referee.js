// The guest referee («árbitro invitado», 0067): the organiser gives one match's link (`?arbitro=<CODE>`) and its
// 4-digit code; whoever referees opens it on any phone (an iPhone too, no account), types his name and the code, and
// writes the report like the main referee. Pure helpers only (no DOM): the link, the server's answers as the screen
// reads them, the messages, the session token kept on the phone. The screen is js/guest-referee-ui.js.
// Everything from the server is untrusted: mapped here to plain values (colours and links checked), drawn with esc().
import { safeColour, safeUrl } from './public-league.js';
import * as ref from './referee.js';
import { fixtureSanction } from './cards.js';

/** The link's code as the server reads it (spaces and case ignored): letters and digits, 4–16 long; else null. */
export function normaliseArbitro(raw) {
  const code = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{4,16}$/.test(code) ? code : null;
}

/** `?arbitro=…`: undefined when absent (the normal app), null when present but not a code, else the code. */
export function arbitroFromSearch(search) {
  const p = new URLSearchParams(search ?? '');
  if (!p.has('arbitro')) return undefined;
  return normaliseArbitro(p.get('arbitro'));
}

/** The link's states (guest_referee_preview.state); 'not_found' = unknown or blocked link. */
export const STATES = ['open', 'locked', 'no_date', 'not_yet', 'expired', 'validated'];
export const NAME_MIN = 2;
export const NAME_MAX = 40;
export const PIN_LENGTH = 4;
export const MAX_ATTEMPTS = 5;

const str = (x) => (x == null ? '' : String(x).trim());
const int = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Math.trunc(Number(x)));
const instant = (x) => { const t = Date.parse(str(x)); return Number.isNaN(t) ? null : t; };
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : null);
const list = (x) => (Array.isArray(x) ? x : []);
const ROUND_LABELS = ['final', 'third_place', 'semifinal', 'quarterfinal', 'round_of_16', 'round_of_32', 'round_of_64'];

function league(l) {
  const x = obj(l) ?? {};
  return { name: str(x.name), season: str(x.season), colour: safeColour(x.colour), gameFormat: ['11', '7', '5'].includes(str(x.game_format)) ? str(x.game_format) : null };
}

function side(s) {
  const x = obj(s);
  return x ? { id: str(x.id) || null, name: str(x.name), colour: safeColour(x.colour), colour2: safeColour(x.colour2) } : null;
}

function fixtureHead(f) {
  const x = obj(f) ?? {};
  return {
    id: str(x.id) || null, matchday: int(x.matchday), roundLabel: ROUND_LABELS.includes(x.round_label) ? x.round_label : null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(str(x.date)) ? str(x.date) : null,
    kickOff: /^\d{1,2}:\d{2}/.test(str(x.kick_off)) ? str(x.kick_off).slice(0, 5) : null,
    ground: str(x.ground), groundAddress: str(x.ground_address), groundUrl: safeUrl(x.ground_url),
    home: side(x.home), away: side(x.away),
    homeGoals: int(x.home_goals), awayGoals: int(x.away_goals), penHome: int(x.pen_home), penAway: int(x.pen_away),
  };
}

/** guest_referee_preview's jsonb as the screen reads it; null = unknown link (or a blocked league). */
export function preview(j) {
  const x = obj(j);
  if (!x) return null;
  return {
    state: STATES.includes(x.state) ? x.state : 'not_found',
    opensAt: instant(x.opens_at), closesAt: instant(x.closes_at),
    league: league(x.league), fixture: fixtureHead(x.fixture),
  };
}

/** The message key of a link that can't be used now; null when open. */
export function stateMessage(state) {
  if (state === 'open') return null;
  return {
    not_yet: 'web_gr_state_not_yet', expired: 'web_gr_state_expired', validated: 'web_gr_state_validated',
    locked: 'web_gr_state_locked', no_date: 'web_gr_state_no_date',
  }[state] ?? 'web_gr_state_not_found';
}

/** The name as the server keeps it: trimmed, inner spaces collapsed. */
export const cleanName = (raw) => String(raw ?? '').trim().replace(/\s+/g, ' ');
/** What the code field keeps: digits only, at most 4. */
export const cleanPin = (raw) => String(raw ?? '').replace(/\D/g, '').slice(0, PIN_LENGTH);

/** The form's own checks before calling (the server checks again): { name?, pin? } message keys, or null when fine. */
export function checkEntry(name, pin) {
  const out = {};
  const n = cleanName(name);
  if (n.length < NAME_MIN || n.length > NAME_MAX) out.name = 'web_gr_name_bad';
  if (!/^\d{4}$/.test(String(pin ?? '').trim())) out.pin = 'web_gr_pin_bad';
  return Object.keys(out).length ? out : null;
}

/** guest_referee_enter's answer: { ok: true, token, name, fixtureId, closesAt } or { ok: false, error, attemptsLeft }. */
export function enterResult(j) {
  const x = obj(j) ?? {};
  if (x.ok === true && /^[0-9a-z-]{16,128}$/i.test(str(x.token))) {
    return { ok: true, token: str(x.token), name: str(x.name), fixtureId: str(x.fixture_id) || null, closesAt: instant(x.closes_at) };
  }
  return { ok: false, error: str(x.error) || 'unknown', attemptsLeft: int(x.attempts_left) };
}

/**
 * The form's message for a refused entry: { key, n } — [n] for the plural «Te quedan N intentos». The 5th wrong
 * code locks the link (error 'locked', attempts_left 0). [field] = the field it belongs to ('pin' / 'name' / null).
 */
export function enterMessage(res) {
  switch (res?.error) {
    case 'wrong_pin': return { key: 'web_gr_wrong_pin', n: Math.max(1, res.attemptsLeft ?? 1), field: 'pin' };
    case 'invalid_pin': return { key: 'web_gr_pin_bad', n: null, field: 'pin' };
    case 'invalid_name': return { key: 'web_gr_name_bad', n: null, field: 'name' };
    case 'too_many_sessions': return { key: 'web_gr_too_many', n: null, field: null };
    case 'entity_frozen': return { key: 'web_gr_frozen', n: null, field: null };
    case 'unknown': return { key: 'backend_error_unknown', n: null, field: null };
    default: return { key: stateMessage(res?.error) ?? 'backend_error_unknown', n: null, field: null };
  }
}

/** A refused write's session error (raised by every guest_referee_* call): its message key, else null. */
export function sessionError(e) {
  const m = `${e?.detail ?? ''} ${e?.message ?? ''}`.toLowerCase();
  if (m.includes('guest_session_invalid')) return 'web_gr_session_invalid';
  if (m.includes('guest_expired')) return 'web_gr_session_expired';
  if (m.includes('guest_validated')) return 'web_gr_session_validated';
  return null;
}

/** A frozen league (entity_frozen …): the RPC raises instead of answering. */
export const isFrozen = (e) => /entity_frozen/i.test(`${e?.detail ?? ''} ${e?.message ?? ''}`);

// ---------- The session token on this phone ----------

const KEY = (code) => `roots.guestReferee.${code}`;

/**
 * The guest's session for one link, kept on the phone (localStorage) until the match's window closes, so a reload or
 * a closed tab doesn't ask for the code again. [storage] = localStorage (or a stand-in in tests); private mode = memory.
 */
export function tokenStore(storage) {
  const mem = new Map();
  const get = (k) => { try { return storage ? storage.getItem(k) : mem.get(k) ?? null; } catch { return mem.get(k) ?? null; } };
  const set = (k, v) => { try { if (storage) storage.setItem(k, v); else mem.set(k, v); } catch { mem.set(k, v); } };
  const del = (k) => { try { storage?.removeItem(k); } catch { /* private mode */ } mem.delete(k); };
  return {
    save(code, s) { set(KEY(code), JSON.stringify({ token: s.token, name: s.name, closesAt: s.closesAt ?? null })); },
    /** The saved session, or null (none, unreadable or past its window: then it is dropped). */
    load(code, now = Date.now()) {
      let s = null;
      try { s = JSON.parse(get(KEY(code)) ?? 'null'); } catch { s = null; }
      if (!s || typeof s.token !== 'string' || !s.token) { if (s) del(KEY(code)); return null; }
      if (s.closesAt != null && Number(s.closesAt) <= now) { del(KEY(code)); return null; }
      return { token: s.token, name: typeof s.name === 'string' ? s.name : '', closesAt: s.closesAt ?? null };
    },
    clear(code) { del(KEY(code)); },
  };
}

// ---------- The report ----------

const DEFAULT_SIDE = '#455A64';
function actaSide(s) {
  return s?.id ? { id: s.id, name: s.name, colour: s.colour ?? DEFAULT_SIDE, crestPath: null } : { id: '', name: '', colour: '#8A919C', crestPath: null };
}

/**
 * guest_referee_sheet's jsonb as the acta screen reads it (the same shape as the signed-in referee's: referee-ui.js
 * actaBody): { me: { name, closesAt }, league, acta: { fixture, report, events, roster, mvp, sanctioned, tie } };
 * null when unreadable. The guest writes as the main referee (role 'main'); each line carries [guestName] when a
 * guest wrote it («Marcos (invitado)»).
 */
export function sheet(j) {
  const x = obj(j);
  if (!x || !obj(x.fixture)) return null;
  const lg = obj(x.league) ?? {};
  const head = fixtureHead(x.fixture);
  if (!head.id) return null;
  const fixture = {
    id: head.id, leagueId: null, leagueName: str(lg.name), season: str(lg.season), logoPath: null, role: 'main',
    matchday: head.matchday, roundLabel: head.roundLabel, date: head.date, kickOff: head.kickOff,
    ground: { ground: head.ground, address: head.groundAddress, url: head.groundUrl },
    home: actaSide(head.home), away: actaSide(head.away),
  };
  const rules = obj(x.rules) ?? { game_format: lg.game_format, timeouts: lg.timeouts };
  const row = obj(x.report) ?? { fixture_id: head.id, phase: 'ready', status: 'pending', can_edit: true };
  const report = ref.report({ ...row, max_guests: row.max_guests ?? lg.max_guests ?? 0 }, obj(x.periods), rules);
  const events = list(x.events).filter(obj).map((r) => {
    const e = ref.event(r);
    return e && { ...e, guestName: str(r.guest_name) || null };
  }).filter(Boolean);
  const mvps = list(x.mvps).filter(obj);
  const me = str(obj(x.me)?.name);
  return {
    me: { name: me, closesAt: instant(obj(x.me)?.closes_at) },
    league: league(lg),
    acta: {
      fixture, report, events, me: me || null,
      roster: list(x.roster).filter(obj).map(ref.person),
      mvp: mvps[0] ? ref.mvp(mvps[0]) : null,
      sanctioned: list(x.sanctioned).filter(obj).map(fixtureSanction).filter(Boolean),
      tie: ref.fixtureTie(obj(x.tie)),
    },
  };
}
