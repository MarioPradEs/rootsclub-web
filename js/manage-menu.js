// «Gestión»: the managers' area inside a team, the fifth tab (`#/t/<team>/manage`), as ONE menu of sections. Each
// section is one entry of MANAGE_ITEMS (who sees it, its label) and either a page registered with registerManagePages()
// (at `#/t/<team>/manage/<id>`: Miembros, Plantilla, Invitar in manage-members-ui.js) or its own route [href] (Calendario,
// Convocatorias, Pasar lista in manage-days-ui.js). Who sees what = my_permissions (logic/perms.js) only; the server
// checks every write anyway. To add a section: one entry here and its page in its own module.
import { t } from './i18n.js';
import { esc, attr, ICON } from './ui.js';
import { can, canAny } from './logic/perms.js';
import { canManageMembers, canEditPlayers, canInvite } from './logic/manage.js';
import { seesAllFines, seesAllMoney, managesFines } from './logic/treasury.js';

/** The tab's icon (a clipboard with a tick). */
export const MANAGE_ICON = `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 13l2 2 4-4"/></svg>`;

/**
 * The sections, in menu order. [show](perms) says who sees it (Android's own check for the same screen); [href](teamId)
 * when the section has its own route. Labels and hints are i18n keys.
 */
export const MANAGE_ITEMS = [
  // Android: MemberRules.canManage, ManageRules.canEditPlayers, the invite button (Plantilla's «+ Invitar» or 'access').
  { id: 'members', label: 'members_title', hint: 'web_manage_members_hint', show: canManageMembers },
  { id: 'squad', label: 'nav_squad', hint: 'web_manage_squad_hint', show: canEditPlayers },
  { id: 'invite', label: 'web_manage_invite', hint: 'web_manage_invite_hint', show: canInvite },
  // Android's calendar / callup / attendance screens.
  { id: 'calendar', label: 'web_md_menu_calendar', hint: 'web_md_menu_calendar_hint', show: (p) => canAny(p, ['calendar', 'delete_days']), href: (teamId) => `#/t/${teamId}/mdays?m=cal` },
  { id: 'callups', label: 'web_md_menu_callups', hint: 'web_md_menu_callups_hint', show: (p) => can(p, 'callups'), href: (teamId) => `#/t/${teamId}/mdays?m=callup` },
  { id: 'attendance', label: 'web_md_menu_attendance', hint: 'web_md_menu_attendance_hint', show: (p) => can(p, 'attendance'), href: (teamId) => `#/t/${teamId}/mdays?m=att` },
  // Money is private (manage-money-ui.js): Android's FinesScreen ('fines_*') and TreasuryScreen ('money_*'). The [sub]
  // pages open from those two, never from the menu: Reglas from Multas, Cuotas and Caja from Tesorería.
  { id: 'fines', label: 'fines_title', hint: 'web_money_fines_hint', show: seesAllFines },
  { id: 'treasury', label: 'treasury_title', hint: 'web_money_treasury_hint', show: seesAllMoney },
  { id: 'rules', sub: true, show: managesFines },
  { id: 'fees', sub: true, show: seesAllMoney },
  { id: 'ledger', sub: true, show: seesAllMoney },
];

/** id → async ({ route, token, ctx }) => page body html (null = a newer render took over). */
const PAGES = {};
export function registerManagePages(pages) { Object.assign(PAGES, pages); }

/** The pages [perms] may open (a paused team has no permissions, so none). */
const openable = (perms) => MANAGE_ITEMS.filter((i) => i.show(perms ?? new Set()));

/** The menu's sections [perms] may open (the [sub] pages are reached from their section). */
export const visibleManageItems = (perms) => openable(perms).filter((i) => !i.sub);

/** The «Gestión» tab (and the Inicio shortcut) shows when at least one section does. */
export const hasManage = (ctx) => visibleManageItems(ctx?.access?.perms).length > 0;

/** Where a section opens. */
export const itemHref = (teamId, item) => (item.href ? item.href(teamId) : `#/t/${teamId}/manage/${item.id}`);

/** «‹ [label]» back to [href]: every Gestión page names where it goes back to. */
export const backLink = (href, label) => `<a class="back-link" href="${attr(href)}">${ICON.back}<span>${esc(label)}</span></a>`;

/** «‹ Gestión» on a section's page (or back to the Gestión list it was opened from, [href]). */
export const backToMenu = (teamId, href = null) => backLink(href ?? `#/t/${teamId}/manage`, t('web_manage_title'));

/** The «Gestión» shortcut on the team's Inicio, only for managers (nothing otherwise). */
export function manageRow(ctx) {
  if (!hasManage(ctx)) return '';
  return `<a class="mg-row mg-shortcut" href="#/t/${attr(ctx.team.id)}/manage">
      <span class="info"><b>${esc(t('web_manage_title'))}</b><small>${esc(t('web_md_manage_hint'))}</small></span>${ICON.chevron}</a>`;
}

/** The menu: one row per visible section, then the line about what stays in Android. */
export function manageMenu(ctx, items, badges = {}) {
  const rows = items.map((i) => `<a class="mg-row" href="${attr(itemHref(ctx.team.id, i))}">
      <span class="info"><b>${esc(t(i.label))}</b>${i.hint ? `<small>${esc(t(i.hint))}</small>` : ''}</span>
      ${badges[i.id] ? `<span class="mg-badge">${badges[i.id]}</span>` : ''}${ICON.chevron}</a>`).join('');
  return `<h2 class="h page-title">${esc(t('web_manage_title'))}</h2>
    ${items.length ? `<nav class="mg-menu" aria-label="${attr(t('web_manage_title'))}">${rows}</nav>` : `<p class="empty">${esc(t('web_manage_none'))}</p>`}
    <p class="note">${esc(t('web_manage_android'))}</p>`;
}

/**
 * `#/t/<team>/manage[/<id>]`: the section's page when I may see it, else the menu. [badges](ctx, items) gives the
 * menu's counts.
 */
export async function managePage({ route, token, ctx, badges = async () => ({}) }) {
  const items = visibleManageItems(ctx.access?.perms);
  const item = openable(ctx.access?.perms).find((i) => i.id === route.dayId);
  if (item && PAGES[item.id]) return PAGES[item.id]({ route, token, ctx });
  return manageMenu(ctx, items, await badges(ctx, items).catch(() => ({})));
}
