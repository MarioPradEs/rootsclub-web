// Join links (docs/decisions.md, «Enlace de la web con el código»): every code the Android app shares comes with
// `<web>?code=ABC-1234`. The page keeps the code across the Google sign-in (sessionStorage), then «Tengo un código»
// looks it up and redeems it with the same RPC as Android. Pure helpers here; the screens are in join-ui.js.
import { normaliseCode } from './code.js';

const KEY = 'roots_join_code';

/**
 * The invite code of `?code=…`, normalised, or null. Supabase's own OAuth return also uses `?code=` (a UUID), which
 * never looks like ABC-1234, so it is left alone for supabase-js.
 */
export function inviteFromSearch(search) {
  const raw = new URLSearchParams(search ?? '').get('code');
  return raw == null ? null : normaliseCode(raw);
}

/** The query string without an invite `code` (other parameters, and an OAuth code, are kept). */
export function withoutInvite(search) {
  const p = new URLSearchParams(search ?? '');
  if (!normaliseCode(p.get('code') ?? '')) return search ?? '';
  p.delete('code');
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** The code waiting for sign-in, in [storage] (sessionStorage in the page: this tab only, survives the redirect). */
export function pendingCode(storage) {
  return {
    save(code) { try { storage?.setItem(KEY, code); } catch { /* private mode */ } },
    load() { try { return normaliseCode(storage?.getItem(KEY) ?? '') ; } catch { return null; } },
    clear() { try { storage?.removeItem(KEY); } catch { /* private mode */ } },
  };
}

export const isAndroidAgent = (ua) => /android/i.test(ua ?? '');

/** The Android app's own link (MainActivity takes every code kind and opens «Tengo un código» with it). */
export const appLink = (code) => `rootsclub://join/${encodeURIComponent(code)}`;

/** Handover statuses that refuse the code (HandoverRules.refusal): pending = null. */
export function handoverRefusal(status) {
  return { used: 'handover_used', expired: 'handover_expired', revoked: 'handover_revoked' }[status] ?? (status === 'pending' ? null : 'handover_revoked');
}

// ---- League team claim (LeagueRules.checkClaim + EmergencyRules.normalise) ----

/** The phone as stored ("+34612345678"), "" when blank, null when not a valid number. */
export function normalisePhone(phone) {
  const raw = String(phone ?? '').replace(/[\s\-.()/ ]/g, '');
  if (raw === '') return '';
  let plus;
  if (raw.startsWith('+')) plus = raw;
  else if (raw.startsWith('00')) plus = `+${raw.slice(2)}`;
  else if (/^[6789][0-9]{8}$/.test(raw)) plus = `+34${raw}`;
  else return null;
  if (!/^\+[1-9][0-9]{6,14}$/.test(plus)) return null;
  if (plus.startsWith('+34') && !/^[6789][0-9]{8}$/.test(plus.slice(3))) return null;
  return plus;
}

/**
 * What is wrong with the claim form, or null: 'contact' (name 2–60 or phone) or 'team' (which team plays it is not
 * answered yet). [choice] is 'new', 'link:<team id>' or null.
 */
export function claimProblem({ contactName, phone, choice }) {
  const name = String(contactName ?? '').trim();
  if (name.length < 2 || name.length > 60) return 'contact';
  if (!normalisePhone(phone)) return 'contact';
  if (choice === 'new') return null;
  return typeof choice === 'string' && choice.startsWith('link:') && choice.length > 5 ? null : 'team';
}

// ---- Which of my teams a league code is for (LeagueRules.claimAsk / likelyTeam) ----

/** What is asked, from how many teams I run: 'none' (created, no question), 'one' (Sí / No) or 'pick'. */
export const claimAsk = (myTeams) => (myTeams <= 0 ? 'none' : myTeams === 1 ? 'one' : 'pick');

/** Words in a team's name that say nothing about which team it is (CD, Club, de...). */
const NAME_NOISE = new Set(['cd', 'cf', 'fc', 'ud', 'sd', 'ad', 'cp', 'ce', 'cde', 'rc', 'club', 'deportivo', 'deportiva', 'sociedad',
  'de', 'del', 'la', 'el', 'los', 'las', 'y']);

const nameWords = (name) => [...new Set(String(name ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter((w) => w && !NAME_NOISE.has(w)))];

const wordsMatch = (a, b) => a === b || (Math.min(a.length, b.length) >= 2 && (a.startsWith(b) || b.startsWith(a)));

/** Two team names look like the same team: every word of the shorter is in the longer («CD Roots» = «Roots», «At. Sur» = «Atlético Sur»). */
export function sameTeamName(a, b) {
  const x = nameWords(a);
  const y = nameWords(b);
  if (!x.length || !y.length) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.every((w) => long.some((v) => wordsMatch(w, v)));
}

/** The id of my team most likely to be [leagueTeamName]: same words, else the only one alike; null when none or several. */
export function likelyTeam(leagueTeamName, mine = []) {
  const key = nameWords(leagueTeamName).sort().join(' ');
  const exact = key ? mine.filter((t) => nameWords(t.name).sort().join(' ') === key) : [];
  if (exact.length === 1) return exact[0].id;
  const alike = mine.filter((t) => sameTeamName(leagueTeamName, t.name));
  return alike.length === 1 ? alike[0].id : null;
}

/**
 * The teams claim_league_team lets me link (is_full_admin, like Android's myAdminTeams): role 'admin', an active
 * membership, and the team not blocked (a 'blocked' freeze of the team or its club; 'read_only' still links).
 * [roles] = member_roles rows, [memberships] = team_members rows, [frozen] = Map team id → freeze mode.
 */
export function linkableTeamIds({ roles = [], memberships = [], frozen = new Map() }) {
  const admin = new Set(roles.filter((r) => r.role === undefined || r.role === 'admin').map((r) => r.team_id));
  return [...new Set(memberships.filter((m) => m.status === 'active' && admin.has(m.team_id) && frozen.get(m.team_id) !== 'blocked').map((m) => m.team_id))];
}

/** The claim form prefilled: my name and, with one of my teams looking like the league team, that team chosen. */
export function openClaim(leagueTeamName, contactName, adminTeams = []) {
  const likely = likelyTeam(leagueTeamName, adminTeams);
  const choice = !adminTeams.length ? 'new' : likely ? `link:${likely}` : null;
  return { contactName: contactName ?? '', phone: '', adminTeams, choice, tried: false };
}

/**
 * Where the person lands after a code is redeemed, and what the web says there:
 * { go: hash, key: i18n key, args: [...] }.
 */
export function outcome(found, result = {}) {
  switch (found.kind) {
    case 'team': return { go: '#/', key: 'web_join_done_team', args: [found.team.name] };
    case 'coach': return { go: result.teamId ? `#/t/${result.teamId}` : '#/', key: 'web_join_done_coach', args: [found.category, found.clubName] };
    case 'club': return { go: '#/', key: 'web_join_done_club', args: [found.name] };
    case 'league_team': return { go: result.teamId ? `#/t/${result.teamId}` : '#/', key: 'web_join_done_league_team', args: [result.teamName ?? found.name, found.leagueName] };
    case 'helper': return { go: '#/', key: 'web_join_done_helper', args: [found.leagueName] };
    case 'referee': return { go: '#/ref', key: 'web_join_done_referee', args: [found.leagueName] };
    case 'handover': return { go: '#/', key: found.role === 'club_president' ? 'web_join_done_president' : 'web_join_done_organiser', args: [found.name] };
    default: return { go: '#/', key: '', args: [] };
  }
}
