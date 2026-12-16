// My permissions in a team, as Android's session loads them (0013 `my_permissions(p_team)` = the role presets plus my
// `member_permissions` rows, computed by the server). A paused team (`my_frozen_spaces`, 0046) gives none, as Android's
// SupabaseSession does. The web only HIDES what I can't do; RLS, the guards and the RPCs (has_perm / can_do) decide.

/** Every permission code (domain/model/Permissions.kt, same order as Android's checkboxes). */
export const PERMS = ['attendance', 'calendar', 'delete_days', 'callups', 'match_sheet', 'live', 'mvp', 'squad', 'private_data',
  'fines_view', 'fines_manage', 'fines_collect', 'money_view', 'money_manage', 'league_results', 'seasons', 'coach_zone',
  'team_settings', 'access'];

/** The server's list as a Set of known codes; none while the team is paused (frozen). */
export function permSet(list, frozen = null) {
  if (frozen) return new Set();
  return new Set((Array.isArray(list) ? list : []).filter((p) => PERMS.includes(p)));
}

/** has_perm(team, perm) as the app sees it. */
export const can = (perms, perm) => !!perms && perms.has(perm);

/** At least one of [list]. */
export const canAny = (perms, list) => list.some((p) => can(perms, p));

/**
 * My permissions for [ctx] (teamContext), read once per context and kept on it (`ctx.perms`). A failed read
 * hides the management actions (nothing is decided here; the server would refuse anyway).
 */
export async function myPerms(backend, ctx) {
  if (!ctx) return new Set();
  if (ctx.perms instanceof Set) return ctx.perms;
  let list = [];
  try { list = ctx.frozen ? [] : await backend.myPermissions(ctx.team.id); } catch { list = []; }
  ctx.perms = permSet(list, ctx.frozen);
  return ctx.perms;
}

/**
 * My roles and permissions for [ctx], kept on it (`ctx.access = { roles, perms }`): the permissions are the server's
 * my_permissions (myPerms above, the ONE source of what I may do); the roles (member_roles, backend.myRoles) only add the
 * rules my_permissions does not answer (only the main admin opens or removes an admin; never myself). No permission (or a
 * paused team) = no roles read. A failed read = no roles (admin-only actions hide; the server decides anyway).
 */
export async function myAccess(backend, ctx, userId) {
  if (!ctx) return { roles: [], perms: new Set() };
  if (ctx.access) return ctx.access;
  const perms = await myPerms(backend, ctx);
  let roles = [];
  if (perms.size) try { roles = (await backend.myRoles?.(ctx, userId)) ?? []; } catch { roles = []; }
  ctx.access = { roles, perms };
  return ctx.access;
}
