// Team management on the web (batch A: Miembros, Plantilla, Invitar), ported from Android:
// PermissionRules / MemberRules (domain/logic/PermissionRules.kt, AdminRules.kt), PlayerRules, RowMapping.members and
// JoinLink. The database enforces every rule (RLS, approve_member, regenerate_invite_code, has_perm of 0013); these only
// decide what the web shows, as Android's screens do. Pure: no DOM, no backend.
import { PERMS } from './perms.js';

/** Permission codes in Android's order (Permission.entries); one list, in logic/perms.js. */
export { PERMS };

// ---- Roles and permissions (0013) ----

/** Role order on screen: admin first, player last (MemberRules.ROLE_ORDER). */
export const ROLES = ['admin', 'co_admin', 'directiva', 'coach', 'treasurer', 'live', 'player'];

const MONEY = ['fines_view', 'fines_manage', 'fines_collect', 'money_view', 'money_manage'];

/** What a role gives (PermissionRules.preset). */
export function preset(role) {
  switch (role) {
    case 'admin': case 'co_admin': return [...PERMS];
    case 'directiva': return PERMS.filter((p) => p !== 'access' && p !== 'coach_zone' && !MONEY.includes(p));
    case 'coach': return ['calendar', 'callups', 'match_sheet', 'live', 'coach_zone'];
    case 'treasurer': return [...MONEY];
    case 'live': return ['live'];
    default: return [];
  }
}

/** `has_role('admin')`: main admin or co-admin. */
export const isAdmin = (roles) => roles.includes('admin') || roles.includes('co_admin');
/** `is_full_admin()`: the main admin only. */
export const isFullAdmin = (roles) => roles.includes('admin');

/** Known roles in screen order (unknown codes from a newer database are skipped). */
export const sortRoles = (roles) => ROLES.filter((r) => roles.includes(r));

/** `member_permissions` rows of one person → { perm: granted } (unknown perms skipped). */
export function overridesOf(rows) {
  const out = {};
  for (const r of rows ?? []) if (PERMS.includes(r.perm)) out[r.perm] = r.granted === true;
  return out;
}

/**
 * What a member holds (PermissionRules.effective): admins everything, else presets with the overrides on top. Used for
 * the other members' rows and by the demo's my_permissions; MY permissions come from the server (logic/perms.js).
 */
export function effective(roles, overrides = {}) {
  if (isAdmin(roles)) return new Set(PERMS);
  const given = new Set(roles.flatMap(preset));
  return new Set(PERMS.filter((p) => (p in overrides ? overrides[p] : given.has(p))));
}

/** Who sees each part of «Gestión» (Android: MemberRules.canManage, ManageRules.canEditPlayers, the invite button). */
export const canManageMembers = (perms) => perms.has('access');
export const canEditPlayers = (perms) => perms.has('squad');
/** The invite code: Plantilla's «+ Invitar» ('squad') and the members' admins ('access'). */
export const canInvite = (perms) => perms.has('squad') || perms.has('access');
/** regenerate_invite_code: 'access' (TeamSettingsRules.canRegenerateCode). */
export const canRegenerateCode = (perms) => perms.has('access');

// ---- Members (RowMapping.members + MemberRules) ----

const collator = new Intl.Collator('es', { sensitivity: 'base' });
/** Same name ignoring case and accents (Collator PRIMARY). */
export const sameName = (a, b) => collator.compare(String(a ?? '').trim(), String(b ?? '').trim()) === 0;

const STATUSES = ['active', 'pending'];

/**
 * team_members + member_roles + profiles + member_permissions + member_join_details → members, pending first (their
 * order kept), then the active ones by name. Each: { id (team_members.id), userId, name, status, roles, playerId,
 * isMe, overrides, perms, join: { name, shirtNumber } | null }.
 */
export function members({ rows = [], roles = [], profiles = [], perms = [], joins = [], me = null }) {
  const names = new Map(profiles.map((p) => [p.id, p.display_name ?? '']));
  const joinBy = new Map(joins.map((j) => [j.user_id, j]));
  const out = [];
  for (const m of rows) {
    if (!STATUSES.includes(m.status)) continue;
    const active = m.status === 'active';
    const myRoles = active ? sortRoles(roles.filter((r) => r.user_id === m.user_id).map((r) => r.role)) : [];
    const overrides = overridesOf(perms.filter((p) => p.user_id === m.user_id));
    const j = joinBy.get(m.user_id);
    out.push({
      id: m.id, userId: m.user_id, name: names.get(m.user_id) ?? '', status: m.status, roles: myRoles, playerId: m.player_id ?? null,
      isMe: m.user_id === me, overrides, perms: active ? effective(myRoles, overrides) : new Set(), createdAt: m.created_at ?? null,
      join: j ? { name: String(j.display_name ?? '').trim(), shirtNumber: j.shirt_number ?? null } : null,
    });
  }
  return sortMembers(out);
}

/** Pending requests first (oldest first), then the active members by name (MemberRules.sorted). */
export function sortMembers(list) {
  const pending = list.filter((m) => m.status === 'pending').sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
  const active = list.filter((m) => m.status === 'active').sort((a, b) => collator.compare(a.name, b.name));
  return [...pending, ...active];
}

/** The name on screen: profile, else the name they asked with, else their player, else null («Nombre aún no visible»). */
export function memberName(m, player = null) {
  return m.name?.trim() || m.join?.name || player?.fullName || null;
}

export const initials = (name) => String(name ?? '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

/**
 * Whoever holds [myRoles] / [myPerms] may open and change [m] (MemberRules.canEditMember): the main admin anyone;
 * 'access' anyone but an admin or co-admin, and never themselves.
 */
export function canEditMember(myRoles, myPerms, m) {
  return isFullAdmin(myRoles) || (myPerms.has('access') && !isAdmin(m.roles) && !m.isMe);
}

/** `keep_one_admin`: with [userId] given [newRoles] (null = removed), the team still has an active main admin. */
export function keepsAnAdmin(list, userId, newRoles) {
  return list.filter((m) => m.status === 'active').some((m) => (m.userId === userId ? newRoles ?? [] : m.roles).includes('admin'));
}

/**
 * First reason removing [userId] is refused, null when allowed (MemberRules.checkAuthority + checkRemove and
 * SupabaseAdmin.removeMember): 'not_allowed' (no 'access', myself, an admin unless I am the main admin), 'unknown',
 * 'last_admin'.
 */
export function checkRemove(myRoles, myPerms, list, userId) {
  if (!myPerms.has('access')) return 'not_allowed';
  const m = list.find((x) => x.userId === userId);
  if (!m) return 'unknown';
  if (m.isMe) return 'not_allowed';
  if (!isFullAdmin(myRoles) && isAdmin(m.roles)) return 'not_allowed';
  if (m.status === 'pending') return null;
  return keepsAnAdmin(list, userId, null) ? null : 'last_admin';
}

/** «Quitar del equipo» shows on an active member I may open, never on me (MembersRoute: onRemove). */
export const showRemove = (myRoles, myPerms, m) => m.status === 'active' && !m.isMe && canEditMember(myRoles, myPerms, m);

/** Squad records another member does not already play as (MemberRules.freePlayers). */
export function freePlayers(players, list, forUserId) {
  const linked = new Set(list.filter((m) => m.userId !== forUserId).map((m) => m.playerId).filter(Boolean));
  return players.filter((p) => p.active && !linked.has(p.id));
}

/** The free record with exactly that full name (case and accents ignored); null unless exactly one. */
export function suggestPlayer(name, free) {
  const hits = free.filter((p) => sameName(p.name, name));
  return hits.length === 1 ? hits[0] : null;
}

/** The record a request most likely is: by the name asked with, else by the profile name (MemberRules.suggestFor). */
export function suggestFor(m, free) {
  const asked = m.join?.name?.trim() ? suggestPlayer(m.join.name, free) : null;
  return asked ?? suggestPlayer(m.name, free);
}

/** A new record's name: typed, else asked with, else the profile, else «?». */
export function newPlayerName(typed, m) {
  return String(typed ?? '').trim() || m.join?.name?.trim() || m.name?.trim() || '?';
}

/** A new player's number: 0-99 and not worn by another active player; 'shirt_out_of_range' / 'shirt_taken'. */
export function checkNewShirt(number, squad) {
  if (number == null) return null;
  if (!(number >= 0 && number <= 99)) return 'shirt_out_of_range';
  return squad.some((p) => p.active && p.shirtNumber === number) ? 'shirt_taken' : null;
}

/** The lowest number in 1-99 no active player wears (0 is never offered); null when all are worn. */
export function firstFreeNumber(squad) {
  const worn = new Set(squad.filter((p) => p.active).map((p) => p.shirtNumber).filter((n) => n != null));
  for (let n = 1; n <= 99; n++) if (!worn.has(n)) return n;
  return null;
}

/**
 * What one tap on «Aprobar» does (MemberRules.quickApproval): { kind: 'plays_as', player } | { kind: 'new', name,
 * number } | { kind: 'taken', name, asked, wearer, firstFree } (the asked number is worn: ask for another one).
 */
export function quickApproval(m, players, list) {
  const free = freePlayers(players, list, m.userId);
  const suggested = suggestFor(m, free);
  if (suggested) return { kind: 'plays_as', player: suggested };
  const name = newPlayerName(m.join?.name, m);
  const asked = m.join?.shirtNumber ?? null;
  const problem = checkNewShirt(asked, players);
  if (problem === 'shirt_taken') {
    const wearer = players.find((p) => p.active && p.shirtNumber === asked);
    return { kind: 'taken', name, asked, wearer, firstFree: firstFreeNumber(players) };
  }
  return { kind: 'new', name, number: problem ? null : asked };
}

/**
 * The full approve form's default (MembersViewModel.approvalForm): play as the suggested record, else a new record with
 * the asked name and number. Roles are always «Jugador» on the web (roles and permissions stay in Android).
 */
export function approvalForm(m, players, list) {
  const free = freePlayers(players, list, m.userId);
  const suggested = suggestFor(m, free);
  return {
    link: suggested ? `player:${suggested.id}` : 'new', suggestedId: suggested?.id ?? null,
    name: m.join?.name?.trim() || m.name || '', number: m.join?.shirtNumber != null ? String(m.join.shirtNumber) : '',
  };
}

/** The link options in Android's order: suggested, new record, none, then the other free records. */
export function linkOptions(m, players, list) {
  const free = freePlayers(players, list, m.userId);
  const suggested = suggestFor(m, free);
  return [
    ...(suggested ? [{ value: `player:${suggested.id}`, player: suggested, suggested: true }] : []),
    { value: 'new' }, { value: 'none' },
    ...free.filter((p) => p.id !== suggested?.id)
      .sort((a, b) => (a.shirtNumber ?? 999) - (b.shirtNumber ?? 999) || collator.compare(a.fullName, b.fullName))
      .map((p) => ({ value: `player:${p.id}`, player: p })),
  ];
}

/**
 * Checks an approve form against the squad; returns { error } or the plan for the backend: { playerId } (existing or
 * none) or { create: { name, number } } (SupabaseAdmin.saveMember: the record first, then approve_member).
 */
export function checkApproval(form, m, players, list) {
  if (form.link === 'none') return { playerId: null };
  if (form.link?.startsWith('player:')) {
    const id = form.link.slice(7);
    if (list.some((x) => x.userId !== m.userId && x.playerId === id)) return { error: 'player_taken' };
    return { playerId: id };
  }
  const number = parseNumber(form.number);
  if (String(form.number ?? '').trim() && number == null) return { error: 'shirt_out_of_range' };
  const problem = checkNewShirt(number, players);
  if (problem) return { error: problem };
  return { create: { name: newPlayerName(form.name, m), number } };
}

// ---- Squad (PlayerRules, PlayerEditViewModel) ----

export const LINES = ['goalkeeper', 'defender', 'midfielder', 'forward'];

/** A `players` row for the roster page (more columns than the player view: position text, raw nickname, photo). */
export function squadPlayer(row) {
  const nickname = String(row.nickname ?? '');
  return {
    id: row.id, name: row.name ?? '', nickname, fullName: row.name ?? '', displayName: nickname.trim() || row.name || '',
    shirtNumber: row.shirt_number ?? null, position: row.position ?? '', line: LINES.includes(row.line) ? row.line : null,
    injured: !!row.injured, active: row.is_active !== false, isCaptain: !!row.is_captain, isStaff: !!row.is_staff,
    photoPath: row.photo_path ?? null,
  };
}

/** Players (not staff) by number then name; staff records; who left (de baja). */
export function rosterGroups(players) {
  const order = (a, b) => (a.shirtNumber ?? 999) - (b.shirtNumber ?? 999) || collator.compare(a.displayName, b.displayName);
  return {
    players: players.filter((p) => p.active && !p.isStaff).sort(order),
    staff: players.filter((p) => p.active && p.isStaff).sort(order),
    inactive: players.filter((p) => !p.active).sort(order),
  };
}

/** The number field: digits only, null when empty or not a number (PlayerRules.parseNumber). */
export function parseNumber(text) {
  const s = String(text ?? '').trim();
  return s && /^\d{1,3}$/.test(s) ? Number(s) : null;
}

/** Digits only, at most two (the number field as you type). */
export const numberInput = (text) => String(text ?? '').replace(/\D/g, '').slice(0, 2);

/** First problem of the player form, null when it can be saved (PlayerRules.check): 'name_empty' / 'shirt_…'. */
export function checkPlayer(draft, playerId, squad) {
  if (!String(draft.name ?? '').trim()) return 'name_empty';
  const n = draft.shirtNumber;
  if (n == null) return null;
  if (!(n >= 0 && n <= 99)) return 'shirt_out_of_range';
  if (!draft.active) return null;
  return squad.some((p) => p.id !== playerId && p.active && p.shirtNumber === n) ? 'shirt_taken' : null;
}

/** The form of a player (or a new one): the number stays text until saved. */
export function playerForm(p = null) {
  return {
    name: p?.name ?? '', nickname: p?.nickname ?? '', number: p?.shirtNumber != null ? String(p.shirtNumber) : '',
    position: p?.position ?? '', line: p?.line ?? null, injured: p?.injured ?? false, active: p?.active ?? true, captain: p?.isCaptain ?? false,
  };
}

/** The form as a draft for checkPlayer. */
/**
 * PlayerLeave (0070): a day row from [today] on that is not played yet; sending a player on leave takes him out of
 * these days' call-ups and replies, past and played ones keep them.
 */
export const dayToCome = (row, today) => row.date >= today && row.status !== 'played' && row.goals_for == null;

/** Saving [wasActive] → [nowActive] sends the player on leave (and so asks first). */
export const leaving = (wasActive, nowActive) => !!wasActive && !nowActive;

export const draftOf = (f) => ({ name: f.name, shirtNumber: parseNumber(f.number), active: f.active });

/**
 * The `players` columns the web writes (RowMapping.playerWrite, the fields the web form has). An edit sends only these
 * (joined_on, is_staff and the photo stay as they are); a new record adds team_id, is_staff false, joined_on null.
 */
export function playerColumns(f) {
  return {
    name: String(f.name ?? '').trim().slice(0, 60), nickname: String(f.nickname ?? '').trim().slice(0, 30), shirt_number: parseNumber(f.number),
    position: String(f.position ?? '').trim().slice(0, 40), line: LINES.includes(f.line) ? f.line : null,
    injured: !!f.injured, is_active: !!f.active, is_captain: !!f.captain,
  };
}

export const newPlayerRow = (teamId, f) => ({ team_id: teamId, ...playerColumns(f), joined_on: null, is_staff: false });

/** A brand-new record from an approval (SupabaseAdmin.saveMember PlayerLink.New). */
export const approvalPlayerRow = (teamId, name, number) => ({
  team_id: teamId, name, nickname: '', shirt_number: number, position: '', line: null, injured: false, is_active: true, joined_on: null, is_captain: false, is_staff: false,
});

// ---- Invite (JoinLink) ----

/** The web address with its trailing slash, from [location] (origin + folder). */
export const webBase = (location) => `${location.origin}${String(location.pathname ?? '/').replace(/[^/]*$/, '')}`;

const base = (webUrl) => { const w = String(webUrl).trim(); return w.endsWith('/') ? w : `${w}/`; };

/** `<web>/?code=ABC-1234`. */
export const joinUrl = (webUrl, code) => `${base(webUrl)}?code=${encodeURIComponent(String(code).trim())}`;

const LINK_TEXTS = {
  es: ['🔗 Entra con este enlace: {url}', 'o usa el código {code} en la app.', '📱 Android: descarga la app aquí → {web}',
    '🍏 iPhone: el enlace abre Roots Club en el navegador. Para más funciones, usa la app de Android.'],
  en: ['🔗 Join with this link: {url}', 'or use the code {code} in the app.', '📱 Android: get the app here → {web}',
    '🍏 iPhone: the link opens Roots Club in the browser. For more features, use the Android app.'],
};

/** The four lines after a shared code: link, code, Android and iPhone (JoinLink.lines). */
export function joinLines(webUrl, code, lang) {
  const t = LINK_TEXTS[lang === 'es' ? 'es' : 'en'];
  const c = String(code).trim();
  return [t[0].replace('{url}', joinUrl(webUrl, c)), t[1].replace('{code}', c), t[2].replace('{web}', base(webUrl)), t[3]];
}

/** The code's own text, a blank line, then the link lines; a blank code leaves the text alone (joinMessage). */
export function joinMessage(text, webUrl, code, lang) {
  if (!String(code ?? '').trim()) return text;
  return `${String(text).trimEnd()}\n\n${joinLines(webUrl, code, lang).join('\n')}`;
}

/** WhatsApp's share page with [text] typed in (the person picks the chat). */
export const whatsappUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

// ---- Errors ----

/** The message key for a refusal (MembersScreen AdminError.messageRes / Labels ManageError). */
export function errorKey(code) {
  return {
    last_admin: 'member_error_last_admin', player_taken: 'member_error_player_taken', shirt_taken: 'manage_error_shirt_taken',
    shirt_out_of_range: 'manage_error_shirt_range', name_empty: 'manage_error_name_empty', not_allowed: 'manage_error_not_allowed',
    network: 'backend_error_network', not_signed_in: 'backend_error_not_signed_in',
  }[code] ?? 'member_error_generic';
}
