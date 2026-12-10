// «Tarjetas y sanciones» (0059) on the web: read only. The rule itself (what a red or 3 yellows cost, what is served)
// lives in SQL and Kotlin's CardSanctions; here only the RPC rows are mapped and labelled. Pure: no DOM, no i18n.

export const DEFAULT_RULES = Object.freeze({ yellowLimit: 3, redMatches: 1, doubleYellowMatches: 1 });
export const REASONS = ['red', 'double_yellow', 'yellows', 'manual'];
export const REASON_KEYS = { red: 'cards_reason_red', double_yellow: 'cards_reason_double_yellow', yellows: 'cards_reason_yellows', manual: 'cards_reason_manual' };

const int = (v, d = 0) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.trunc(Number(v)) : d);
const day = (v) => (v ? String(v).slice(0, 10) : null);
const match = (id, date, matchday, rival) => (id ? { id, date: day(date), matchday: matchday ?? null, rival: rival ?? '' } : null);

/** Matches still to serve: max(matches - served, 0). */
export const pending = (s) => Math.max(int(s?.matches) - int(s?.served), 0);

/** One `card_sanctions` row; an unknown reason (a newer server) gives null. */
export function sanction(r) {
  if (!REASONS.includes(r?.reason)) return null;
  const s = {
    key: r.sanction_key, reason: r.reason, leagueTeamId: r.league_team_id ?? null, teamId: r.team_id ?? null, teamName: r.team_name ?? '',
    playerId: r.player_id ?? null, leaguePlayerId: r.league_player_id ?? null, playerName: r.player_name ?? null, shirtNumber: r.shirt_number ?? null,
    origin: match(r.origin_id, r.origin_date, r.origin_matchday, r.origin_rival), originDate: day(r.origin_date),
    ruleMatches: int(r.rule_matches, 1), matches: int(r.matches, 1), note: (r.note ?? '').trim(), manual: !!r.manual,
    served: int(r.served), servedIds: r.served_ids ?? [],
    next: match(r.next_id, r.next_date, r.next_matchday, r.next_rival),
  };
  return { ...s, pending: pending(s) };
}

/** One `card_players` row. */
export const player = (r) => ({
  leagueTeamId: r.league_team_id ?? null, teamId: r.team_id ?? null, teamName: r.team_name ?? '',
  playerId: r.player_id ?? null, leaguePlayerId: r.league_player_id ?? null, playerName: r.player_name ?? null, shirtNumber: r.shirt_number ?? null,
  yellows: int(r.yellows), reds: int(r.reds), accumulated: int(r.accumulated), yellowLimit: int(r.yellow_limit, DEFAULT_RULES.yellowLimit), pending: int(r.pending),
});

/** `card_rules_for` (one row, or none on an older project): the defaults when missing. */
export function rules(rows) {
  const r = Array.isArray(rows) ? rows[0] : rows;
  if (!r) return { ...DEFAULT_RULES };
  return { yellowLimit: int(r.yellow_limit, 3), redMatches: int(r.red_matches, 1), doubleYellowMatches: int(r.double_yellow_matches, 1) };
}

/** The whole page's data from the three reads (missing ones = empty). Sanctions keep the server's order. */
export const board = (scope, ruleRows, playerRows, sanctionRows) => ({
  scope, rules: rules(ruleRows), players: (playerRows ?? []).map(player), sanctions: (sanctionRows ?? []).map(sanction).filter(Boolean),
});
export const EMPTY_BOARD = (scope) => board(scope, [], [], []);

/**
 * The team's own players named as the rest of the app does (displayName: nickname, else name; owner review
 * 2026-12-10). [players] are the team's records; other rows keep the server's name and a hidden name stays hidden.
 */
export function withNames(b, players) {
  const names = new Map((players ?? []).map((p) => [p.id, p.displayName]));
  if (!names.size) return b;
  const rename = (x) => (x.playerName && x.playerId && names.get(x.playerId) ? { ...x, playerName: names.get(x.playerId) } : x);
  return { ...b, players: b.players.map(rename), sanctions: b.sanctions.map(rename) };
}

/**
 * Which scope a team's «Tarjetas» reads: its shared league when `my_leagues` lists one for it (a team row: not managed
 * by me, this team, with its league team; first by name, the latest season first), else the team's own league days.
 */
export function cardScope(myLeagues, teamId, seasonId = null) {
  const linked = (myLeagues ?? []).filter((r) => !r.manages && r.team_id === teamId && r.league_team_id)
    .sort((a, b) => (a.name ?? '').toLowerCase().localeCompare((b.name ?? '').toLowerCase()) || String(b.season ?? '').localeCompare(String(a.season ?? '')));
  return linked.length
    ? { kind: 'league', leagueId: linked[0].league_id, leagueTeamId: linked[0].league_team_id, name: linked[0].name ?? '' }
    : { kind: 'team', teamId, seasonId: seasonId ?? null };
}

/** The RPC parameters of a scope (card_sanctions / card_players; card_rules_for takes no season). */
export function scopeParams(scope, withSeason = true) {
  const p = scope.kind === 'league' ? { p_league: scope.leagueId, p_team: null } : { p_league: null, p_team: scope.teamId };
  if (withSeason) p.p_season = scope.kind === 'team' ? scope.seasonId ?? null : null;
  return p;
}

/** «Sancionados»: the sanctions with matches left, in the server's order. */
export const sanctioned = (list) => list.filter((s) => s.pending > 0);

/** The name, or null when the server hides it (the screen then shows «#n»). */
export const shownName = (x) => (x?.playerName ? x.playerName : null);
/** What goes after «#» for a hidden player: his shirt number, or «?». */
export const hiddenNumber = (x) => (x?.shirtNumber != null ? String(x.shirtNumber) : '?');

/** «Roja» / «Doble amarilla» / «3 amarillas» / «Sanción de la directiva» as { key, args }. */
export function reasonLabel(s, rule = DEFAULT_RULES) {
  return { key: REASON_KEYS[s.reason], args: s.reason === 'yellows' ? [rule.yellowLimit] : [] };
}

/** «J9 vs Rival», or «<date> vs Rival» without a matchday ([date] stays raw: the screen formats it); null without a match. */
export function matchLabel(m) {
  if (!m) return null;
  const rival = m.rival || '—';
  return m.matchday != null ? { key: 'cards_match', args: [m.matchday, rival] } : { key: 'cards_match_no_matchday', args: [m.date, rival], date: true };
}

/** «Cambiada por la directiva (la regla decía 1 partido)»: a computed sanction whose matches are not the rule's. */
export const changed = (s) => !s.manual && s.matches !== s.ruleMatches;

/** My row of the ranking (by my player id in this team); null when I have no cards. */
export const mine = (players, playerId) => (playerId ? players.find((p) => p.playerId === playerId) ?? null : null);

/** «Mis números»: { accumulated, limit, pending } of my player, or null when there is nothing to say. */
export function myStatus(b, playerId) {
  const me = mine(b?.players ?? [], playerId);
  const left = (b?.sanctions ?? []).filter((s) => s.playerId && s.playerId === playerId).reduce((n, s) => n + s.pending, 0);
  const pend = Math.max(me?.pending ?? 0, left);
  if (!me && !pend) return null;
  return { accumulated: me?.accumulated ?? 0, limit: me?.yellowLimit ?? b?.rules?.yellowLimit ?? DEFAULT_RULES.yellowLimit, pending: pend };
}

/** One `fixture_sanctioned` row; an unknown reason gives null. */
export const fixtureSanction = (r) => (REASONS.includes(r?.reason)
  ? { playerId: r.player_id ?? null, leaguePlayerId: r.league_player_id ?? null, leagueTeamId: r.league_team_id ?? null, reason: r.reason, matchesLeft: int(r.matches_left) }
  : null);

/** The referee acta's flags: roster key («player:<id>» / «league_player:<id>», as referee-ui's rosterKey) → the sanction. */
export function sanctionedKeys(list) {
  const out = new Map();
  for (const s of list ?? []) {
    if (s?.playerId) out.set(`player:${s.playerId}`, s);
    if (s?.leaguePlayerId) out.set(`league_player:${s.leaguePlayerId}`, s);
  }
  return out;
}
