// Demo of the guest referee's page (`?demo=1&arbitro=<CODE>`, 0067): the same calls as createGuestRefereeApi
// (data-supabase.js), answering the raw jsonb the RPCs return, over one in-memory match. Only loaded with ?demo=1 on a
// local host (or a config built with --allow-demo); nothing is sent anywhere and nothing is saved.
//   DEMO1234      today's semifinal CD Roots – UD Norte (fútbol 7, 2 × 25′, 2 guests a side), first half 14′ in;
//                 code 1234. Five wrong codes lock it (reload the page to start again).
//   DEMOLOCK      locked (too many wrong codes)       DEMOPRONTO    not yet (the match is in 2 days)
//   DEMOAYER      expired (two days ago)               DEMOVALIDA    the report is already validated
//   DEMOSINFECHA  the match has no date yet            any other     unknown link (null)
// A level match at «Final» asks for penalties (it is a knockout). `&offline=1`: every call fails as offline.
import * as ref from './logic/referee.js';
import { addDays, zoned } from './logic/time.js';
import { wallToInstant } from './logic/public-league.js';
import { perStep } from './data-fake.js';

const ZONE = 'Europe/Madrid';
const PIN = '1234';
const REFEREE = 'Javier Ortega';
const SESSIONS_KEY = 'roots.demoGuestSessions';

const refuse = (detail, kind = 'unknown') => Object.assign(new Error(kind), { kind, detail });
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());

function randomToken() {
  const bytes = new Uint8Array(32);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** [storage] keeps the demo's sessions across a reload (sessionStorage in the browser; none in tests). */
export function createFakeGuestReferee({ now = new Date(), clock = () => Date.now(), offline = false, storage = globalThis.sessionStorage ?? null } = {}) {
  const t0 = now.getTime();
  const min = 60_000;
  const today = zoned(now, ZONE).date;
  const league = { name: 'Copa Primavera', season: '2026-27', colour: '#2E7D32', game_format: '7', timeouts: 'half', max_guests: 2 };
  const periods = { minutes: 25, count: 2 };
  const home = { id: 'lt-roots', name: 'CD Roots', colour: '#C62828', colour2: '#FFFFFF' };
  const away = { id: 'lt-norte', name: 'UD Norte', colour: '#1565C0', colour2: '#FFFFFF' };
  const ground = { ground: 'Campo Municipal Roots', ground_address: 'Calle del Deporte 12, Madrid', ground_url: 'https://maps.app.goo.gl/demo' };
  const k1 = t0 - 14 * min;
  const kickOff = zoned(new Date(k1), ZONE).time.slice(0, 5);

  const first = ['Álex', 'Bruno', 'Carlos', 'Dani', 'Edu', 'Fran', 'Guille', 'Héctor', 'Iker'];
  const last = ['Ruiz', 'Soto', 'Pardo', 'Gil', 'Mora', 'Vidal', 'León', 'Sanz', 'Ríos', 'Cano'];
  const numbers = [1, 2, 3, 4, 5, 6, 7, 9, 10];
  const roster = [home, away].flatMap((s, t) => first.map((f, i) => ({
    id: `${s.id}-p${i + 1}`, kind: 'league_player', side: s.id, name: `${f} ${last[(i + t * 4) % last.length]}`, number: numbers[i],
  })));
  let guests = [];
  let guestSeq = 0;
  const everyone = () => [...roster, ...guests];
  const pl = (side, n) => roster.find((p) => p.side === side && p.number === n);
  const refOf = (p) => (p ? { id: p.id, kind: p.kind, name: p.name, number: p.number } : null);

  let report = { phase: 'first_half', firstHalfAt: k1, halfTimeAt: null, secondHalfAt: null, finalAt: null, period: 1, periodAt: k1, breakAt: null, periods, status: 'pending' };
  let mvp = null;
  let pens = { home: null, away: null };
  let seq = 0;
  // A goal by the absent main referee's earlier writing (no guest) and a yellow another guest («Luis») wrote.
  let events = [
    { id: `gev${++seq}`, side: home.id, kind: 'goal', minute: 6, added: 0, person: refOf(pl(home.id, 9)), assist: refOf(pl(home.id, 7)), createdAt: k1 + 6 * min, guest: null },
    { id: `gev${++seq}`, side: away.id, kind: 'yellow', minute: 11, added: 0, person: refOf(pl(away.id, 5)), assist: null, createdAt: k1 + 11 * min, guest: 'Luis' },
  ];

  // The links: their date (the window follows it) and what else blocks them.
  const window = (date) => (date ? { opens: wallToInstant(date, '00:00', ZONE)?.getTime() ?? null, closes: wallToInstant(addDays(date, 1), '06:00', ZONE)?.getTime() ?? null } : { opens: null, closes: null });
  const links = {
    DEMO1234: { date: today },
    DEMOLOCK: { date: today, locked: true },
    DEMOPRONTO: { date: addDays(today, 2) },
    DEMOAYER: { date: addDays(today, -2) },
    DEMOVALIDA: { date: today, validated: true },
    DEMOSINFECHA: { date: null },
  };
  const fails = new Map();
  const linkOf = (raw) => { const code = String(raw ?? '').toUpperCase().replace(/\s/g, ''); return links[code] ? { code, ...links[code] } : null; };

  function stateOf(l, at = clock()) {
    if (l.validated || (l.code === 'DEMO1234' && report.status === 'validated')) return 'validated';
    if (!l.date) return 'no_date';
    const w = window(l.date);
    if (at < w.opens) return 'not_yet';
    if (at >= w.closes) return 'expired';
    return l.locked || (fails.get(l.code) ?? 0) >= 5 ? 'locked' : 'open';
  }

  // Sessions: token → { code, name }, kept in [storage] so a reload of the demo does not ask again.
  const sessions = new Map(Object.entries((() => { try { return JSON.parse(storage?.getItem(SESSIONS_KEY) ?? '{}') ?? {}; } catch { return {}; } })()));
  const keepSessions = () => { try { storage?.setItem(SESSIONS_KEY, JSON.stringify(Object.fromEntries(sessions))); } catch { /* private mode */ } };

  const net = () => { if (offline) throw refuse('TypeError: Failed to fetch', 'network'); };
  const later = (v) => new Promise((r) => setTimeout(() => r(v), 120));

  /** guest_referee_begin: a known session of an open match, else the session errors. */
  function begin(token) {
    net();
    const s = sessions.get(token);
    const l = s && linkOf(s.code);
    if (!l) throw refuse('guest_session_invalid', 'not_allowed');
    const st = stateOf(l);
    if (st === 'validated') throw refuse('guest_validated', 'not_allowed');
    if (st === 'expired' || st === 'not_yet' || st === 'no_date') throw refuse('guest_expired', 'not_allowed');
    return s;
  }

  const fixtureHead = (l, withIds) => ({
    ...(withIds ? { id: 'gfx1' } : {}), matchday: null, round_label: 'semifinal', date: l.date, kick_off: kickOff, ...ground,
    home: withIds ? home : { name: home.name, colour: home.colour, colour2: home.colour2 },
    away: withIds ? away : { name: away.name, colour: away.colour, colour2: away.colour2 },
    home_goals: report.phase === 'final' || report.status === 'validated' ? score()[0] : null,
    away_goals: report.phase === 'final' || report.status === 'validated' ? score()[1] : null,
    pen_home: pens.home, pen_away: pens.away,
  });
  const score = () => ref.score(events, home.id, away.id);
  const rosterNow = () => everyone();

  function eventRow(e) {
    const who = (p, prefix = '') => ({
      [`${prefix}player_id`]: null, [`${prefix}league_player_id`]: p?.kind === 'league_player' ? p.id : null, [`${prefix}guest_id`]: p?.kind === 'guest' ? p.id : null,
      [prefix ? 'assist_name' : 'name']: p?.name ?? null, [prefix ? 'assist_shirt_number' : 'shirt_number']: p?.number ?? null,
    });
    return { event_id: e.id, league_team_id: e.side, kind: e.kind, minute: e.minute, added: e.added, ...who(e.person), ...who(e.assist, 'assist_'), created_at: iso(e.createdAt), guest_name: e.guest,
      // 0069: who wrote it; the demo's line without a guest is the assigned referee's (written with his account).
      author: e.guest ? 'guest' : 'referee', author_name: e.guest ?? REFEREE };
  }

  function check(draft, editingId) {
    if (report.phase === 'ready') throw refuse('report_not_started');
    if (ref.checkEvent(draft, home.id, away.id, rosterNow(), false)) throw refuse('invalid report event');
  }
  const find = (p) => refOf(p && everyone().find((x) => x.id === p.id && x.kind === p.kind));
  const tieNeeds = () => { const [h, a] = score(); return report.phase === 'final' && h === a && pens.home == null; };

  return {
    demo: true,
    async preview(code) {
      net();
      const l = linkOf(code);
      if (!l) return later(null);
      const w = window(l.date);
      return later({ state: stateOf(l), opens_at: iso(w.opens), closes_at: iso(w.closes), league: { name: league.name, season: league.season, colour: league.colour, game_format: league.game_format }, fixture: fixtureHead(l, false) });
    },
    async enter(code, pin, name) {
      net();
      const l = linkOf(code);
      if (!l) return later({ ok: false, error: 'not_found' });
      const st = stateOf(l);
      if (st !== 'open') return later({ ok: false, error: st });
      const n = String(name ?? '').trim().replace(/\s+/g, ' ');
      if (n.length < 2 || n.length > 40) return later({ ok: false, error: 'invalid_name' });
      if (!/^\d{4}$/.test(String(pin ?? '').trim())) return later({ ok: false, error: 'invalid_pin' });
      if (String(pin).trim() !== PIN) {
        const f = Math.min((fails.get(l.code) ?? 0) + 1, 5);
        fails.set(l.code, f);
        const left = Math.max(5 - f, 0);
        return later({ ok: false, error: left === 0 ? 'locked' : 'wrong_pin', attempts_left: left });
      }
      fails.set(l.code, 0);
      const token = randomToken();
      sessions.set(token, { code: l.code, name: n });
      keepSessions();
      return later({ ok: true, token, name: n, fixture_id: 'gfx1', closes_at: iso(window(l.date).closes) });
    },
    async sheet(token) {
      const s = begin(token);
      const l = linkOf(s.code);
      const [hg, ag] = score();
      const started = report.phase !== 'ready';
      return later({
        me: { name: s.name, closes_at: iso(window(l.date).closes) },
        league,
        fixture: fixtureHead(l, true),
        report: { fixture_id: 'gfx1', phase: report.phase, first_half_at: iso(report.firstHalfAt), half_time_at: iso(report.halfTimeAt), second_half_at: iso(report.secondHalfAt),
          final_at: iso(report.finalAt), status: report.status, referee_name: REFEREE, validated_at: null,
          home_goals: started ? hg : null, away_goals: started ? ag : null, max_guests: league.max_guests, can_edit: true },
        periods: { period: report.period, period_at: iso(report.periodAt), break_at: iso(report.breakAt), period_minutes: (report.periods ?? periods).minutes, periods: (report.periods ?? periods).count },
        rules: { game_format: league.game_format, timeouts: league.timeouts },
        guest_rules: null,
        roster: rosterNow().map((p) => ({ person_id: p.id, kind: p.kind, league_team_id: p.side, name: p.name, shirt_number: p.number })),
        events: ref.ordered(events).map(eventRow),
        mvps: mvp ? [{ league_team_id: everyone().find((p) => p.id === mvp.id)?.side ?? null, kind: mvp.kind, person_id: mvp.id, name: mvp.name, shirt_number: mvp.number, hidden: false }] : [],
        tie: { knockout: true, round_label: 'semifinal', leg: null, legs: 1, aggregate_home: started ? hg : null, aggregate_away: started ? ag : null,
          needs_penalties: tieNeeds(), winner_team_id: null, penalties_home: pens.home, penalties_away: pens.away },
        sanctioned: [{ player_id: null, league_player_id: `${away.id}-p4`, league_team_id: away.id, reason: 'red', matches_left: 1 }],
      });
    },
    async setPeriod(token, step) {
      begin(token);
      const setup = report.phase === 'ready' || !report.periods ? periods : report.periods;
      const ph = perStep(step, setup);
      if (!ph) throw refuse('invalid report phase');
      report = { ...ref.withStep(report, ph, clock(), periods), status: report.status };
      if (report.phase === 'ready') report.periods = null;
      if (report.phase !== 'final') pens = { home: null, away: null };
      return later(null);
    },
    async addEvent(token, draft) {
      const s = begin(token);
      check(draft, null);
      const e = { id: `gev${++seq}`, side: draft.side, kind: draft.kind, minute: draft.minute, added: draft.added ?? 0, person: find(draft.person), assist: find(draft.assist), createdAt: clock(), guest: s.name };
      events.push(e);
      return later(e.id);
    },
    async updateEvent(token, eventId, draft) {
      begin(token);
      if (!events.some((e) => e.id === eventId)) throw refuse('not allowed: league report', 'not_allowed');
      check(draft, eventId);
      events = events.map((e) => (e.id === eventId ? { ...e, side: draft.side, kind: draft.kind, minute: draft.minute, added: draft.added ?? 0, person: find(draft.person), assist: find(draft.assist) } : e));
      return later(null);
    },
    async deleteEvent(token, eventId) {
      begin(token);
      if (!events.some((e) => e.id === eventId)) throw refuse('not allowed: league report', 'not_allowed');
      events = events.filter((e) => e.id !== eventId);
      return later(null);
    },
    async addGuest(token, side, name, number) {
      begin(token);
      const ok = ref.checkGuest(name, number == null ? '' : String(number));
      if ((side !== home.id && side !== away.id) || !ok) throw refuse('invalid guest');
      if (guests.filter((g) => g.side === side).length >= league.max_guests) throw refuse('limit: guests per team');
      const g = { id: `gg${++guestSeq}`, kind: 'guest', side, name: ok.name, number: ok.number };
      guests.push(g);
      return later(g.id);
    },
    async deleteGuest(token, guestId) {
      begin(token);
      const his = (p) => p?.kind === 'guest' && p.id === guestId;
      if (!guests.some((g) => g.id === guestId)) throw refuse('not allowed: league report', 'not_allowed');
      guests = guests.filter((g) => g.id !== guestId);
      events = events.filter((e) => !his(e.person)).map((e) => (his(e.assist) ? { ...e, assist: null } : e));
      if (his(mvp)) mvp = null;
      return later(null);
    },
    async setMvp(token, person) {
      begin(token);
      if (person && !everyone().some((p) => p.id === person.id && p.kind === person.kind)) throw refuse('invalid report mvp');
      mvp = person ? find(person) : null;
      return later(null);
    },
    async setPenalties(token, h, a) {
      begin(token);
      const [hg, ag] = score();
      if (report.phase !== 'final' || hg !== ag || !ref.checkPenalties(h, a)) throw refuse('invalid penalties');
      pens = { home: h, away: a };
      return later(null);
    },
  };
}
