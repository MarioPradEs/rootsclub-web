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

/** What is wrong with the claim form, or null: 'contact' (name 2–60 or phone) or 'name' (new team 2–60). */
export function claimProblem({ contactName, phone, choice, linkTeamId, newTeamName }) {
  const name = String(contactName ?? '').trim();
  if (name.length < 2 || name.length > 60) return 'contact';
  if (!normalisePhone(phone)) return 'contact';
  if (choice === 'link') return linkTeamId ? null : 'team';
  const team = String(newTeamName ?? '').trim();
  if (team && (team.length < 2 || team.length > 60)) return 'name';
  return null;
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
    case 'league_team': return { go: result.teamId ? `#/t/${result.teamId}` : '#/', key: 'web_join_done_league_team', args: [found.leagueName] };
    case 'helper': return { go: '#/', key: 'web_join_done_helper', args: [found.leagueName] };
    case 'referee': return { go: '#/ref', key: 'web_join_done_referee', args: [found.leagueName] };
    case 'handover': return { go: '#/', key: found.role === 'club_president' ? 'web_join_done_president' : 'web_join_done_organiser', args: [found.name] };
    default: return { go: '#/', key: '', args: [] };
  }
}
