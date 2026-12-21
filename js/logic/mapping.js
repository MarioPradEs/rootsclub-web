// PostgREST rows → the plain objects the screens use. Column names follow supabase/migrations/0001_init.sql,
// the same as android/.../data/supabase/Rows.kt and RowMapping.kt.
import { localStamp, timeText } from './time.js';
import { byDateTime } from './replies.js';

export const DEFAULT_COLOUR = '#C62828';
export const DEFAULT_ZONE = 'Europe/Madrid';
const KINDS = ['league_match', 'friendly', 'tournament', 'training'];
const STATUSES = ['scheduled', 'played', 'postponed', 'cancelled'];

export const memberStatus = (code) => (code === 'active' || code === 'pending' ? code : null);

/** The membership that opens: the one picked before (if still there), else the first active one, else a pending one. */
export function pickMembership(rows, preferredTeamId) {
  const known = rows.filter((r) => memberStatus(r.status));
  return known.find((r) => r.team_id === preferredTeamId) ?? known.find((r) => r.status === 'active') ?? known[0] ?? null;
}

export const activeSeason = (rows) => rows.find((s) => s.is_active) ?? null;

/** Initials for a crest-less shield: up to two, skipping the club-type prefix (LeagueTable.crestInitials). */
export function crestInitials(name) {
  return String(name ?? '').trim().replace(/^(CD|UD|AD|Real|Peña|Atlético)\s+/i, '').split(/\s+/).filter(Boolean)
    .slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

export function team(row, seasonName = '') {
  return {
    id: row.id,
    name: row.name ?? '',
    colour: /^#[0-9a-fA-F]{6}$/.test(row.club_colour ?? '') ? row.club_colour : DEFAULT_COLOUR,
    league: row.league ?? '',
    seasonName,
    timezone: row.timezone || DEFAULT_ZONE,
    currency: row.currency || 'EUR',
    reminderWeekday: row.reminder_weekday ?? 1,
    ground: row.ground ?? '',
    groundAddress: row.ground_address ?? '',
    groundUrl: row.ground_url ?? null,
    category: row.category ?? null,
    initials: crestInitials(row.name),
    crestPath: crestPathOf(row.crest_path),
  };
}

/** A stored crest path (`team-media` bucket), null when blank. */
export const crestPathOf = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

export function player(row) {
  return {
    id: row.id,
    name: row.name ?? '',
    displayName: (row.nickname ?? '').trim() || row.name || '',
    shirtNumber: row.shirt_number ?? null,
    line: ['goalkeeper', 'defender', 'midfielder', 'forward'].includes(row.line) ? row.line : null,
    injured: !!row.injured,
    active: row.is_active !== false,
    isCaptain: !!row.is_captain,
    isStaff: !!row.is_staff,
  };
}

/** One day with its rival; null for a kind or date the app does not know. Times stay local to the team. */
export function day(row, rivalsById, zone) {
  if (!KINDS.includes(row.kind) || !/^\d{4}-\d{2}-\d{2}/.test(row.date ?? '')) return null;
  const rival = row.rival_id ? rivalsById.get(row.rival_id) : null;
  return {
    id: row.id,
    teamId: row.team_id,
    seasonId: row.season_id ?? null,
    kind: row.kind,
    date: row.date.slice(0, 10),
    startsAt: timeText(row.starts_at),
    meetAt: timeText(row.meet_at),
    status: STATUSES.includes(row.status) ? row.status : 'scheduled',
    statusReason: row.status_reason ?? '',
    homeAway: row.home_away ?? null,
    rivalName: rival?.name || row.rival_name || '',
    rivalCrestPath: crestPathOf(rival?.crest_path),
    rivalGround: rival ? { ground: rival.ground ?? '', address: rival.ground_address ?? '', url: rival.ground_url ?? null } : null,
    matchday: row.matchday ?? null,
    goalsFor: row.goals_for ?? null,
    goalsAgainst: row.goals_against ?? null,
    place: row.place ?? '',
    placeAddress: row.place_address ?? '',
    placeUrl: row.place_url ?? null,
    kitId: row.kit_id ?? null,
    notes: row.notes ?? '',
    replyBy: localStamp(row.reply_by, zone),
    callupConfirmed: !!row.callup_confirmed,
  };
}

/** Days of [seasonId] (all of them when null), by date and time. */
export function days(rows, rivals, seasonId, zone) {
  const byId = new Map(rivals.map((r) => [r.id, r]));
  return rows.filter((r) => !seasonId || r.season_id === seasonId).map((r) => day(r, byId, zone)).filter(Boolean).sort(byDateTime);
}

// Same pattern as the 0021 CHECK constraints (PlaceRules.MAPS).
const MAPS = /^https:\/\/((www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?\/maps|maps\.google\.[a-z]{2,3}(\.[a-z]{2})?|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.apple\.com)([/?#][^\s]*)?$/;
export const isValidMapsUrl = (url) => typeof url === 'string' && url.length <= 500 && MAPS.test(url);

/** The ground a day plays at before its own override: trainings and home days at the club ground, away at the rival's. */
function defaultWhere(d, t) {
  if (d.kind === 'training' || d.homeAway === 'home') return { ground: t?.ground ?? '', address: t?.groundAddress ?? '', url: t?.groundUrl ?? null };
  if (d.homeAway === 'away' && d.rivalGround) return { ground: d.rivalGround.ground, address: d.rivalGround.address, url: d.rivalGround.url };
  return { ground: '', address: '', url: null };
}

const PLACE_SPACES = /[\s\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+/g;
const placeKey = (s) => (s ?? '').replace(PLACE_SPACES, ' ').trim().toLowerCase();

/**
 * Where a day is played (PlaceRules.resolve): the day's own place wins, except when it only repeats the default
 * ground's name with no address and no link (days imported from Friendly): then the default ground, with its link.
 */
export function where(d, t) {
  const def = defaultWhere(d, t);
  if (!d.place.trim()) return def;
  const onlyName = !(d.placeAddress ?? '').trim() && !(d.placeUrl ?? '').trim();
  if (onlyName && placeKey(def.ground) && placeKey(d.place) === placeKey(def.ground)) return def;
  return { ground: d.place, address: d.placeAddress, url: d.placeUrl };
}

/** What «Cómo llegar» opens (PlaceRules.directionsUrl): the maps link, else a maps search for the address or the name; null = nothing. */
export function mapsUrl(g) {
  const url = (g.url ?? '').trim();
  if (isValidMapsUrl(url)) return url;
  const name = (g.ground ?? '').trim(), address = (g.address ?? '').trim();
  const query = address || name;
  if (!query) return null;
  const full = address && name ? `${name}, ${address}` : query;
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(full);
}

/** day_replies rows of one player → { dayId: reply }. */
export function playerReplies(rows, playerId) {
  const out = {};
  for (const r of rows) if (r.player_id === playerId && ['going', 'late', 'cant_go'].includes(r.reply)) out[r.day_id] = reply(r);
  return out;
}

export const reply = (r) => ({ type: r.reply, arrivalTime: timeText(r.arrival_time), reason: r.reason ?? '', onTime: !!r.on_time });

/** day_replies rows of one day → { playerId: reply }. */
export function dayReplies(rows) {
  const out = {};
  for (const r of rows) if (['going', 'late', 'cant_go'].includes(r.reply)) out[r.player_id] = reply(r);
  return out;
}

/** The standings view of one season in league order: points, goal difference, goals for, name (LeagueTable.rank). */
export function standings(rows, seasonId) {
  return rows.filter((r) => !seasonId || r.season_id === seasonId)
    .map((r) => {
      const gf = r.goals_for ?? 0, ga = r.goals_against ?? 0;
      return { us: r.rival_id == null, name: r.name ?? '', crestPath: crestPathOf(r.crest_path), played: r.played ?? 0, won: r.won ?? 0, drawn: r.drawn ?? 0, lost: r.lost ?? 0, gf, ga, gd: gf - ga, points: (r.won ?? 0) * 3 + (r.drawn ?? 0) };
    })
    .sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf || a.name.localeCompare(b.name, 'es'))
    .map((r, i) => ({ ...r, pos: i + 1 }));
}

/** «Mis números» of one team: league and other matches together, clean sheets from keeper_stats (MyNumbersRules.fromStats). */
export function myTeamNumbers(stats, keepers, playerId, seasonId) {
  const inSeason = (r) => r.player_id === playerId && (!seasonId || r.season_id === seasonId) && (r.scope === 'league' || r.scope === 'other');
  const t = { matches: 0, goals: 0, assists: 0, clean: 0 };
  for (const r of stats.filter(inSeason)) { t.matches += r.called_up ?? 0; t.goals += r.goals ?? 0; t.assists += r.assists ?? 0; }
  for (const r of keepers.filter(inSeason)) t.clean += r.clean_matches ?? 0;
  return t;
}

export const sumNumbers = (list) => list.reduce((s, n) => ({ matches: s.matches + n.matches, goals: s.goals + n.goals, assists: s.assists + n.assists, clean: s.clean + n.clean }),
  { matches: 0, goals: 0, assists: 0, clean: 0 });

const LINES = ['goalkeeper', 'defender', 'midfielder', 'forward', null];

/** Active non-staff players grouped by line, each by shirt number then name. */
export function squadByLine(players) {
  const list = players.filter((p) => p.active && !p.isStaff)
    .sort((a, b) => (a.shirtNumber ?? 999) - (b.shirtNumber ?? 999) || a.displayName.localeCompare(b.displayName, 'es'));
  return LINES.map((line) => ({ line, players: list.filter((p) => p.line === line) })).filter((g) => g.players.length);
}

/** The delete-account answers (AccountDeletionAnswers): 2xx deleted, 409 last admin with the team names, else try the RPC. */
export function deletionAnswer(status, body) {
  if (status >= 200 && status < 300) return { kind: 'deleted' };
  if (status === 409) {
    let teams = '';
    try { teams = JSON.parse(body)?.teams ?? ''; } catch { /* keep empty */ }
    return { kind: 'last_admin', teams: String(teams) };
  }
  return { kind: 'try_rpc' };
}

/** delete_my_account() refused: 'last_admin: <teams>' names the teams; anything else = failed. */
export function deletionRefusal(message) {
  const m = /last_admin: ?([^\n]*)/.exec(String(message ?? ''));
  return m ? { kind: 'last_admin', teams: m[1].trim() } : { kind: 'failed' };
}
