// The public league / tournament page (`?liga=<CODE>`): no account, read only, opened from WhatsApp by families and
// fans. One RPC, `public_league(p_code)` (anon key, no session), returns null or the whole competition as jsonb.
// Everything from the server is untrusted: mapped here to plain values (colours and links checked), drawn with esc().
// Pure helpers only (no DOM); the screen is js/public-league-ui.js.

/** The link's code as the server reads it: letters and digits, upper-cased, 4–16 long; null when not a code. */
export function normaliseLiga(raw) {
  const code = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{4,16}$/.test(code) ? code : null;
}

/** `?liga=…`: undefined when the parameter is absent (normal app), null when present but not a code, else the code. */
export function ligaFromSearch(search) {
  const p = new URLSearchParams(search ?? '');
  if (!p.has('liga')) return undefined;
  return normaliseLiga(p.get('liga'));
}

const HEX = /^#[0-9a-f]{6}$/i;
/** A colour safe to put in a style attribute: `#RRGGBB` only, else [fallback]. */
export const safeColour = (c, fallback = null) => (typeof c === 'string' && HEX.test(c.trim()) ? c.trim().toUpperCase() : fallback);

/** A link the page may open: https:// only (and a sane length), else null. */
export function safeUrl(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (s.length > 500 || !/^https:\/\/[^\s"'<>]+$/i.test(s)) return null;
  try { return new URL(s).protocol === 'https:' ? s : null; } catch { return null; }
}

const list = (x) => (Array.isArray(x) ? x : []);
const str = (x) => (x == null ? '' : String(x).trim());
const int = (x) => { const n = Number(x); return x == null || x === '' || !Number.isFinite(n) ? null : Math.trunc(n); };
const id = (x) => (x == null || x === '' ? null : String(x));
const KINDS = ['league', 'groups', 'knockout'];
const ROUND_LABELS = ['final', 'third_place', 'semifinal', 'quarterfinal', 'round_of_16', 'round_of_32', 'round_of_64'];

function live(l) {
  if (!l || typeof l !== 'object') return null;
  const status = l.status === 'break' ? 'break' : 'playing';
  return {
    status, period: int(l.period), startedAt: str(l.started_at) || null,
    home: int(l.home) ?? 0, away: int(l.away) ?? 0,
    // Optional (not in the contract): the period length and how many there are, for a «45+2» clock.
    minutes: int(l.period_minutes ?? l.minutes), periods: int(l.periods),
  };
}

function fixture(f) {
  return {
    id: id(f.id), phaseId: id(f.phase_id), groupId: id(f.group_id),
    round: int(f.round), leg: int(f.leg), matchday: int(f.matchday),
    roundLabel: ROUND_LABELS.includes(f.round_label) ? f.round_label : null,
    date: /^\d{4}-\d{2}-\d{2}$/.test(str(f.date)) ? str(f.date) : null,
    kickOff: str(f.kick_off) || null,
    ground: str(f.ground), groundAddress: str(f.ground_address), groundUrl: safeUrl(f.ground_url),
    home: id(f.home), away: id(f.away),
    homeGoals: int(f.home_goals), awayGoals: int(f.away_goals),
    penHome: int(f.pen_home), penAway: int(f.pen_away),
    live: live(f.live),
  };
}

/** The RPC's jsonb as the screen reads it; null = unknown or disabled link. Missing keys are empty, extra keys ignored. */
export function publicLeague(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const lg = j.league && typeof j.league === 'object' ? j.league : {};
  const teams = list(j.teams).filter((t) => t && t.id != null).map((t) => ({
    id: String(t.id), name: str(t.name), colour: safeColour(t.colour), colour2: safeColour(t.colour2),
  }));
  const phases = list(j.phases).filter((p) => p && p.id != null).map((p) => ({
    id: String(p.id), name: str(p.name), kind: KINDS.includes(p.kind) ? p.kind : 'league', ordinal: int(p.ordinal) ?? 0,
    groups: list(p.groups).filter((g) => g && g.id != null).map((g) => ({ id: String(g.id), name: str(g.name), ordinal: int(g.ordinal) ?? 0 }))
      .sort((a, b) => a.ordinal - b.ordinal),
  })).sort((a, b) => a.ordinal - b.ordinal);
  const who = (r) => ({ team: id(r.team), name: str(r.name) || null, shirt: int(r.shirt) });
  return {
    league: {
      name: str(lg.name), season: str(lg.season), colour: safeColour(lg.colour),
      gameFormat: str(lg.game_format) || null, format: str(lg.format) || null, timezone: str(lg.timezone) || null,
    },
    teams, phases,
    fixtures: list(j.fixtures).filter((f) => f && f.id != null).map(fixture),
    standings: list(j.standings).filter((s) => s && s.team != null).map((s) => ({
      phaseId: id(s.phase_id), groupId: id(s.group_id), place: int(s.place), team: String(s.team),
      played: int(s.played) ?? 0, won: int(s.won) ?? 0, drawn: int(s.drawn) ?? 0, lost: int(s.lost) ?? 0,
      gf: int(s.gf) ?? 0, ga: int(s.ga) ?? 0, gd: int(s.gd) ?? ((int(s.gf) ?? 0) - (int(s.ga) ?? 0)), pts: int(s.pts) ?? 0,
    })),
    scorers: list(j.scorers).filter(Boolean).map((s) => ({ ...who(s), goals: int(s.goals) ?? 0, assists: int(s.assists) ?? 0 })),
    sanctions: list(j.sanctions).filter(Boolean).map((s) => ({ ...who(s), reason: str(s.reason), remaining: int(s.remaining) })),
    updatedAt: str(j.updated_at) || null,
  };
}

// ---------- Teams ----------

/** Team lookup by id; an unknown id gives a neutral team (the page never breaks on a missing row). */
export function teamIndex(teams) {
  const byId = new Map(list(teams).map((t) => [t.id, t]));
  return (teamId) => byId.get(teamId) ?? { id: teamId, name: '—', colour: null, colour2: null };
}

// ---------- Matches ----------

/** Live first, then the rest to play by date (no date last), then the played ones newest first. */
export function partition(fixtures) {
  const all = list(fixtures);
  const isLive = (f) => f.live != null;
  const played = (f) => !isLive(f) && f.homeGoals != null && f.awayGoals != null;
  const key = (f) => `${f.date ?? '9999-99-99'}T${f.kickOff ?? '99:99'}`;
  return {
    live: all.filter(isLive).sort((a, b) => key(a).localeCompare(key(b))),
    upcoming: all.filter((f) => !isLive(f) && !played(f)).sort((a, b) => key(a).localeCompare(key(b)) || (a.matchday ?? 0) - (b.matchday ?? 0)),
    // Newest day first; within a day in kick-off order (Grupo A's 10:00 before Grupo B's 11:30).
    played: all.filter(played).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || (b.matchday ?? 0) - (a.matchday ?? 0)
      || (a.kickOff ?? '').localeCompare(b.kickOff ?? '')),
  };
}

const ROUND_BY_DISTANCE = ['final', 'semifinal', 'quarterfinal', 'round_of_16', 'round_of_32', 'round_of_64'];

/**
 * A knockout round's name key: the fixture's own `round_label` when the server sends one, else by its distance to
 * the phase's last round (last = final, one before = semifinal…). Null when the round is unknown.
 */
export function roundLabelOf(f, fixtures) {
  if (f.roundLabel) return f.roundLabel;
  if (f.round == null) return null;
  const rounds = list(fixtures).filter((x) => x.phaseId === f.phaseId && x.round != null).map((x) => x.round);
  const last = Math.max(...rounds, f.round);
  return ROUND_BY_DISTANCE[last - f.round] ?? null;
}

/**
 * The heading a fixture is listed under: { key, phase, kind, round, label, matchday } — a knockout round
 * («Semifinales»), else the jornada (matchday, or the round of a league / group phase); [phase] only when the
 * competition has several phases. Same stage = same key.
 */
export function stageOf(f, data) {
  const phases = list(data?.phases);
  const phase = phases.find((p) => p.id === f.phaseId) ?? null;
  const kind = phase?.kind ?? 'league';
  const phaseName = phases.length > 1 ? phase?.name || null : null;
  if (kind === 'knockout') {
    const label = roundLabelOf(f, data?.fixtures);
    // The third-place match has its own heading (when the server names it), next to the final of the same round.
    return { key: `${f.phaseId}:r${f.round ?? '-'}${label === 'third_place' ? ':3' : ''}`, phase: phaseName, kind, label, round: f.round, matchday: null };
  }
  const n = f.matchday ?? f.round;
  return { key: `${f.phaseId}:j${n ?? '-'}`, phase: phaseName, kind, label: null, round: null, matchday: n };
}

/** Consecutive runs of the same stage (the list is already in date order): [{ stage, fixtures }]. */
export function groupByStage(fixtures, data) {
  const out = [];
  const index = new Map();
  for (const f of list(fixtures)) {
    const stage = stageOf(f, data);
    let g = index.get(stage.key);
    if (!g) { g = { stage, fixtures: [] }; index.set(stage.key, g); out.push(g); }
    g.fixtures.push(f);
  }
  return out;
}

/** «(4-3 pen.)» material: the shoot-out when both sides have one, else null. */
export const penalties = (f) => (f.penHome != null && f.penAway != null ? { home: f.penHome, away: f.penAway } : null);

/** Ida / vuelta, only for a two-legged tie (a leg 2 exists in the same phase and round). */
export function legOf(f, fixtures) {
  if (f.leg == null) return null;
  const twoLegs = list(fixtures).some((x) => x.phaseId === f.phaseId && x.round === f.round && x.leg === 2);
  return twoLegs ? f.leg : null;
}

/** The winner's side of a played knockout tie by goals, then penalties; null when level or not played. */
export function winnerSide(f) {
  if (f.homeGoals == null || f.awayGoals == null) return null;
  if (f.homeGoals !== f.awayGoals) return f.homeGoals > f.awayGoals ? 'home' : 'away';
  const p = penalties(f);
  if (p && p.home !== p.away) return p.home > p.away ? 'home' : 'away';
  return null;
}

// ---------- Dates ----------

const pad = (n) => String(n).padStart(2, '0');
const locale = (lang) => (lang === 'en' ? 'en-GB' : 'es-ES');
const cap = (s) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);
const clean = (s) => String(s ?? '').replace(/\./g, '').replace(/,/g, '');

/** 'YYYY-MM-DD' of [instant] in [timeZone] (the viewer's own by default). */
export function dateIn(instant, timeZone) {
  const opts = { year: 'numeric', month: '2-digit', day: '2-digit' };
  if (timeZone) opts.timeZone = timeZone;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', opts).formatToParts(instant).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Minutes [timeZone] is ahead of UTC at [instant]. */
function offsetMinutes(instant, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, p.hour === '24' ? 0 : +p.hour, +p.minute);
  return Math.round((asUtc - Math.floor(instant.getTime() / 60000) * 60000) / 60000);
}

/** The instant of a wall-clock date + time in [timeZone]; null when unreadable or the zone is unknown. */
export function wallToInstant(date, time, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  const tm = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
  if (!m || !tm) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +tm[1], +tm[2]);
  try {
    let at = guess - offsetMinutes(new Date(guess), timeZone) * 60000;
    at = guess - offsetMinutes(new Date(at), timeZone) * 60000; // the offset on the day itself (DST)
    return new Date(at);
  } catch { return null; }
}

/**
 * When a match is played, for the viewer: { date: 'YYYY-MM-DD', time: 'HH:MM' | null }. The league's date and
 * kick-off are wall-clock times of the league; with the league's time zone (optional) they are moved to the
 * viewer's zone, else shown as they are. A kick-off that is a full timestamp is read in the viewer's zone.
 */
export function kickOffFor(f, { leagueZone = null, viewerZone } = {}) {
  const ko = f.kickOff ?? '';
  if (/^\d{4}-\d{2}-\d{2}T/.test(ko)) {
    const d = new Date(ko);
    if (!Number.isNaN(d.getTime())) return { date: dateIn(d, viewerZone), time: timeIn(d, viewerZone) };
  }
  if (!f.date) return null;
  const hm = /^(\d{1,2}):(\d{2})/.exec(ko);
  if (!hm) return { date: f.date, time: null };
  if (leagueZone) {
    const at = wallToInstant(f.date, ko, leagueZone);
    if (at) return { date: dateIn(at, viewerZone), time: timeIn(at, viewerZone) };
  }
  return { date: f.date, time: `${pad(+hm[1])}:${hm[2]}` };
}

function timeIn(instant, timeZone) {
  const opts = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  if (timeZone) opts.timeZone = timeZone;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', opts).formatToParts(instant).map((x) => [x.type, x.value]));
  return `${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}

/** «Sáb 20 dic» / «Sat 20 Dec» of a 'YYYY-MM-DD'. */
export function dayName(date, lang) {
  const [y, m, d] = date.split('-').map(Number);
  const p = Object.fromEntries(new Intl.DateTimeFormat(locale(lang), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
    .formatToParts(new Date(Date.UTC(y, m - 1, d))).map((x) => [x.type, x.value]));
  return `${cap(clean(p.weekday))} ${p.day} ${clean(p.month)}`;
}

/**
 * The «when» line of a match: { rel: 'today' | 'tomorrow' | null, day: 'Sáb 20 dic', time: '11:00' | null };
 * null when the date is still to be fixed. [today] = 'YYYY-MM-DD' in the viewer's zone.
 */
export function whenOf(f, { lang, today, leagueZone = null, viewerZone } = {}) {
  const k = kickOffFor(f, { leagueZone, viewerZone });
  if (!k) return null;
  const rel = k.date === today ? 'today' : k.date === addDay(today) ? 'tomorrow' : null;
  return { rel, day: dayName(k.date, lang), time: k.time, date: k.date };
}

function addDay(date) {
  if (!date) return null;
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + 1));
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
}

// ---------- Live ----------

export const MAX_LIVE_MINUTE = 150;

/**
 * The live line: { state: 'break' | 'playing', period, minute, added } — [minute] counted from the period's
 * `started_at` (the first minute is 1′); with the period length (optional `minutes`) it runs on from the period's
 * start («45+2»). No `started_at` (or unreadable) = no minute: the page just says «En juego».
 */
export function liveClock(l, now) {
  if (!l) return null;
  if (l.status === 'break') return { state: 'break', period: l.period, minute: null, added: 0 };
  const start = l.startedAt ? new Date(l.startedAt).getTime() : NaN;
  if (Number.isNaN(start)) return { state: 'playing', period: l.period, minute: null, added: 0 };
  const inPeriod = Math.max(0, Math.floor((now - start) / 60000)) + 1;
  if (l.minutes && l.minutes > 0 && l.period) {
    const base = (l.period - 1) * l.minutes;
    if (inPeriod > l.minutes) return { state: 'playing', period: l.period, minute: base + l.minutes, added: Math.min(inPeriod - l.minutes, 30) };
    return { state: 'playing', period: l.period, minute: base + inPeriod, added: 0 };
  }
  return { state: 'playing', period: l.period, minute: Math.min(inPeriod, MAX_LIVE_MINUTE), added: 0 };
}

/** «23′» / «45+2′». */
export const minuteText = (c) => (c?.minute == null ? '' : c.added > 0 ? `${c.minute}+${c.added}′` : `${c.minute}′`);

/** The period's name key and argument: halves (1ª / 2ª parte), quarters with 4 periods, else «Parte n». */
export function periodLabel(l) {
  const n = l?.period;
  if (n == null || n < 1) return null;
  if (l.periods === 4) return { key: 'pl_quarter', args: [n] };
  if (n === 1) return { key: 'live_phase_first_half', args: [] };
  if (n === 2) return { key: 'live_phase_second_half', args: [] };
  return { key: 'pl_period_n', args: [n] };
}

// ---------- Refresh ----------

export const LIVE_REFRESH_MS = 30_000;
export const IDLE_REFRESH_MS = 5 * 60_000;
/** Every 30 s while any match is live (as Friendly's live view), else every 5 min. */
export const refreshDelay = (data) => (list(data?.fixtures).some((f) => f.live) ? LIVE_REFRESH_MS : IDLE_REFRESH_MS);

// ---------- Tables ----------

/** Below this width GF / GC are dropped so the table fits a phone without scrolling. */
export const NARROW_TABLE = 400;
const COLUMNS = ['played', 'won', 'drawn', 'lost', 'gf', 'ga', 'gd', 'pts'];
/** The number columns of a standings table for a viewport [width] (after Pos and Equipo). */
export const tableColumns = (width) => (width < NARROW_TABLE ? COLUMNS.filter((c) => c !== 'gf' && c !== 'ga') : [...COLUMNS]);

/**
 * The standings as tables: one per phase and group, in the phases' and groups' order, rows by place.
 * [{ phase, group, title: { phase, group }, rows }]; phases without rows are left out.
 */
export function tables(data) {
  const rows = list(data?.standings);
  const phases = list(data?.phases);
  const out = [];
  const byPlace = (a, b) => (a.place ?? 999) - (b.place ?? 999) || b.pts - a.pts || b.gd - a.gd;
  const several = phases.filter((p) => rows.some((r) => r.phaseId === p.id)).length > 1;
  for (const p of phases) {
    const mine = rows.filter((r) => r.phaseId === p.id);
    if (!mine.length) continue;
    const groups = p.groups.length ? p.groups : [{ id: null, name: '' }];
    for (const g of groups) {
      const gr = mine.filter((r) => (g.id == null ? true : r.groupId === g.id)).sort(byPlace);
      if (gr.length) out.push({ phaseId: p.id, groupId: g.id, title: { phase: several ? p.name : null, group: g.name || null }, rows: gr });
    }
    const loose = p.groups.length ? mine.filter((r) => !p.groups.some((g) => g.id === r.groupId)).sort(byPlace) : [];
    if (loose.length) out.push({ phaseId: p.id, groupId: null, title: { phase: several ? p.name : null, group: null }, rows: loose });
  }
  // Rows of no known phase (a league without phases): one table.
  const orphan = rows.filter((r) => !phases.some((p) => p.id === r.phaseId)).sort(byPlace);
  if (orphan.length) out.push({ phaseId: null, groupId: null, title: { phase: null, group: null }, rows: orphan });
  return out;
}

// ---------- Scorers and sanctions ----------

/** Goals first, then assists, then name; the rank is shared by equal goals and assists («1, 2, 2, 4»). */
export function rankScorers(scorers) {
  const sorted = list(scorers).filter((s) => s.goals > 0 || s.assists > 0)
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists || (a.name ?? '~').localeCompare(b.name ?? '~') || (a.shirt ?? 999) - (b.shirt ?? 999));
  return sorted.map((s, i) => {
    const first = sorted.findIndex((x) => x.goals === s.goals && x.assists === s.assists);
    return { ...s, rank: (first < 0 ? i : first) + 1 };
  });
}

/** A person's label: the (abbreviated) name, else «#<dorsal>», else null (the screen shows «—»). */
export const personLabel = (p) => p?.name || (p?.shirt != null ? `#${p.shirt}` : null);

/** Sanctions with matches left, most first. */
export const pendingSanctions = (sanctions) => list(sanctions).filter((s) => s.remaining == null || s.remaining > 0)
  .sort((a, b) => (b.remaining ?? 0) - (a.remaining ?? 0) || (personLabel(a) ?? '').localeCompare(personLabel(b) ?? ''));

/** The tabs to show: «Sancionados» only when there is something to show. */
export const tabsFor = (data) => ['matches', 'table', 'scorers', ...(pendingSanctions(data?.sanctions).length ? ['sanctions'] : [])];

/** Text colour on top of [hex]: dark ink on light colours (a yellow league), white otherwise. */
export function onColour(hex) {
  const c = safeColour(hex);
  if (!c) return '#FFFFFF';
  const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(c.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111317' : '#FFFFFF';
}
