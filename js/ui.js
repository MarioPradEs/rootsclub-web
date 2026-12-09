// Small HTML builders shared by the screens. Everything that comes from data goes through esc().
import { t, lang } from './i18n.js';
import { formatDate, shortTime, badge } from './logic/time.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const attr = esc;

const svg = (paths, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const ICON = {
  home: svg('<path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  calendar: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>'),
  team: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c1.9.6 3.1 2.4 3.5 5.5"/>'),
  money: svg('<rect x="2.5" y="6" width="19" height="13" rx="2"/><circle cx="12" cy="12.5" r="2.5"/><path d="M6 9.5v.01M18 15.5v.01"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6"/>'),
  chevron: svg('<path d="M9 5l7 7-7 7"/>', 'ico chev'),
  pin: svg('<path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
  shirt: svg('<path d="M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3c-.5 1.7-2 3-4 3S8.5 4.7 8 3z"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  agenda: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h3M8 17h6"/>'),
  numbers: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  key: svg('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>'),
  note: svg('<path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/>'),
};

/** The shield crest with the team's initials in its colour (crests in Storage are not loaded by the web yet). */
export function shield(team, size = 40) {
  const fill = team?.colour ?? '#C62828';
  return `<svg class="shield" width="${size}" height="${Math.round(size * 1.12)}" viewBox="0 0 52 58" aria-hidden="true">
    <path d="M26 2 L49 9 V28 C49 43 39 51 26 56 C13 51 3 43 3 28 V9 Z" fill="${attr(fill)}" stroke="rgba(255,255,255,.9)" stroke-width="2.5"/>
    <text x="26" y="35" text-anchor="middle" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="800" font-size="20" fill="#fff">${esc(team?.initials ?? '')}</text></svg>`;
}

export const kindLabel = (k) => t({ league_match: 'day_kind_league', friendly: 'day_kind_friendly', tournament: 'day_kind_tournament', training: 'day_kind_training' }[k]);

/** "vs UD Norte" / "Entreno · 20:30" (CalendarScreen lines). */
export function dayTitle(d) {
  if (d.kind === 'training') return d.startsAt ? `${kindLabel(d.kind)} · ${shortTime(d.startsAt)}` : kindLabel(d.kind);
  return t('calendar_vs', d.rivalName || '—');
}

/** "CD Roots vs UD Norte", home side first. */
export function versus(d, team) {
  if (d.kind === 'training') return kindLabel(d.kind);
  const rival = d.rivalName || '—';
  return d.homeAway === 'away' ? t('match_versus', rival, team.name) : t('match_versus', team.name, rival);
}

/** "20:30 (estar 19:45)". */
export function timeLine(d) {
  if (!d.startsAt) return '';
  return d.meetAt && d.kind !== 'training' ? t('match_time_with_meet', shortTime(d.startsAt), shortTime(d.meetAt)) : shortTime(d.startsAt);
}

export function statusTag(d) {
  if (d.status === 'postponed') return `<span class="tag warn">${esc(t('calendar_postponed'))}</span>`;
  if (d.status === 'cancelled') return `<span class="tag no">${esc(t('calendar_cancelled'))}</span>`;
  if (d.goalsFor != null) return `<span class="score-tag">${d.goalsFor}–${d.goalsAgainst ?? 0}</span>`;
  if (d.status === 'played') return `<span class="tag">${esc(t('calendar_played'))}</span>`;
  return '';
}

/** The reply as a short pill: Va / Llega 20:40 / No va · Trabajo / Sin responder. */
export function replyPill(reply) {
  if (!reply) return `<span class="pill none">${esc(t('pill_no_answer'))}</span>`;
  if (reply.type === 'going') return `<span class="pill going">${esc(t('pill_going'))}</span>`;
  if (reply.type === 'late') return `<span class="pill late">${esc(t('pill_late', shortTime(reply.arrivalTime)))}</span>`;
  return `<span class="pill cant_go">${esc(reply.reason ? t('pill_cant_go_reason', reply.reason) : t('pill_cant_go'))}</span>`;
}

/** Voy / Tarde / No puedo; the current answer is pressed. Disabled once the reply window closed. */
export function replyButtons(d, teamId, reply, open) {
  const b = (type, label) => `<button type="button" class="rbtn ${type}${reply?.type === type ? ' on' : ''}" data-act="reply" data-type="${type}"
      data-team="${attr(teamId)}" data-day="${attr(d.id)}" aria-pressed="${reply?.type === type}" ${open ? '' : 'disabled'}>${esc(label)}</button>`;
  return `<div class="rbtns" role="group" aria-label="${attr(t('match_your_reply'))}">${b('going', t('reply_btn_going'))}${b('late', t('reply_btn_late'))}${b('cant_go', t('reply_btn_cant_go'))}</div>`;
}

/** The date badge of list rows. */
export function dateBadge(date) {
  const b = badge(date, lang());
  return `<span class="dbadge" aria-hidden="true"><small>${esc(b.wd)}</small><b>${esc(b.day)}</b></span>`;
}

export const longDate = (date) => formatDate(date, lang(), { weekday: 'long', month: 'long' });
export const shortDate = (date) => formatDate(date, lang());

export function topBar({ title, back = null, refresh = true, account = false }) {
  return `<header class="top">
    ${back ? `<a class="icon-btn" href="${attr(back)}" aria-label="${attr(t('web_back'))}">${ICON.back}</a>` : '<span class="icon-gap"></span>'}
    <h1 class="h">${esc(title)}</h1>
    ${refresh ? `<button type="button" class="icon-btn" data-act="refresh" aria-label="${attr(t('web_refresh'))}">${ICON.refresh}</button>` : ''}
    ${account ? `<a class="icon-btn" href="#/me" aria-label="${attr(t('my_account_title'))}">${ICON.user}</a>` : ''}
  </header>`;
}

/** A required field's label: the text and a red «*» (every form; the form shows [requiredNote] once). */
export const requiredLabel = (text) => `${esc(text)}<span class="req" aria-hidden="true"> *</span>`;

/** «* Campos obligatorios», once per form with [requiredLabel] fields (near the top or above the main button). */
export const requiredNote = () => `<p class="req-note"><span class="req" aria-hidden="true">*</span> ${esc(t('web_required_note').replace(/^\*\s*/, ''))}</p>`;

export const empty = (text) => `<p class="empty">${esc(text)}</p>`;
export const loading = () => `<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span>${esc(t('web_loading'))}</div>`;
