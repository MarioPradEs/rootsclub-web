// The referee's live report («acta», 0043–0056), pure rules: the same as the Android app's RefereeRules, LiveClock,
// LivePeriods and FutsalRules (android/.../domain/logic), so the web shows and checks exactly what Android does and the
// server (RPCs, triggers) accepts. Instants are epoch milliseconds (numbers); null = not stamped.

export const PHASES = ['ready', 'first_half', 'half_time', 'second_half', 'final'];
export const KINDS = ['goal', 'own_goal', 'yellow', 'second_yellow', 'red', 'foul', 'timeout'];
export const MAX_MINUTE = 150;
export const MAX_ADDED = 30;
export const WARNING_FOULS = 5;
export const SENDING_OFF_SECONDS = 120;
const CLOCK_MAX = 200;

export const DEFAULT_PERIODS = Object.freeze({ minutes: 45, count: 2 });

export const isRunning = (phase) => phase === 'first_half' || phase === 'second_half';
export const isGoal = (kind) => kind === 'goal' || kind === 'own_goal';
export const isCard = (kind) => kind === 'yellow' || kind === 'second_yellow' || kind === 'red';
export const isSendingOff = (kind) => kind === 'second_yellow' || kind === 'red';
export const futsalOnly = (kind) => kind === 'foul' || kind === 'timeout';
export const needsPerson = (kind) => isCard(kind);

// ---------- Periods (0048) ----------

/** Stored columns to a length; out of range = 2 × 45 (MatchPeriods.orDefault). */
export function periodsOf(minutes, count) {
  const m = Number(minutes), c = Number(count ?? 2);
  return Number.isInteger(m) && m >= 5 && m <= 60 && (c === 2 || c === 4) ? { minutes: m, count: c } : { ...DEFAULT_PERIODS };
}
export const perHalf = (p) => Math.max(1, Math.floor(p.count / 2));
export const halfLength = (p) => p.minutes * perHalf(p);
export const startOf = (p, period) => (period - 1) * p.minutes;
export const endOf = (p, period) => period * p.minutes;
export const halfOfPeriod = (p, period) => (period <= perHalf(p) ? 1 : 2);

/** The period being played or just ended; reports without one take it from the phase. */
export function currentPeriod(r) {
  const p = r.periods ?? DEFAULT_PERIODS;
  if (r.period != null) return Math.min(Math.max(r.period, 1), p.count);
  switch (r.phase) {
    case 'half_time': return perHalf(p);
    case 'second_half': return perHalf(p) + 1;
    case 'final': return p.count;
    default: return 1;
  }
}

/** The real half time (not a break between quarters). */
export const isHalfTime = (r) => r.phase === 'half_time' && currentPeriod(r) === perHalf(r.periods ?? DEFAULT_PERIODS);

const between = (from, to) => (from == null ? 0 : Math.max(0, Math.floor((to - from) / 1000)));

function periodStart(r, period) {
  return r.periodAt ?? (period > perHalf(r.periods ?? DEFAULT_PERIODS) ? r.secondHalfAt : r.firstHalfAt);
}

/** Seconds on the clock (LiveClock.elapsedSeconds): each period starts at its own minute; still at a break and at the end. */
export function elapsedSeconds(r, now) {
  const p = r.periods ?? DEFAULT_PERIODS;
  const cur = currentPeriod(r);
  const base = startOf(p, cur) * 60;
  const start = periodStart(r, cur);
  switch (r.phase) {
    case 'first_half': case 'second_half': return base + between(start, now);
    case 'half_time': return base + between(start, r.breakAt ?? r.halfTimeAt ?? now);
    case 'final': return base + between(start, r.finalAt ?? r.breakAt ?? now);
    default: return 0;
  }
}

/** "67:12". */
export const clockText = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

/** The half a line noted now belongs to (LivePeriods.halfOf): null before kick-off and after the end. */
function halfNow(r) {
  const p = r.periods ?? DEFAULT_PERIODS;
  if (r.phase === 'ready' || r.phase === 'final') return null;
  if (r.phase === 'half_time') return halfOfPeriod(p, Math.min(currentPeriod(r) + 1, p.count));
  return halfOfPeriod(p, currentPeriod(r));
}

/** LiveClock.moment: the clock's minute (at least 1) and half; at a break the end of the period played. */
export function moment(r, now) {
  const half = halfNow(r);
  if (half == null) return null;
  const p = r.periods ?? DEFAULT_PERIODS;
  const minute = r.phase === 'half_time' ? endOf(p, currentPeriod(r)) : Math.floor(elapsedSeconds(r, now) / 60);
  return { minute: Math.min(Math.max(minute, 1), CLOCK_MAX), half };
}

/**
 * RefereeRules.clockMinute: the minute a line written now gets. Past the end of the running period it is «end+N»;
 * the first minute of a later period is its own (21′ at the start of a 2 × 20 second half). Null before / after.
 */
export function clockMinute(r, now) {
  const m0 = moment(r, now);
  if (!m0) return null;
  const p = r.periods ?? DEFAULT_PERIODS;
  const cur = currentPeriod(r);
  const m = isRunning(r.phase) ? Math.max(m0.minute, startOf(p, cur) + 1) : m0.minute;
  const end = endOf(p, cur);
  return m > end ? { minute: end, added: Math.min(m - end, MAX_ADDED) } : { minute: Math.min(Math.max(m, 0), MAX_MINUTE), added: 0 };
}

/** LivePeriods.next: kick-off, each period followed by a break, the last one by the end; null after the end. */
export function nextStep(r) {
  const p = r.periods ?? DEFAULT_PERIODS;
  const cur = currentPeriod(r);
  switch (r.phase) {
    case 'ready': return { phase: 'first_half', period: 1 };
    case 'first_half': case 'second_half': return cur >= p.count ? { phase: 'final', period: p.count } : { phase: 'half_time', period: cur };
    case 'half_time': { const n = cur + 1; return { phase: n <= perHalf(p) ? 'first_half' : 'second_half', period: n }; }
    default: return null;
  }
}

/** Position of a step (0 = not started … 2 × periods = full time), as set_league_report_period numbers them. */
export function stepIndex(step, p) {
  switch (step.phase) {
    case 'ready': return 0;
    case 'first_half': case 'second_half': return 2 * step.period - 1;
    case 'half_time': return 2 * step.period;
    default: return 2 * p.count;
  }
}

/** set_league_report_period on a report (the demo backend): stamps set when reached, cleared when going back. */
export function withStep(r, step, at, league) {
  const setup = r.phase === 'ready' || step.phase === 'ready' || !r.periods ? league : r.periods;
  const n = setup.count;
  const s = stepIndex(step, setup);
  const changed = r.phase !== step.phase || currentPeriod(r) !== step.period;
  const stamp = (reached, old) => (s < reached ? null : s === reached && changed ? at : old ?? at);
  const running = isRunning(step.phase);
  return {
    ...r, phase: step.phase, period: step.period, periods: s === 0 ? null : setup,
    firstHalfAt: stamp(1, r.firstHalfAt), halfTimeAt: stamp(n, r.halfTimeAt), secondHalfAt: stamp(n + 1, r.secondHalfAt), finalAt: stamp(2 * n, r.finalAt),
    periodAt: s === 0 ? null : running && changed ? at : r.periodAt,
    breakAt: s === 0 || running ? null : changed ? at : r.breakAt,
  };
}

// ---------- Minutes and lines ----------

/** «34», «45+2»; blank = no minute ({ minute: null }). Null when it is not a minute. */
export function parseMinute(text) {
  const t = String(text ?? '').trim().replace(/['′]$/, '').trim();
  if (!t) return { minute: null, added: 0 };
  const parts = t.split('+').map((x) => x.trim());
  if (parts.length > 2 || parts.some((x) => !/^\d{1,3}$/.test(x))) return null;
  const minute = Number(parts[0]), added = Number(parts[1] ?? 0);
  if (minute > MAX_MINUTE || added > MAX_ADDED) return null;
  return { minute, added };
}

export const formatMinute = (minute, added = 0) => (minute == null ? '' : added > 0 ? `${minute}+${added}` : String(minute));

/** Lines in match order: by minute (none last), added time, then as written. */
export function ordered(events) {
  const big = Number.MAX_SAFE_INTEGER;
  return [...events].sort((a, b) => (a.minute ?? big) - (b.minute ?? big) || (a.added ?? 0) - (b.added ?? 0)
    || (a.createdAt ?? big) - (b.createdAt ?? big) || String(a.id).localeCompare(String(b.id)));
}

/** The score from the lines: goals of a side plus own goals of the other. */
export function score(events, homeId, awayId) {
  const of = (side, other) => Math.min(99, events.filter((e) => (e.kind === 'goal' && e.side === side) || (e.kind === 'own_goal' && e.side === other)).length);
  return [of(homeId, awayId), of(awayId, homeId)];
}

const samePerson = (a, b) => !!a && !!b && a.id === b.id && a.kind === b.kind;

/** 0047: «Amarilla» to a player already booked (and not sent off) in this report is his second yellow. */
export function cardKind(kind, person, events, editingId = null) {
  if (kind !== 'yellow' || !person) return kind;
  const his = events.filter((e) => e.id !== editingId && samePerson(e.person, person));
  const booked = his.some((e) => e.kind === 'yellow');
  const off = his.some((e) => e.kind === 'second_yellow' || e.kind === 'red');
  return booked && !off ? 'second_yellow' : kind;
}

/** add_league_report_event's checks (RefereeRules.checkEvent): null = fine, else 'bad_event'. */
export function checkEvent(draft, homeId, awayId, roster, futsal = false) {
  if (draft.side !== homeId && draft.side !== awayId) return 'bad_event';
  if (!KINDS.includes(draft.kind)) return 'bad_event';
  if (futsalOnly(draft.kind) && !futsal) return 'bad_event';
  if (draft.kind === 'timeout' && draft.person) return 'bad_event';
  if ((draft.minute != null && (draft.minute < 0 || draft.minute > MAX_MINUTE)) || (draft.added ?? 0) < 0 || (draft.added ?? 0) > MAX_ADDED) return 'bad_event';
  const onSide = (p) => roster.some((x) => x.id === p.id && x.kind === p.kind && x.side === draft.side);
  if (draft.person && !onSide(draft.person)) return 'bad_event';
  if (needsPerson(draft.kind) && !draft.person) return 'bad_event';
  if (draft.assist && (draft.kind !== 'goal' || !onSide(draft.assist) || samePerson(draft.assist, draft.person))) return 'bad_event';
  return null;
}

// ---------- Fútbol sala (0056) ----------

export const halfOfMinute = (minute, p) => (minute <= halfLength(p) ? 1 : 2);

/** The half of a line: by its minute, else by when it was written (after the second half's kick-off = 2). */
export function halfOf(e, p, secondHalfAt) {
  if (e.minute != null) return halfOfMinute(e.minute, p);
  return secondHalfAt != null && e.createdAt != null && e.createdAt >= secondHalfAt ? 2 : 1;
}

/** The half the counters show: the first until the real half time, then the second. */
export function currentHalf(r) {
  if (r.phase === 'ready') return 1;
  if (isHalfTime(r) || r.phase === 'final') return 2;
  return halfOfPeriod(r.periods ?? DEFAULT_PERIODS, currentPeriod(r));
}

export function fouls(events, side, half, p, secondHalfAt) {
  return events.filter((e) => e.kind === 'foul' && e.side === side && halfOf(e, p, secondHalfAt) === half).length;
}

/** 'warning' at the 5th foul («la siguiente es doble penalti»), 'double' from the 6th, else null. */
export const foulNote = (n) => (n > WARNING_FOULS ? 'double' : n === WARNING_FOULS ? 'warning' : null);

/** The place of a foul among its side's fouls of its half (1 = first): 6 and over is a «doble penalti». */
export function foulNumber(e, events, p, secondHalfAt) {
  const half = halfOf(e, p, secondHalfAt);
  const same = ordered(events).filter((x) => x.kind === 'foul' && x.side === e.side && halfOf(x, p, secondHalfAt) === half);
  return same.findIndex((x) => x.id === e.id) + 1;
}

/** The side may still call a timeout in [half] (rule 'half' = one per half, 'match' = one per match). */
export function timeoutLeft(events, side, half, rule, p, secondHalfAt, editingId = null) {
  return !events.some((e) => e.kind === 'timeout' && e.side === side && e.id !== editingId
    && (rule === 'match' || halfOf(e, p, secondHalfAt) === half));
}

/**
 * When each running 2-minute reduction ends: one per sending-off still in its 2 minutes at [now], minus those an
 * opponent goal ended (each goal ends the oldest one running then). Sorted, soonest first.
 */
export function reductionsOf(sendingsOff, opponentGoals, now) {
  const running = [...sendingsOff].sort((a, b) => a - b).map((s) => [s, s + SENDING_OFF_SECONDS * 1000]);
  const ended = new Set();
  for (const goal of [...opponentGoals].sort((a, b) => a - b)) {
    const i = running.findIndex(([s, e], idx) => !ended.has(idx) && s < goal && e > goal);
    if (i >= 0) ended.add(i);
  }
  return running.filter(([, e], i) => !ended.has(i) && e > now).map(([, e]) => e).sort((a, b) => a - b);
}

/** A side's reductions in the report: its reds and second yellows; the other side's goals and its own own goals. */
export function reductions(events, side, now) {
  const off = events.filter((e) => isSendingOff(e.kind) && e.side === side && e.createdAt != null).map((e) => e.createdAt);
  const against = events.filter((e) => e.createdAt != null && ((e.kind === 'goal' && e.side !== side) || (e.kind === 'own_goal' && e.side === side))).map((e) => e.createdAt);
  return reductionsOf(off, against, now);
}

/** «1:42»: what is left, rounded up to the second; null when over. */
export function countdown(endsAt, now) {
  const left = Math.ceil((endsAt - now) / 1000);
  if (left <= 0) return null;
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

// ---------- Guests («invitados», 0043) ----------

export const GUEST_NAME_MAX = 60;

/** A side's guests in the roster, as written. */
export const guestsOf = (roster, side) => roster.filter((p) => p.kind === 'guest' && p.side === side);

/**
 * May the referee add a guest to [side]? null = yes; 'none' = the league allows no guests (max_guests 0);
 * 'limit' = that side already has the league's maximum; 'locked' = the report can't be written (validated, assistant…).
 * Guests can be added before kick-off too (add_league_match_guest only needs a writable report).
 */
export function guestBlock(a, side, editing) {
  if (!editing) return 'locked';
  const max = a.report.maxGuests ?? 0;
  if (max <= 0) return 'none';
  return guestsOf(a.roster, side).length >= max ? 'limit' : null;
}

/** RefereeRules.checkGuest: name 2–60 (trimmed), dorsal blank or 0–99. { name, number } or null when wrong. */
export function checkGuest(name, numberText) {
  const n = String(name ?? '').trim();
  const raw = String(numberText ?? '').trim();
  if (n.length < 2 || n.length > GUEST_NAME_MAX) return null;
  if (raw && !/^\d{1,2}$/.test(raw)) return null;
  return { name: n, number: raw ? Number(raw) : null };
}

/** The lines that go with a guest when he is removed (delete_league_match_guest: his own lines; he is only taken off as assist). */
export const guestLines = (events, guestId) => events.filter((e) => e.person?.kind === 'guest' && e.person.id === guestId);

// ---------- Penalties (0044) ----------

export const MAX_PENALTIES = 99;

/** `league_fixture_tie` (0044): the fixture's knockout tie as its referee may read it; null when not readable. */
export function fixtureTie(row) {
  if (!row || typeof row !== 'object') return null;
  const int = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Math.trunc(Number(x)));
  return {
    knockout: !!row.knockout, leg: int(row.leg), legs: int(row.legs) ?? 1, needsPenalties: !!row.needs_penalties,
    aggregateHome: int(row.aggregate_home), aggregateAway: int(row.aggregate_away),
    penaltiesHome: int(row.penalties_home), penaltiesAway: int(row.penalties_away),
  };
}

/**
 * ReportPenalties.step: at full time of a knockout match 'ask' when it decides a level tie and has no shoot-out yet,
 * 'done' once written; 'none' before full time, outside a knockout or when not level.
 */
export function penaltiesStep(phase, tie) {
  if (!tie || !tie.knockout || phase !== 'final') return 'none';
  if (tie.penaltiesHome != null && tie.penaltiesAway != null) return 'done';
  return tie.needsPenalties ? 'ask' : 'none';
}

/** What set_league_penalties accepts from the referee: both 0–99 and different. { home, away } or null. */
export function checkPenalties(homeText, awayText) {
  const read = (x) => (/^\d{1,2}$/.test(String(x ?? '').trim()) ? Number(String(x).trim()) : null);
  const home = read(homeText), away = read(awayText);
  if (home == null || away == null || home > MAX_PENALTIES || away > MAX_PENALTIES || home === away) return null;
  return { home, away };
}

// ---------- The report as a screen reads it ----------

/** What the screen may do with [a] = { fixture, report, events, roster }. */
export function abilities(a, now = Date.now()) {
  const { fixture: f, report: r } = a;
  const sidesKnown = !!(f.home.id && f.away.id);
  const validated = r.status === 'validated';
  const assistant = f.role === 'assistant';
  const editing = sidesKnown && r.canEdit && !validated && !assistant;
  const started = r.phase !== 'ready';
  const futsal = r.gameFormat === '5';
  const canWriteLines = editing && started;
  const p = r.periods ?? DEFAULT_PERIODS;
  const half = currentHalf(r);
  return {
    sidesKnown, validated, assistant, editing, started, futsal, canWriteLines, half,
    next: editing ? nextStep(r) : null,
    guestBlock: (side) => guestBlock(a, side, editing),
    fouls: (side) => fouls(a.events, side, half, p, r.secondHalfAt),
    timeoutLeft: (side) => timeoutLeft(a.events, side, half, r.timeouts, p, r.secondHalfAt),
    canCallTimeout: (side) => futsal && canWriteLines && isRunning(r.phase) && timeoutLeft(a.events, side, half, r.timeouts, p, r.secondHalfAt),
    reductions: (side, at = now) => (!futsal || r.phase === 'final' ? [] : reductions(a.events, side, at)),
    foulNumber: (e) => foulNumber(e, a.events, p, r.secondHalfAt),
    goals: () => (r.homeGoals != null && r.awayGoals != null ? [r.homeGoals, r.awayGoals] : score(a.events, f.home.id, f.away.id)),
  };
}

/**
 * «Mis partidos a pitar» (RefereeRules.split + todayFirst): still to play (today's first, then soonest; no date last),
 * then the played ones, latest first.
 */
export function split(fixtures, today) {
  const isDone = (f) => f.phase === 'final' || f.status === 'validated' || (f.played && f.phase === 'ready');
  const key = (f) => `${f.date ?? '9999-12-31'} ${f.kickOff ?? '99:99'} ${String(f.matchday ?? 999).padStart(3, '0')}`;
  const open = fixtures.filter((f) => !isDone(f)).sort((a, b) => key(a).localeCompare(key(b)));
  const done = fixtures.filter(isDone).sort((a, b) => `${b.date ?? ''} ${b.kickOff ?? ''}`.localeCompare(`${a.date ?? ''} ${a.kickOff ?? ''}`));
  return { today: open.filter((f) => f.date === today), coming: open.filter((f) => f.date !== today), done };
}

/** A refused write (LeagueRefusals) as a string key; null = not a known refusal. */
export function refusal(message) {
  const m = String(message ?? '').toLowerCase();
  if (m.includes('timeouts_used_up')) return 'league_error_timeouts_used_up';
  if (m.includes('fixture_sides_missing')) return 'league_error_sides_missing';
  if (m.includes('report_not_started')) return 'league_error_report_not_started';
  if (m.includes('limit: guests')) return 'league_error_guest_limit';
  if (m.includes('invalid guest')) return 'league_error_bad_guest';
  if (/invalid report (event|mvp|phase)|limit: 200 events|invalid league format/.test(m)) return 'league_error_bad_event';
  if (/not allowed|row-level security|permission denied/.test(m)) return 'league_error_not_allowed';
  return null;
}

// ---------- Rows (RefereeMapping) ----------

const instant = (text) => { if (!text) return null; const t = Date.parse(text); return Number.isNaN(t) ? null : t; };
const phaseOf = (code) => (PHASES.includes(code) ? code : 'ready');
const DEFAULT_SIDE_COLOUR = '#455A64';

function sideOf(id, name, colour, crest = null) {
  const crestPath = typeof crest === 'string' && crest.trim() ? crest.trim() : null;
  return id ? { id, name: name ?? '', colour: colour || DEFAULT_SIDE_COLOUR, crestPath } : { id: '', name: '', colour: '#8A919C', crestPath: null };
}

/** Adds each league's logo (`my_league_brands`, 0049) to referee leagues or fixtures by leagueId; none = null. */
export function withLogos(list, brands) {
  const logos = new Map((brands ?? []).filter((b) => b?.league_id).map((b) => [b.league_id, typeof b.logo_path === 'string' && b.logo_path.trim() ? b.logo_path.trim() : null]));
  return list.map((x) => ({ ...x, logoPath: logos.get(x.leagueId) ?? null }));
}

/** `my_referee_leagues`. */
export const league = (row) => ({ refereeId: row.referee_id, leagueId: row.league_id, leagueName: row.league_name ?? '', season: row.season ?? '', name: row.name ?? '', toPlay: row.to_play ?? 0 });

/** `my_referee_fixtures`. */
export function fixture(row) {
  const played = row.home_goals != null && row.away_goals != null;
  return {
    id: row.fixture_id, leagueId: row.league_id, leagueName: row.league_name ?? '', season: row.season ?? '', refereeId: row.referee_id,
    role: row.role === 'assistant' ? 'assistant' : 'main', matchday: row.matchday ?? null, date: row.date ?? null,
    kickOff: row.kick_off ? String(row.kick_off).slice(0, 5) : null,
    ground: { ground: row.ground ?? '', address: row.ground_address ?? '', url: row.ground_url ?? null },
    home: sideOf(row.home_team_id, row.home_name, row.home_colour, row.home_crest_path),
    away: sideOf(row.away_team_id, row.away_name, row.away_colour, row.away_crest_path),
    homeGoals: played ? row.home_goals : null, awayGoals: played ? row.away_goals : null, played,
    phase: phaseOf(row.phase), status: row.status === 'validated' ? 'validated' : 'pending', maxGuests: row.max_guests ?? 0,
  };
}

/** `league_report` + `league_report_periods` (0048) + `league_report_rules` (0056); missing extras = 2 × 45 fútbol 11. */
export function report(row, periodsRow = null, rulesRow = null) {
  return {
    fixtureId: row.fixture_id, phase: phaseOf(row.phase),
    firstHalfAt: instant(row.first_half_at), halfTimeAt: instant(row.half_time_at), secondHalfAt: instant(row.second_half_at), finalAt: instant(row.final_at),
    status: row.status === 'validated' ? 'validated' : 'pending', refereeName: row.referee_name ?? '', validatedAt: instant(row.validated_at),
    homeGoals: row.home_goals ?? null, awayGoals: row.away_goals ?? null, maxGuests: row.max_guests ?? 0, canEdit: !!row.can_edit,
    period: periodsRow?.period ?? null, periodAt: instant(periodsRow?.period_at), breakAt: instant(periodsRow?.break_at),
    periods: periodsRow ? periodsOf(periodsRow.period_minutes, periodsRow.periods) : { ...DEFAULT_PERIODS },
    gameFormat: ['11', '7', '5'].includes(rulesRow?.game_format) ? rulesRow.game_format : '11',
    timeouts: rulesRow?.timeouts === 'match' ? 'match' : 'half',
  };
}

function ref(player, leaguePlayer, guest, name, number) {
  if (player) return { id: player, kind: 'player', name: name ?? '', number: number ?? null };
  if (leaguePlayer) return { id: leaguePlayer, kind: 'league_player', name: name ?? '', number: number ?? null };
  if (guest) return { id: guest, kind: 'guest', name: name ?? '', number: number ?? null };
  return null;
}

/** `league_report_events_list`; null for a kind this app does not know. */
export function event(row) {
  if (!KINDS.includes(row.kind)) return null;
  return {
    id: row.event_id, side: row.league_team_id, kind: row.kind, minute: row.minute ?? null, added: row.added ?? 0,
    person: ref(row.player_id, row.league_player_id, row.guest_id, row.name, row.shirt_number),
    assist: ref(row.assist_player_id, row.assist_league_player_id, row.assist_guest_id, row.assist_name, row.assist_shirt_number),
    createdAt: instant(row.created_at), author: lineAuthor(row),
  };
}

/** `referee_fixture_roster`. */
export const person = (row) => ({ id: row.person_id, kind: ['player', 'league_player', 'guest'].includes(row.kind) ? row.kind : 'player', side: row.league_team_id, name: row.name ?? '', number: row.shirt_number ?? null });

/** `league_report_mvps`. */
export const mvp = (row) => ({ side: row.league_team_id, kind: row.kind ?? 'player', id: row.person_id ?? null, name: row.name ?? null, number: row.shirt_number ?? null, hidden: !!row.hidden || row.name == null });

/** The RPC parameters of a line (add / update_league_report_event). */
export function eventParams(draft) {
  const id = (p, kind) => (p && p.kind === kind ? p.id : null);
  return {
    p_side: draft.side, p_kind: draft.kind, p_minute: draft.minute, p_added: draft.added ?? 0,
    p_player: id(draft.person, 'player'), p_league_player: id(draft.person, 'league_player'), p_guest: id(draft.person, 'guest'),
    p_assist_player: id(draft.assist, 'player'), p_assist_league_player: id(draft.assist, 'league_player'), p_assist_guest: id(draft.assist, 'guest'),
  };
}

/**
 * Who wrote a line (0069 `author` / `author_name`; 0067 `guest_name` as a fallback): { kind: 'guest' | 'referee' |
 * 'organizer', name } or null when unknown (a deleted account, an older server). RefereeCredits.author on Android.
 */
export function lineAuthor(row) {
  const name = String(row?.author_name ?? '').trim();
  if ((row?.author === 'guest' || row?.author === 'referee') && name) return { kind: row.author, name };
  if (row?.author === 'organizer') return { kind: 'organizer', name: '' };
  const guest = String(row?.guest_name ?? '').trim();
  return !row?.author && guest ? { kind: 'guest', name: guest } : null;
}

/** The part (1…count) a line belongs to by its minute: 20′ of a 2 × 20 is the 1st, 21′ the 2nd; null without minute. */
export function partOf(minute, p = DEFAULT_PERIODS) {
  if (minute == null || !(p?.minutes > 0)) return null;
  return Math.min(Math.max(Math.ceil(minute / p.minutes), 1), Math.max(p.count, 1));
}

const SPACES = /[\s\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+/g;
const sameAuthor = (a, b) => a.kind === b.kind && a.name === b.name;
const authorsKey = (list) => list.map((a) => `${a.kind}:${a.name}`).join('|');

/**
 * Who really refereed the match (Mario, 2026-12-18; RefereeCredits.of on Android): the assigned referee stays, and
 * whoever wrote lines shows too. { assigned: name | '', refereed: [author] («Arbitró: …», one group for the whole
 * match), parts: [{ part, authors }] («1ª parte: …», only when the halves had different referees), now: author | null
 * («Arbitra ahora: …» while the match is on: [me] on the guest's own page, else whoever wrote the line latest in match
 * time) }.
 * Lines without a known author and the organiser's (his corrections) are left out. Nothing beyond «Árbitro: …» when only the assigned referee wrote.
 */
export function refereeCredits(acta, me = null) {
  const r = acta.report;
  const p = r.periods ?? DEFAULT_PERIODS;
  const assigned = String(r.refereeName ?? '').trim();
  // A guest later made the league referee («Añadir a Marcos…») has the assigned referee's name: he is that referee,
  // named once (case and spaces ignored, as link_guest_referee's same-name rule; the same SPACES as Android's). A
  // different guest with exactly the same name cannot be told apart from the names alone.
  const key = (n) => String(n ?? '').replace(SPACES, ' ').trim().toLowerCase();
  const isAssigned = (a) => a.kind === 'referee' && !!assigned && key(a.name) === key(assigned);
  const asAssigned = (a) => (assigned && a.kind === 'guest' && key(a.name) === key(assigned) ? { kind: 'referee', name: assigned } : a);
  // The organiser's lines are corrections, not refereeing (Mario, 2026-12-18): never credited.
  const lines = (acta.events ?? []).filter((e) => e.author && e.author.kind !== 'organizer').map((e) => ({ ...e, author: asAssigned(e.author) }))
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const add = (list, a) => { if (!list.some((x) => sameAuthor(x, a))) list.push(a); };
  const all = [];
  const byPart = new Map();
  for (const e of lines) {
    add(all, e.author);
    const k = partOf(e.minute, p);
    if (k != null) { if (!byPart.has(k)) byPart.set(k, []); add(byPart.get(k), e.author); }
  }
  const live = r.phase === 'first_half' || r.phase === 'half_time' || r.phase === 'second_half';
  const meName = String(me ?? '').trim();
  // «Now» by the match minute (Mario, 2026-12-18): a late correction of an earlier minute does not take it; the same
  // minute: the line written last; lines without a minute only when no line has one.
  const timed = lines.filter((e) => e.minute != null);
  const latest = (timed.length ? timed : lines).reduce((best, e) => (!best || (e.minute ?? 0) > (best.minute ?? 0)
    || ((e.minute ?? 0) === (best.minute ?? 0) && (e.added ?? 0) >= (best.added ?? 0)) ? e : best), null);
  const current = !live ? null : meName ? asAssigned({ kind: 'guest', name: meName }) : latest?.author ?? null;
  const onlyAssigned = all.every(isAssigned);
  const parts = [...byPart.entries()].sort((a, b) => a[0] - b[0]).map(([part, authors]) => ({ part, authors }));
  const split = !onlyAssigned && parts.length > 1 && new Set(parts.map((x) => authorsKey(x.authors))).size > 1;
  const nowAlone = current && all.length === 1 && sameAuthor(all[0], current);
  return {
    assigned,
    refereed: onlyAssigned || split || nowAlone ? [] : all,
    parts: split ? parts : [],
    now: current && !(onlyAssigned && isAssigned(current)) ? current : null,
    quarters: p.count === 4,
  };
}
