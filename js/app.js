// Roots Club for players on the web (phase 1). Hash routes, one render per route, event delegation.
import { detect, load, setLang, lang, t } from './i18n.js';
import * as RF from './logic/referee.js';
import * as RUI from './referee-ui.js';
import * as V from './logic/votes.js';
import * as VUI from './votes-ui.js';
import * as C from './logic/cards.js';
import * as CUI from './cards-ui.js';
import { createBackend, createPublicSource } from './backend.js';
import { ligaFromSearch } from './logic/public-league.js';
import { startPublicLeague } from './public-league-ui.js';
import * as R from './logic/replies.js';
import { zoned, shortTime, relativeDay, timeText, formatDate } from './logic/time.js';
import { formatMoney } from './logic/money.js';
import { compactCode, normaliseCode, codeFromInput, parseShirtNumber, CODE_LENGTH } from './logic/code.js';
import { where, mapsUrl, squadByLine, sumNumbers } from './logic/mapping.js';
import { versionFile, parseAndroidVersion, isIosAgent } from './logic/android.js';
import * as J from './logic/join.js';
import * as JUI from './join-ui.js';
import * as P from './logic/pachanga.js';
import * as PUI from './pachanga-ui.js';
import { installCrests, clearCrests } from './crests.js';
import { managePage, hasManage, manageRow, MANAGE_ICON } from './manage-menu.js';
import { installManage } from './manage-members-ui.js';
import { installMoney } from './manage-money-ui.js';
import * as MDUI from './manage-days-ui.js';
import { myAccess } from './logic/perms.js';
import { WEB_VERSION, updateDue, bannerState, shouldReload } from './logic/version.js';
import {
  esc, attr, ICON, shield, rivalShield, kindLabel, dayTitle, versus, timeLine, statusTag, replyPill, replyButtons,
  dateBadge, longDate, shortDate, topBar, empty, loading, requiredLabel, requiredNote,
} from './ui.js';

const ROOTS_RED = '#C62828';
const PENDING_POLL_MS = 20_000;
/** The open report is read again this often (no realtime on the web), and its clock ticks every second. */
const REPORT_POLL_MS = 10_000;
const root = document.getElementById('app');
const S = {
  backend: null, user: undefined, age: null, underAge: false, ageSaving: false, ageFailed: false,
  android: undefined, ctx: new Map(), view: null, token: 0, lastKey: '', pollTimer: null, tick: null, acta: null,
  votes: { teamId: null, list: [], asks: [], editing: new Set(), busy: false },
  code: { raw: '', result: null, searching: false, joining: false, error: '', fromLink: false },
  /** A message for the lobby after a code was redeemed ({ text }). */
  notice: null,
  /** «Hay una versión nueva»: the waiting service worker, «Luego» pressed, «Actualizar» pressed. */
  update: { waiting: null, dismissed: false, asked: false, reloaded: false, lastCheck: 0 },
  del: { typed: '', busy: false, error: '' },
  /** The open pachanga page: its code, the match as last read (null = gone), a write in flight, a fresh write's answer. */
  pach: { code: null, match: null, busy: false, fresh: false },
};

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
/** A join link's code, kept in this tab across the Google sign-in. */
const session = (() => { try { return window.sessionStorage; } catch { return null; } })();
const pending = J.pendingCode(session);
/** A pachanga link's code (?pachanga=…), kept in this tab across the Google sign-in like a join code. */
const pendingPach = P.pendingPachanga(session);
/** While my request is pending the page is read again this often (the organizer may accept me meanwhile). */
const PACH_POLL_MS = 20_000;

// ---------- Theme ----------

function applyTheme() {
  const mode = store.get('theme') ?? 'auto';
  if (mode === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = mode;
}

function setClub(colour) { document.documentElement.style.setProperty('--club', colour || ROOTS_RED); }

// ---------- Messages ----------

function toast(text, kind = 'info') {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.className = `toast show ${kind}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.className = 'toast'; }, 3600);
}

function errorText(e) {
  return t({ network: 'backend_error_network', not_signed_in: 'backend_error_not_signed_in', not_allowed: 'backend_error_not_allowed', sign_in: 'backend_error_sign_in' }[e?.kind] ?? 'backend_error_unknown');
}

// ---------- Routing ----------

function parseRoute() {
  const [path, query = ''] = (location.hash.replace(/^#/, '') || '/').split('?');
  const parts = path.split('/').filter(Boolean);
  const params = new URLSearchParams(query);
  if (parts[0] === 't' && parts[1]) return { name: parts[2] || 'home', teamId: parts[1], dayId: parts[3], params };
  return { name: parts[0] || 'lobby', sub: parts[1], params };
}

const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

/** Shows [html] unless a newer render started meanwhile. */
function show(token, html, key) {
  if (token !== S.token) return false;
  root.innerHTML = (S.backend?.demo ? `<div class="demo-banner" role="note">${esc(t('web_demo'))}</div>` : '') + html;
  if (key && key !== S.lastKey) { window.scrollTo(0, 0); S.lastKey = key; }
  return true;
}

async function render() {
  const token = ++S.token;
  clearTimeout(S.pollTimer);
  clearInterval(S.tick);
  if (!S.backend) return show(token, configMissing());
  if (S.user === undefined) return show(token, loading());
  if (!S.user) { setClub(ROOTS_RED); return show(token, welcome(), 'welcome'); }
  if (S.age === null) {
    show(token, loading());
    S.age = await S.backend.ageConfirmed(S.user.id);
    if (token !== S.token) return;
  }
  if (!S.age) { setClub(ROOTS_RED); return show(token, ageGate(), 'age'); }
  const pachCode = pendingPach.load();
  if (pachCode) {
    // Signed in with a pachanga link waiting: its page (the redirect of the sign-in drops the address' hash).
    pendingPach.clear();
    if (location.hash !== `#/pachanga/${pachCode}`) { location.hash = `#/pachanga/${pachCode}`; return; }
  }
  const linkCode = pending.load();
  if (linkCode) {
    // Signed in with a join link waiting: «Tengo un código» looks it up (the code stays typed if anything fails).
    pending.clear();
    S.code = { raw: linkCode, result: null, searching: false, joining: false, error: '', fromLink: true };
    lookup(linkCode);
    if (location.hash !== '#/code') { location.hash = '#/code'; return; }
  }
  const route = parseRoute();
  const key = `${route.name}:${route.teamId ?? ''}:${route.dayId ?? route.sub ?? ''}`;
  if (key !== S.lastKey) show(token, loading());
  try {
    const html = await PAGES[route.teamId ? `team_${route.name}` : route.name]?.(route, token);
    if (html != null) show(token, html, key);
    else if (!PAGES[route.teamId ? `team_${route.name}` : route.name]) go('#/');
  } catch (e) {
    console.warn(e);
    show(token, `${topBar({ title: t('lobby_title'), back: '#/' })}<main class="page"><p class="error">${esc(errorText(e))}</p>
      <button type="button" class="btn" data-act="refresh">${esc(t('web_refresh'))}</button></main>`, key);
  }
}

// ---------- Team context ----------

async function teamCtx(teamId) {
  if (!S.ctx.has(teamId)) {
    const ctx = await S.backend.teamContext(S.user.id, teamId);
    // My permissions (my_permissions, 0013) and roles, for «Gestión»: none when they cannot be read or the team is
    // paused (the tab and the buttons just hide). logic/perms.js myAccess keeps them on ctx.access (and ctx.perms).
    if (ctx) await myAccess(S.backend, ctx, S.user.id);
    S.ctx.set(teamId, ctx);
  }
  return S.ctx.get(teamId);
}

const nowIn = (team) => zoned(new Date(), team.timezone).stamp;

function teamShell(ctx, active, body) {
  const tab = (name, icon, label) => `<a href="#/t/${attr(ctx.team.id)}${name === 'home' ? '' : `/${name}`}" class="${active === name ? 'on' : ''}"
      ${active === name ? 'aria-current="page"' : ''}>${icon}<span>${esc(label)}</span></a>`;
  const season = [ctx.team.seasonName, ctx.team.league].filter(Boolean).join(' · ');
  return `<header class="hero">
      <a class="icon-btn on-club" href="#/" aria-label="${attr(t('lobby_title'))}">${ICON.back}</a>
      ${shield(ctx.team, 40)}
      <div class="club"><h1 class="h">${esc(ctx.team.name)}</h1>${season ? `<p>${esc(season)}</p>` : ''}</div>
      <button type="button" class="icon-btn on-club" data-act="refresh" aria-label="${attr(t('web_refresh'))}">${ICON.refresh}</button>
    </header>
    ${ctx.frozen ? `<p class="banner">${esc(t('web_frozen'))}</p>` : ''}
    <main class="page">${body}</main>
    <nav class="tabs" aria-label="${attr(ctx.team.name)}">
      ${tab('home', ICON.home, t('nav_home'))}${tab('calendar', ICON.calendar, t('nav_matches'))}${tab('team', ICON.team, t('nav_team'))}${tab('money', ICON.money, t('nav_money'))}
      ${hasManage(ctx) ? tab('manage', MANAGE_ICON, t('web_manage_tab')) : ''}
    </nav>`;
}

/** One day as a card: date badge, what and when, my reply and, while open, the reply buttons. */
/** Our crest «vs» the rival's, before a match's title (CalendarScreen: our crest, «vs», theirs, then the name). */
function vsCrests(d, us, size = 22) {
  if (d.kind === 'training' || !us) return '';
  return `<span class="vs-crests">${shield(us, size)}<small>vs</small>${rivalShield(d.rivalName, d.rivalCrestPath, size)}</span>`;
}

function dayCard(d, { teamId, reply, calledUp, now, playerId, frozen, withButtons = true, team = null, us = null }) {
  const st = R.replyState(d, { now, playerId, calledUp, frozen });
  const sub = [d.kind === 'training' ? '' : kindLabel(d.kind), d.kind !== 'training' && d.startsAt ? shortTime(d.startsAt) : '', d.homeAway === 'away' ? t('calendar_away') : '']
    .filter(Boolean).join(' · ');
  const deadline = d.replyBy && st.show ? `<p class="deadline ${st.open ? '' : 'passed'}">${ICON.clock}${esc(st.open
    ? t('home_reply_by', shortDate(d.replyBy.slice(0, 10)), shortTime(d.replyBy.slice(11))) : t('home_reply_by_passed'))}</p>` : '';
  return `<article class="day-card">
    <a class="day-row" href="#/t/${attr(teamId)}/day/${attr(d.id)}">
      ${dateBadge(d.date)}
      <span class="info">
        ${team ? `<small class="team-line"><i style="background:${attr(team.colour)}"></i>${esc(team.name)}</small>` : ''}
        <span class="title-row">${vsCrests(d, team ?? us)}<b>${esc(dayTitle(d))}</b></span>${sub ? `<small>${esc(sub)}</small>` : ''}
      </span>
      <span class="state">${statusTag(d) || (st.show ? replyPill(reply) : '')}</span>
      ${ICON.chevron}
    </a>
    ${withButtons && st.show && st.open ? `${deadline}${replyButtons(d, teamId, reply, true)}` : ''}
    ${withButtons && st.show && !st.open && d.replyBy ? deadline : ''}
  </article>`;
}

// ---------- Pages ----------

function configMissing() {
  return `<main class="page center"><h1 class="h">Roots Club</h1><p class="error">${esc(t('web_config_missing'))}</p></main>`;
}

function welcome() {
  return `<main class="welcome">
    <img class="logo" src="icons/pwa-192.png" width="96" height="96" alt="">
    <h1 class="h display">Roots Club</h1>
    <p class="tagline">${esc(t('welcome_tagline'))}</p>
    <ul class="points">
      <li>${esc(t('welcome_point_callups'))}</li><li>${esc(t('welcome_point_live'))}</li><li>${esc(t('welcome_point_money'))}</li>
    </ul>
    <button type="button" class="google" data-act="signin">
      <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
      <span>${esc(t('welcome_google'))}</span></button>
    <p class="note">${esc(t('welcome_google_note'))}</p>
    ${pendingPach.load() ? PUI.waitingCard(pendingPach.load(), navigator.userAgent) : ''}
    ${pending.load() ? JUI.waitingCard(pending.load(), { ua: navigator.userAgent, apkUrl: S.android?.url }) : ''}
    ${androidBlock(true)}
    <div class="lang-switch">${langButtons()}</div>
  </main>`;
}

function ageGate() {
  if (S.underAge) {
    return `<main class="page narrow"><h1 class="h big">${esc(t('age_gate_under_title'))}</h1><p>${esc(t('age_gate_under_body', 14))}</p>
      <button type="button" class="btn" data-act="age-back">${esc(t('age_gate_back'))}</button>
      <button type="button" class="link" data-act="signout-now">${esc(t('sign_out'))}</button></main>`;
  }
  return `<main class="page narrow"><h1 class="h big">${esc(t('age_gate_title'))}</h1><p>${esc(t('age_gate_body', 14))}</p>
    <label class="check"><input type="checkbox" id="age-check"> <span>${esc(t('age_gate_check', 14))}</span></label>
    ${S.ageFailed ? `<p class="error" role="alert">${esc(t('age_gate_failed'))}</p>` : ''}
    <button type="button" class="btn primary" data-act="age-continue" id="age-continue" disabled>${esc(S.ageSaving ? t('age_gate_saving') : t('age_gate_continue'))}</button>
    <button type="button" class="link" data-act="age-under">${esc(t('age_gate_under', 14))}</button>
    <p class="note">${esc(t('age_gate_note'))}</p></main>`;
}

function langButtons() {
  return ['es', 'en'].map((l) => `<button type="button" class="seg ${lang() === l ? 'on' : ''}" data-act="lang" data-lang="${l}" aria-pressed="${lang() === l}">${esc(t(`web_lang_${l}`))}</button>`).join('');
}

const isIos = () => isIosAgent(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);

/** Reads android/version.json once (cache-busted); missing or invalid = the block stays hidden. */
async function loadAndroid() {
  try {
    const res = await fetch(versionFile(location.search), { cache: 'no-store' });
    S.android = res.ok ? parseAndroidVersion(await res.json()) : null;
  } catch { S.android = null; }
  const r = parseRoute().name;
  if (!S.user || r === 'me') render();
}

/** «Descargar para Android» (welcome and Mi cuenta); on iPhone the add-to-home-screen line instead. */
function androidBlock(dark = false) {
  const v = S.android;
  if (!v) return '';
  if (isIos()) return `<p class="android-block${dark ? ' on-dark' : ''}">${esc(t('web_iphone_hint'))}</p>`;
  return `<div class="android-block${dark ? ' on-dark' : ''}"><a class="btn block" href="${attr(v.url)}" download>${esc(t('web_android_download', v.versionName))}</a>
    <small>${esc(t('web_android_hint'))}</small><small class="web-only-note">${esc(t('web_only_iphone'))}</small></div>`;
}
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

const PAGES = {
  async lobby(route, token) {
    setClub(ROOTS_RED);
    const sp = await S.backend.spaces(S.user.id);
    if (token !== S.token) return null;
    const active = sp.teams.filter((x) => x.status === 'active');
    const pending = sp.teams.filter((x) => x.status === 'pending');
    if (pending.length) S.pollTimer = setTimeout(() => { if (document.visibilityState === 'visible' && parseRoute().name === 'lobby') render(); }, PENDING_POLL_MS);
    const install = isIos() && !standalone() && store.get('install_hint') !== 'done'
      ? `<div class="hint" role="note"><p>${esc(t('web_install'))}</p><button type="button" class="link" data-act="install-ok">${esc(t('web_install_close'))}</button></div>` : '';
    const teamCard = (x) => `<a class="space" href="#/t/${attr(x.team.id)}">${shield(x.team, 40)}<span class="info"><b>${esc(x.team.name)}</b>
        <small>${esc([x.team.seasonName, x.team.league].filter(Boolean).join(' · '))}</small>${x.frozen ? `<small class="warn-text">${esc(t('web_frozen'))}</small>` : ''}</span>${ICON.chevron}</a>`;
    const pendingCard = (x) => `<div class="space pending">${shield(x.team, 40)}<span class="info"><b>${esc(x.team.name || '…')}</b>
        <small>${esc(t('lobby_pending_title'))}</small></span>
        <button type="button" class="btn small" data-act="cancel-request" data-team="${attr(x.team.id)}" data-name="${attr(x.team.name)}">${esc(t('lobby_pending_cancel'))}</button></div>`;
    const refLeagues = sp.refereeLeagues ?? [];
    const nothing = !sp.teams.length && !refLeagues.length;
    return `${topBar({ title: t('lobby_title'), account: true })}
      <main class="page">
        ${S.notice ? `<div class="hint notice" role="status"><p>${esc(S.notice.text)}</p><button type="button" class="link" data-act="notice-close">${esc(t('web_notice_close'))}</button></div>` : ''}
        ${install}
        ${active.length ? `<div class="quick">
          <a class="quick-card" href="#/agenda">${ICON.agenda}<span>${esc(t('lobby_agenda'))}</span></a>
          <a class="quick-card" href="#/numbers">${ICON.numbers}<span>${esc(t('my_numbers_title'))}</span></a></div>` : ''}
        ${nothing ? `<section class="card"><h2 class="h">${esc(t('lobby_empty_title'))}</h2><p>${esc(t('lobby_empty_code'))}</p></section>` : ''}
        ${sp.teams.length ? `<h2 class="label">${esc(t('lobby_teams'))}</h2><div class="spaces">${active.map(teamCard).join('')}${pending.map(pendingCard).join('')}</div>` : ''}
        ${refLeagues.length ? RUI.refereeSpace(refLeagues) : ''}
        ${sp.otherSpaces ? `<p class="neutral">${esc(t('web_android_spaces'))}</p>` : ''}
        <a class="btn primary block" href="#/code">${ICON.key}<span>${esc(t('lobby_code'))}</span></a>
      </main>`;
  },

  async code(route, token) {
    setClub(ROOTS_RED);
    const c = S.code;
    const r = c.result;
    let status = '';
    let claim = false; // the league claim card shows its own «* Campos obligatorios»
    if (c.searching) status = `<p class="muted" role="status">${esc(t('join_searching'))}</p>`;
    else if (r?.kind === 'bad_format') status = `<p class="error" role="alert">${esc(t('join_bad_format'))}</p>`;
    else if (r?.kind === 'none') status = `<p class="error" role="alert">${esc(c.fromLink ? t('web_link_dead') : t('join_not_found', r.code))}</p>`;
    else if (r?.kind === 'other') status = `<p class="neutral" role="status">${esc(t('web_code_android'))}</p>`;
    else if (r && r.kind !== 'team' && r.kind !== 'bad_format') { status = JUI.foundCard(r, c); claim = true; }
    else if (r?.kind === 'team') {
      const sp = await S.backend.spaces(S.user.id);
      if (token !== S.token) return null;
      const mine = sp.teams.find((x) => x.team.id === r.team.id);
      const head = `<p class="label">${esc(t('join_found'))}</p><div class="found">${shield(r.team, 44)}<div><b class="h mid">${esc(r.team.name)}</b>
          <small>${esc([r.team.seasonName, r.team.league].filter(Boolean).join(' · '))}</small></div></div>`;
      if (mine?.status === 'active') {
        status = `<section class="card">${head}<p>${esc(t('join_already_in'))}</p><a class="btn primary block" href="#/t/${attr(r.team.id)}">${esc(t('join_open_team'))}</a></section>`;
      } else if (mine?.status === 'pending') {
        status = `<section class="card">${head}<p>${esc(t('lobby_pending_title'))}</p>
          <button type="button" class="btn block" data-act="cancel-request" data-team="${attr(r.team.id)}" data-name="${attr(r.team.name)}">${esc(t('lobby_pending_cancel'))}</button></section>`;
      } else {
        status = `<section class="card"><form id="join-form" novalidate>${head}
          <label class="field"><span>${requiredLabel(t('join_name_label'))}</span><input name="name" maxlength="60" autocomplete="name" aria-required="true" value="${attr(c.name ?? S.user.name)}" required>
            <small>${esc(t('join_name_hint'))}</small></label>
          <label class="field"><span>${esc(t('join_number_label'))}</span><input name="number" inputmode="numeric" pattern="[0-9]*" maxlength="2" value="${attr(c.number ?? '')}">
            <small>${esc(t('join_number_hint'))}</small></label>
          ${c.error ? `<p class="error" role="alert">${esc(c.error)}</p>` : ''}
          <p class="note">${esc(t('join_ask_note'))}</p>
          <button class="btn primary block" ${c.joining ? 'disabled' : ''}>${esc(c.joining ? t('join_requesting') : t('join_ask'))}</button></form></section>`;
      }
    }
    return `${topBar({ title: t('join_title'), back: '#/', refresh: false })}
      <main class="page">
        <label class="field"><span>${requiredLabel(t('join_code_label'))}</span>
          <input id="code-input" class="code-input" aria-required="true" value="${attr(c.raw)}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="TRI-4827" aria-describedby="code-hint">
          <small id="code-hint">${esc(t('join_code_hint'))}</small></label>
        ${claim ? '' : requiredNote()}
        <div id="code-status" aria-live="polite">${status}</div>
        <p class="note">${esc(t('web_more_in_android'))}</p>
      </main>`;
  },

  /** #/pachanga/<CODE>: an open friendly from its WhatsApp link (0060). */
  async pachanga(route, token) {
    setClub(ROOTS_RED);
    const code = P.normalisePachanga(route.sub);
    if (!code) return PUI.pachangaPage({ code: '', match: null });
    const p = S.pach;
    if (p.code !== code) S.pach = { code, match: null, busy: false, fresh: false };
    if (S.pach.fresh) S.pach.fresh = false;
    else {
      const m = await S.backend.openMatchByCode(code);
      if (token !== S.token) return null;
      S.pach.match = m;
    }
    if (S.pach.match?.myStatus === 'pending') {
      S.pollTimer = setTimeout(() => { if (document.visibilityState === 'visible' && parseRoute().name === 'pachanga' && !S.pach.busy) render(); }, PACH_POLL_MS);
    }
    return PUI.pachangaPage({ code, match: S.pach.match, busy: S.pach.busy, ua: navigator.userAgent });
  },

  async agenda(route, token) {
    setClub(ROOTS_RED);
    const list = await S.backend.agenda(S.user.id);
    if (token !== S.token) return null;
    const filter = route.params.get('team');
    const items = [];
    for (const g of list) {
      if (filter && g.team.id !== filter) continue;
      const now = nowIn(g.team);
      for (const d of g.days) items.push({ d, g, now });
    }
    items.sort((a, b) => R.byDateTime(a.d, b.d));
    const today = zoned(new Date(), list[0]?.team.timezone ?? 'Europe/Madrid').date;
    let lastDate = '', html = '';
    for (const { d, g, now } of items) {
      if (d.date !== lastDate) {
        const rel = relativeDay(d.date, today);
        const label = rel === 'today' ? t('agenda_today', shortDate(d.date)) : rel === 'tomorrow' ? t('agenda_tomorrow', shortDate(d.date)) : longDate(d.date);
        html += `<h2 class="label day-head">${esc(label)}</h2>`;
        lastDate = d.date;
      }
      html += dayCard(d, { teamId: g.team.id, reply: g.replies[d.id], calledUp: g.calledUp.has(d.id), now, playerId: g.playerId, frozen: g.frozen, team: g.team });
    }
    const chips = list.length > 1 ? `<div class="chips" role="group">
        <a class="chip ${filter ? '' : 'on'}" href="#/agenda" ${filter ? '' : 'aria-current="true"'}>${esc(t('agenda_all'))}</a>
        ${list.map((g) => `<a class="chip ${filter === g.team.id ? 'on' : ''}" href="#/agenda?team=${attr(g.team.id)}">${esc(g.team.name)}</a>`).join('')}</div>` : '';
    return `${topBar({ title: t('agenda_title'), back: '#/' })}<main class="page">${chips}
      ${html || empty(filter ? t('agenda_empty') : t('agenda_empty'))}</main>`;
  },

  async numbers(route, token) {
    setClub(ROOTS_RED);
    const list = await S.backend.myNumbers(S.user.id);
    if (token !== S.token) return null;
    // «Tarjetas y sanciones» (0059) per team, best effort: a project without it (or offline) just shows no line.
    const cardStates = await Promise.all(list.map((x) => (x.playerId
      ? S.backend.cardBoard({ teamId: x.team.id, seasonId: x.seasonId ?? null }).then((b) => C.myStatus(b, x.playerId)).catch(() => null) : null)));
    if (token !== S.token) return null;
    const cardsBlock = cardStates.some(Boolean) ? `<h2 class="label">${esc(t('cards_tab'))}</h2><section class="card my-cards-card">${list.map((x, i) => (cardStates[i]
      ? `<div class="my-cards-team">${list.length > 1 ? `<b>${esc(x.team.name)}</b>` : ''}${CUI.myCardsLine(cardStates[i])}</div>` : '')).join('')}</section>` : '';
    if (!list.length) return `${topBar({ title: t('my_numbers_title'), back: '#/' })}<main class="page">${empty(t('my_numbers_empty'))}</main>`;
    const tot = sumNumbers(list.map((x) => x.totals));
    const tiles = (n) => `<div class="stats">
      <div class="stat"><b>${n.matches}</b><span>${esc(t('my_numbers_matches'))}</span></div>
      <div class="stat"><b>${n.goals}</b><span>${esc(t('my_numbers_goals'))}</span></div>
      <div class="stat"><b>${n.assists}</b><span>${esc(t('my_numbers_assists'))}</span></div>
      <div class="stat"><b>${n.clean}</b><span>${esc(t('my_numbers_clean'))}</span></div></div>`;
    return `${topBar({ title: t('my_numbers_title'), back: '#/' })}<main class="page">
      <p class="muted">${esc(t('my_numbers_hint'))}</p>
      <h2 class="label">${esc(t('my_numbers_tab_all'))}</h2>${tiles(tot)}
      ${list.length > 1 ? `<h2 class="label">${esc(t('my_numbers_tab_team'))}</h2>${list.map((x) => `<section class="card team-numbers">
        <div class="found">${shield(x.team, 32)}<b>${esc(x.team.name)}</b></div>${tiles(x.totals)}</section>`).join('')}` : ''}
      ${cardsBlock}
      <p class="note">${esc(t('my_numbers_note'))}</p></main>`;
  },

  async me() {
    setClub(ROOTS_RED);
    const theme = store.get('theme') ?? 'auto';
    if (parseRoute().sub === 'delete') return deletePage();
    return `${topBar({ title: t('my_account_title'), back: '#/', refresh: false })}<main class="page">
      <section class="card"><p class="label">${esc(t('my_account_account'))}</p><p><b>${esc(S.user.name)}</b></p>
        ${S.user.email ? `<p class="muted">${esc(t('web_signed_in_as', S.user.email))}</p>` : ''}</section>
      <section class="card"><p class="label">${esc(t('settings_language'))}</p><div class="segs">${langButtons()}</div></section>
      <section class="card"><p class="label">${esc(t('settings_theme'))}</p><div class="segs">
        ${['auto', 'light', 'dark'].map((m) => `<button type="button" class="seg ${theme === m ? 'on' : ''}" data-act="theme" data-theme="${m}" aria-pressed="${theme === m}">${esc(t(`theme_${m}`))}</button>`).join('')}
      </div></section>
      <button type="button" class="btn block" data-act="signout">${esc(t('sign_out'))}</button>
      ${S.android ? `<section class="card">${isIos() ? '' : `<p class="label">${esc(t('web_android_title'))}</p>`}${androidBlock()}</section>` : ''}
      <a class="danger-link" href="#/me/delete"><b>${esc(t('delete_account_title'))}</b><small>${esc(t('delete_account_hint'))}</small></a>
      <p class="note web-version">${esc(t('web_version', WEB_VERSION))}</p>
    </main>`;
  },

  // ---- Refereeing: «Mis partidos a pitar» and the report (acta) ----

  async ref(route, token) {
    setClub(ROOTS_RED);
    if (route.sub) return actaPage(route.sub, token);
    const [leagues, fixtures] = await Promise.all([S.backend.refereeLeagues(), S.backend.refereeFixtures()]);
    if (token !== S.token) return null;
    const pick = route.params.get('league');
    const leagueId = leagues.some((l) => l.leagueId === pick) ? pick : null;
    const today = zoned(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid').date;
    return `${topBar({ title: t('referee_home_title'), back: '#/' })}<main class="page ref-page">${RUI.refereeList({ leagues, fixtures, today, leagueId })}</main>`;
  },

  // ---- Team space ----

  async team_home(route, token) {
    const ctx = await teamCtx(route.teamId);
    if (!ctx) return null;
    setClub(ctx.team.colour);
    const [data, account, votes, asks] = await Promise.all([S.backend.days(ctx), S.backend.myAccount(ctx).catch(() => null),
      S.backend.votes(ctx).catch(() => []), S.backend.leagueAsks(ctx).catch(() => [])]);
    if (token !== S.token) return null;
    const voting = V.pending(votes, V.asksFor(asks, ctx.team.id));
    const now = nowIn(ctx.team), today = now.slice(0, 10);
    const base = { teamId: ctx.team.id, now, playerId: ctx.playerId, frozen: ctx.frozen, us: ctx.team };
    const card = (d) => dayCard(d, { ...base, reply: data.replies[d.id], calledUp: data.calledUp.has(d.id) });
    const opts = { replies: data.replies, calledUp: data.calledUp, today, now, reminderWeekday: ctx.team.reminderWeekday };
    const todo = ctx.playerId && !ctx.frozen ? R.toAnswer(data.days, opts) : [];
    const answered = ctx.playerId && !ctx.frozen ? R.answeredOpen(data.days, opts) : [];
    const shownIds = new Set([...todo, ...answered].map((d) => d.id));
    const coming = R.upcoming(data.days, today).filter((d) => !shownIds.has(d.id));
    const showAll = route.params.get('all') === '1';
    // RowMapping.nextMatch: the next scheduled match from today on.
    const next = R.upcoming(data.days, today).find((d) => d.kind !== 'training' && d.status === 'scheduled') ?? null;
    const owed = account?.totalOwed > 0 ? `<a class="owed" href="#/t/${attr(ctx.team.id)}/money"><span>${esc(t('home_owed_title', formatMoney(account.totalOwed, ctx.team.currency, lang())))}</span><b>${esc(t('home_owed_open'))}</b></a>` : '';
    const nextCard = next ? `<a class="match" href="#/t/${attr(ctx.team.id)}/day/${attr(next.id)}">
        <span class="tag">${esc(kindLabel(next.kind))}${next.matchday ? ` · ${esc(t('match_matchday', next.matchday))}` : ''}</span>
        ${vsCrests(next, ctx.team, 44)}
        <span class="h">${esc(versus(next, ctx.team))}</span>
        <span class="when">${esc(longDate(next.date))}${next.startsAt ? ` · ${esc(timeLine(next))}` : ''}</span>
        ${ctx.playerId && next.callupConfirmed ? `<span class="called">${esc(data.calledUp.has(next.id) ? t('home_called_up') : t('home_not_called_up'))}</span>` : ''}
      </a>` : '';
    const rest = showAll ? coming : coming.slice(0, 4);
    return teamShell(ctx, 'home', `
      ${!ctx.playerId ? `<p class="banner soft">${esc(t('web_no_player'))}</p>` : ''}
      ${manageRow(ctx)}
      ${owed}
      ${VUI.homeTodo(ctx.team.id, voting)}
      ${next ? `<h2 class="label">${esc(t('home_next_match'))}</h2>${nextCard}` : ''}
      ${todo.length ? `<h2 class="label">${esc(t('home_to_answer'))}</h2><div class="days">${todo.map(card).join('')}</div>` : ''}
      ${answered.length ? `<h2 class="label">${esc(t('home_your_replies'))}</h2><div class="days">${answered.map(card).join('')}</div>` : ''}
      <h2 class="label">${esc(t('home_coming_days'))}</h2>
      ${rest.length ? `<div class="days">${rest.map(card).join('')}</div>` : empty(t('home_nothing_coming'))}
      ${coming.length > 4 ? `<a class="link" href="#/t/${attr(ctx.team.id)}${showAll ? '' : '?all=1'}">${esc(showAll ? t('home_see_less') : t('home_see_more', coming.length - 4))}</a>` : ''}
      ${VUI.votesRow(ctx.team.id, voting)}`);
  },

  /** «Votaciones»: the team's and its club's votes, then «De la liga» for whoever speaks for the team (0057). */
  async team_votes(route, token) {
    const ctx = await teamCtx(route.teamId);
    if (!ctx) return null;
    setClub(ctx.team.colour);
    const [votes, asks] = await Promise.all([S.backend.votes(ctx), S.backend.leagueAsks(ctx)]);
    if (token !== S.token) return null;
    const st = S.votes;
    if (st.teamId !== ctx.team.id) { st.teamId = ctx.team.id; st.editing = new Set(); }
    st.list = V.sortVotes(votes);
    st.asks = V.asksFor(asks, ctx.team.id);
    return teamShell(ctx, 'home', `<button type="button" class="back-link" data-act="back" data-team="${attr(ctx.team.id)}">${ICON.back}<span>${esc(t('web_back'))}</span></button>
      ${VUI.votesBody({ votes: st.list, asks: st.asks, editing: st.editing, busy: st.busy })}`);
  },

  async team_calendar(route, token) {
    const ctx = await teamCtx(route.teamId);
    if (!ctx) return null;
    setClub(ctx.team.colour);
    const data = await S.backend.days(ctx);
    if (token !== S.token) return null;
    const now = nowIn(ctx.team), today = now.slice(0, 10);
    let month = '', html = '';
    const next = R.upcoming(data.days, today)[0]?.id;
    for (const d of data.days) {
      const m = formatDate(d.date, lang(), { weekday: false, month: 'long', year: true }).replace(/^\d+\s*(de\s)?/, '');
      if (m !== month) { html += `<h2 class="label day-head">${esc(m)}</h2>`; month = m; }
      html += `<div class="${d.id === next ? 'is-next' : ''}${d.date < today ? ' past' : ''}">${d.id === next ? `<span class="next-flag">${esc(t('calendar_next'))}</span>` : ''}
        ${dayCard(d, { teamId: ctx.team.id, reply: data.replies[d.id], calledUp: data.calledUp.has(d.id), now, playerId: ctx.playerId, frozen: ctx.frozen, withButtons: false, us: ctx.team })}</div>`;
    }
    return teamShell(ctx, 'calendar', html || empty(t('calendar_empty')));
  },

  async team_day(route, token) {
    const ctx = await teamCtx(route.teamId);
    if (!ctx) return null;
    setClub(ctx.team.colour);
    const det = await S.backend.dayDetail(ctx, route.dayId);
    if (token !== S.token) return null;
    if (!det?.day) return teamShell(ctx, 'calendar', empty(t('match_not_found')));
    const d = det.day, now = nowIn(ctx.team);
    const myReply = ctx.playerId ? det.replies[ctx.playerId] ?? null : null;
    const calledUp = det.callupIds.includes(ctx.playerId);
    const st = R.replyState(d, { now, playerId: ctx.playerId, calledUp, frozen: ctx.frozen });
    const place = where(d, ctx.team);
    const maps = mapsUrl(place);
    const kit = d.kitId ? ctx.kits.get(d.kitId) : null;
    const people = R.expected(d, det.players, det.callupIds, det.replies);
    const { counts, rows } = R.replyCounts(people, det.replies);
    const manage = await MDUI.dayButtons(ctx, d);
    if (token !== S.token) return null;
    const rowsHtml = rows.map((r) => `<li class="p ${r.state}"><span class="num">${r.player.shirtNumber ?? ''}</span>
        <span class="name">${esc(r.player.displayName)}</span>${replyPill(r.reply)}</li>`).join('');
    return teamShell(ctx, d.date < now.slice(0, 10) ? 'calendar' : 'home', `
      <button type="button" class="back-link" data-act="back" data-team="${attr(ctx.team.id)}">${ICON.back}<span>${esc(t('web_back'))}</span></button>
      ${manage}
      <section class="match static">
        <span class="tag">${esc(kindLabel(d.kind))}${d.matchday ? ` · ${esc(t('match_matchday', d.matchday))}` : ''}</span>
        ${vsCrests(d, ctx.team, 44)}
        <h2 class="h">${esc(versus(d, ctx.team))}</h2>
        <span class="when">${esc(longDate(d.date))}${d.startsAt ? ` · ${esc(timeLine(d))}` : ''}</span>
        ${statusTag(d) ? `<span>${statusTag(d)}${d.statusReason ? ` <small>${esc(d.statusReason)}</small>` : ''}</span>` : ''}
      </section>
      <section class="card facts">
        ${place.ground || place.address ? `<div class="fact">${ICON.pin}<div><small>${esc(t('place_ground'))}</small><b>${esc(place.ground || place.address)}</b>
          ${place.ground && place.address ? `<small>${esc(place.address)}</small>` : ''}
          ${maps ? `<a class="link" href="${attr(maps)}" target="_blank" rel="noopener">${esc(t('day_directions'))}</a>` : ''}</div></div>` : ''}
        ${kit ? `<div class="fact">${ICON.shirt}<div><small>${esc(t('match_kit'))}</small><b>${esc(kit)}</b></div></div>` : ''}
        ${d.replyBy ? `<div class="fact">${ICON.clock}<div><b>${esc(R.replyOpen(d, now) ? t('home_reply_by', shortDate(d.replyBy.slice(0, 10)), shortTime(d.replyBy.slice(11))) : t('home_reply_by_passed'))}</b></div></div>` : ''}
        ${d.notes ? `<div class="fact">${ICON.note}<div><b class="pre">${esc(d.notes)}</b></div></div>` : ''}
      </section>
      ${st.show ? `<section class="card"><p class="label">${esc(t('match_your_reply'))}</p>
        ${d.kind !== 'training' && d.callupConfirmed ? `<p class="muted">${esc(calledUp ? t('home_called_up') : t('home_not_called_up'))}</p>` : ''}
        ${replyButtons(d, ctx.team.id, myReply, st.open)}
        ${myReply ? `<p class="current">${replyPill(myReply)}</p>` : ''}
        ${st.open ? '' : `<p class="muted">${esc(t('reply_closed'))}</p>`}</section>`
        : (ctx.playerId && d.kind !== 'training' && d.callupConfirmed && !calledUp && d.status === 'scheduled' ? `<p class="muted">${esc(t('home_not_called_up'))}</p>` : '')}
      ${d.status !== 'cancelled' ? `<div class="counts" aria-label="${attr(t('web_replies_title'))}">
        <div class="count ok"><b>${counts.going}</b><span>${esc(t('counter_going'))}</span></div>
        <div class="count late"><b>${counts.late}</b><span>${esc(t('counter_late'))}</span></div>
        <div class="count no"><b>${counts.cant_go}</b><span>${esc(t('counter_cant_go'))}</span></div>
        <div class="count"><b>${counts.none}</b><span>${esc(t('counter_no_answer'))}</span></div></div>
      <h2 class="label">${esc(R.wholeSquad(d) ? t('match_squad_count', people.length) : t('match_callup'))}
        ${d.kind !== 'training' && !d.callupConfirmed ? `<span class="tag small">${esc(t('match_callup_draft'))}</span>` : ''}</h2>
      ${rows.length ? `<ul class="list">${rowsHtml}</ul>` : empty(t('match_callup_empty'))}` : ''}`);
  },

  async team_team(route, token) {
    const ctx = await teamCtx(route.teamId);
    if (!ctx) return null;
    setClub(ctx.team.colour);
    const tab = ['table', 'cards'].includes(route.params.get('tab')) ? route.params.get('tab') : 'squad';
    const segTab = (name, label) => `<a role="tab" class="seg ${tab === name ? 'on' : ''}" aria-selected="${tab === name}" href="#/t/${attr(ctx.team.id)}/team${name === 'squad' ? '' : `?tab=${name}`}">${esc(label)}</a>`;
    const seg = `<div class="segs" role="tablist">${segTab('squad', t('nav_squad'))}${segTab('table', t('table_title'))}${segTab('cards', t('cards_tab'))}</div>`;
    if (tab === 'cards') {
      // «Tarjetas» (0059), read only: the team's shared league when it has one, else its own league matches.
      const [raw, players] = await Promise.all([
        S.backend.cardBoard({ teamId: ctx.team.id, seasonId: ctx.seasonId }),
        S.backend.players(ctx).catch(() => []),
      ]);
      if (token !== S.token) return null;
      // Own players by nickname as everywhere else (owner review 2026-12-10).
      const board = C.withNames(raw, players);
      return teamShell(ctx, 'team', seg + CUI.cardsBody(board, { myPlayerId: ctx.playerId }));
    }
    if (tab === 'squad') {
      const players = await S.backend.players(ctx);
      if (token !== S.token) return null;
      const groups = squadByLine(players);
      const lineName = (l) => (l ? t(`pos_${l}`) : t('squad_players'));
      const body = groups.length ? groups.map((g) => `<h2 class="label">${esc(lineName(g.line))} · ${g.players.length}</h2><ul class="list">
        ${g.players.map((p) => `<li class="p${p.id === ctx.playerId ? ' me' : ''}"><span class="num">${p.shirtNumber ?? ''}</span><span class="name">${esc(p.displayName)}${p.isCaptain ? ' <span class="cap" title="C">C</span>' : ''}</span>
          ${p.injured ? '<span class="pill cant_go" aria-label="injured">✚</span>' : ''}</li>`).join('')}</ul>`).join('') : empty(t('squad_empty_body'));
      return teamShell(ctx, 'team', seg + body);
    }
    const rows = await S.backend.standings(ctx);
    if (token !== S.token) return null;
    const table = rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th scope="col">#</th><th scope="col" class="team-col"></th>
        ${['table_played', 'table_won', 'table_drawn', 'table_lost', 'table_goal_diff', 'table_points'].map((k) => `<th scope="col">${esc(t(k))}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr class="${r.us ? 'us' : ''}"><td>${r.pos}</td><th scope="row" class="team-col"><span class="team-cell">${r.us ? shield({ ...ctx.team, crestPath: r.crestPath ?? ctx.team.crestPath }, 22) : rivalShield(r.name, r.crestPath, 22)}<span>${esc(r.us ? ctx.team.name : r.name)}</span></span></th>
        <td>${r.played}</td><td>${r.won}</td><td>${r.drawn}</td><td>${r.lost}</td><td>${r.gd > 0 ? '+' : ''}${r.gd}</td><td><b>${r.points}</b></td></tr>`).join('')}</tbody></table></div>
      <p class="note">${esc(t('table_hint'))}</p>` : empty(t('table_empty'));
    return teamShell(ctx, 'team', seg + table);
  },

  /** «Gestión» (managers only): its menu and sections (manage-menu.js): Miembros, Plantilla, Invitar in manage-members-ui.js; Multas, Tesorería in manage-money-ui.js. */
  async team_manage(route, token) {
    const ctx = await teamCtx(route.teamId);
    if (!ctx) return null;
    setClub(ctx.team.colour);
    const body = await managePage({ route, token, ctx, badges: MGUI.badges });
    return body == null || token !== S.token ? null : teamShell(ctx, 'manage', body);
  },
  // Gestión › Calendario, Convocatorias, Pasar lista and the day's own buttons (manage-days-ui.js).
  team_mdays: (route, token) => MDUI.listPage(route, token),
  team_dayedit: (route, token) => MDUI.dayEditPage(route, token),
  team_callup: (route, token) => MDUI.callupPage(route, token),
  team_attendance: (route, token) => MDUI.attendancePage(route, token),

  async team_money(route, token) {
    const ctx = await teamCtx(route.teamId);
    if (!ctx) return null;
    setClub(ctx.team.colour);
    const acc = await S.backend.myAccount(ctx);
    if (token !== S.token) return null;
    const money = (c) => formatMoney(c, ctx.team.currency, lang());
    const item = (i) => `<li class="item"><div><b>${esc(i.concept || t(i.kind === 'fine' ? 'web_kind_fine' : 'web_kind_fee'))}</b>
        <small><span class="tag small">${esc(t(i.kind === 'fine' ? 'web_kind_fine' : 'web_kind_fee'))}</span>
        ${esc(i.paidOn ? t('account_paid_on', shortDate(i.paidOn)) : i.hasDueDate ? t('account_due_on', shortDate(i.date)) : shortDate(i.date))}</small>
        ${i.partPaid ? `<small>${esc(t('account_part_paid', money(i.paidAmount), money(i.amount)))}</small>` : ''}</div>
        <b class="amount ${i.paidOn ? 'paid' : ''}">${esc(money(i.paidOn ? i.amount : i.remaining))}</b></li>`;
    const body = `<h2 class="h page-title">${esc(t('account_title'))}</h2>
      ${acc.totalOwed > 0 ? `<section class="owe-card"><small>${esc(t('account_you_owe'))}</small><b>${esc(money(acc.totalOwed))}</b><p>${esc(t('account_how_to_pay'))}</p></section>` : ''}
      ${acc.credit > 0 ? `<section class="card credit"><b>${esc(t('account_credit'))} · ${esc(money(acc.credit))}</b><small>${esc(t('account_credit_hint'))}</small></section>` : ''}
      ${acc.owed.length ? `<h2 class="label">${esc(t('account_you_owe'))}</h2><ul class="items">${acc.owed.map(item).join('')}</ul>` : ''}
      ${acc.paid.length ? `<h2 class="label">${esc(t('web_paid_title'))}</h2><ul class="items">${acc.paid.map(item).join('')}</ul>` : ''}
      ${!acc.owed.length && !acc.paid.length ? empty(t('account_nothing')) : ''}`;
    return teamShell(ctx, 'money', body);
  },
};

function deletePage() {
  const word = t('delete_account_word');
  const d = S.del;
  return `${topBar({ title: t('delete_account_title'), back: '#/me', refresh: false })}<main class="page">
    <p><b>${esc(t('delete_account_intro'))}</b></p>
    <section class="card"><p class="label">${esc(t('delete_account_goes_label'))}</p><ul class="bullets">
      ${[1, 2, 3, 4].map((n) => `<li>${esc(t(`delete_account_goes_${n}`))}</li>`).join('')}</ul></section>
    <section class="card"><p class="label">${esc(t('delete_account_stays_label'))}</p><ul class="bullets">
      <li>${esc(t('delete_account_stays_1'))}</li><li>${esc(t('delete_account_stays_2'))}</li></ul></section>
    <p class="note">${esc(t('delete_account_admin_note'))}</p>
    <section class="card"><p class="label">${esc(t('delete_account_confirm_label'))}</p><p>${esc(t('delete_account_type_word', word))}</p>
      <label class="field"><span class="sr-only">${esc(t('delete_account_field', word))}</span>
        <input id="delete-word" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${attr(t('delete_account_field', word))}" value="${attr(d.typed)}"></label>
      ${d.error ? `<p class="error" role="alert">${esc(d.error)}</p>` : ''}
      <button type="button" class="btn danger block" id="delete-go" data-act="delete" ${d.busy || d.typed.trim().toUpperCase() !== word.toUpperCase() ? 'disabled' : ''}>
        ${esc(d.busy ? t('delete_account_deleting') : t('delete_account_action'))}</button></section>
  </main>`;
}

// ---------- The referee's report (acta) ----------

/** Loads one fixture's report (the head comes from my fixtures); null = not mine (any more). */
async function loadActa(fixtureId, withHeader = true) {
  const fixture = withHeader || S.acta?.fixture?.id !== fixtureId
    ? (await S.backend.refereeFixtures()).find((f) => f.id === fixtureId) ?? null : S.acta.fixture;
  if (!fixture) return null;
  const data = await S.backend.report(fixtureId);
  if (!data) return null;
  const keep = S.acta?.fixture?.id === fixtureId ? S.acta : null;
  return { fixture, ...data, failed: keep?.failed ?? null, stale: false, sanctioned: keep?.sanctioned ?? [] };
}

const actaShell = (body) => `${topBar({ title: t('report_title'), back: '#/ref' })}<main class="page acta">${body}</main>`;

async function actaPage(fixtureId, token) {
  // fixture_sanctioned once per acta load (best effort: nobody flagged when it fails or 0059 is missing).
  const [a, sanctioned] = await Promise.all([loadActa(fixtureId, true), S.backend.fixtureSanctioned(fixtureId).catch(() => [])]);
  if (token !== S.token) return null;
  if (a) a.sanctioned = sanctioned;
  S.acta = a;
  if (!a) return actaShell(empty(t('web_ref_gone')));
  startActaTimers(fixtureId, token);
  return actaShell(RUI.actaBody(a));
}

const onActa = (fixtureId) => parseRoute().name === 'ref' && parseRoute().sub === fixtureId && S.acta?.fixture?.id === fixtureId;

/** The clock and the 2-minute countdowns tick every second; the report is read again every REPORT_POLL_MS. */
function startActaTimers(fixtureId, token) {
  clearInterval(S.tick);
  let since = 0;
  S.tick = setInterval(() => {
    if (token !== S.token || !onActa(fixtureId)) { clearInterval(S.tick); return; }
    const a = S.acta, now = Date.now();
    const clock = document.getElementById('acta-clock');
    if (clock) clock.textContent = RUI.clockNow(a.report, now);
    const fs = document.getElementById('acta-futsal');
    if (fs) fs.innerHTML = RUI.futsalStatus(a, RF.abilities(a, now), now);
    since += 1000;
    if (since >= REPORT_POLL_MS && document.visibilityState === 'visible' && !S.actaBusy && !document.querySelector('dialog[open]')) { since = 0; pollActa(fixtureId); }
  }, 1000);
}

async function pollActa(fixtureId) {
  try {
    const fresh = await loadActa(fixtureId, false);
    if (!onActa(fixtureId)) return;
    const before = JSON.stringify([S.acta.report, S.acta.events, S.acta.roster, S.acta.mvp, S.acta.stale]);
    if (!fresh) { S.acta = null; return render(); }
    S.acta = { ...fresh, failed: S.acta.failed };
    if (JSON.stringify([fresh.report, fresh.events, fresh.roster, fresh.mvp, false]) !== before) redrawActa();
  } catch (e) {
    if (!onActa(fixtureId)) return;
    if (!S.acta.stale) { S.acta.stale = e?.kind === 'network'; redrawActa(); }
  }
}

/** Puts the current report on screen without a new route render (keeps the scroll). */
function redrawActa() {
  const main = root.querySelector('main.acta');
  if (main && S.acta) main.innerHTML = RUI.actaBody(S.acta);
}

const refusalText = (e) => t(RF.refusal(e?.detail) ?? (e?.kind === 'not_allowed' ? 'league_error_not_allowed' : 'backend_error_unknown'));

/**
 * One write of the report. Without connection nothing is queued: the screen says «Sin conexión, no se ha guardado»
 * with «Reintentar» (the same write again). A refusal is said once and the report is read again.
 */
async function actaWrite(action) {
  const id = S.acta?.fixture?.id;
  if (!id || S.actaBusy) return false;
  S.actaBusy = true;
  try {
    await action();
    if (S.acta) S.acta.failed = null;
    await refreshActa(id);
    return true;
  } catch (e) {
    if (e?.kind === 'network') { if (S.acta) S.acta.failed = action; redrawActa(); }
    else { toast(refusalText(e), 'error'); await refreshActa(id).catch(() => {}); }
    return false;
  } finally { S.actaBusy = false; }
}

async function refreshActa(fixtureId) {
  const fresh = await loadActa(fixtureId, false).catch((e) => { if (e?.kind === 'network') return undefined; throw e; });
  if (fresh === undefined) { if (S.acta) { S.acta.stale = true; redrawActa(); } return; }
  if (!onActa(fixtureId) && S.acta?.fixture?.id !== fixtureId) return;
  if (!fresh) { S.acta = null; return render(); }
  S.acta = { ...fresh, failed: S.acta?.failed ?? null };
  redrawActa();
}

async function onActaNext() {
  const a = S.acta;
  const ab = a && RF.abilities(a);
  if (!ab?.next) return;
  const step = ab.next;
  if (step.phase === 'final' && !confirm(t('web_ref_final_confirm'))) return;
  const ok = await actaWrite(() => S.backend.setReportPhase(a.fixture.id, step));
  // 0045: the referee's «Final» asks for the match MVP (skippable, can be picked later).
  if (ok && step.phase === 'final' && S.acta && !S.acta.mvp) mvpDialog();
}

function onActaTimeout(side) {
  const a = S.acta;
  if (!a || !RF.abilities(a).canCallTimeout(side)) return;
  const m = RF.clockMinute(a.report, Date.now());
  const draft = { side, kind: 'timeout', minute: m?.minute ?? null, added: m?.added ?? 0, person: null, assist: null };
  actaWrite(() => S.backend.addReportEvent(a.fixture.id, draft));
}

/** A bottom sheet whose form is rebuilt by [draw]; resolves when closed. */
function sheet(draw, wire) {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  document.body.append(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  const paint = () => { dlg.innerHTML = draw(); wire(dlg, paint, close); dlg.querySelector('[data-close]')?.addEventListener('click', close); };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  paint();
  dlg.showModal();
  return dlg;
}

/** «Apuntar en el acta» / «Editar esta línea» (Android's ReportEventDialog and MatchReportViewModel.saveEvent). */
function eventDialog(kind, side, editing = null) {
  const a = S.acta;
  if (!a || !RF.abilities(a).canWriteLines) return;
  const clock = RF.clockMinute(a.report, Date.now());
  const d = {
    kind, side, editing, busy: false, error: '', badMinute: false,
    person: editing ? RUI.rosterKey(editing.person) : '', assist: editing ? RUI.rosterKey(editing.assist) : '',
    minute: editing ? RF.formatMinute(editing.minute, editing.added) : clock ? RF.formatMinute(clock.minute, clock.added) : '',
  };
  sheet(() => RUI.eventForm(a, d), (dlg, paint, close) => {
    const form = dlg.querySelector('form');
    const keep = () => { d.minute = form.minute.value; };
    dlg.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { keep(); d.kind = b.dataset.kind; d.error = ''; d.badMinute = false; if (d.kind !== 'goal') d.assist = ''; paint(); }));
    dlg.querySelectorAll('[data-side]').forEach((b) => b.addEventListener('click', () => {
      keep(); if (d.side !== b.dataset.side) { d.side = b.dataset.side; d.person = ''; d.assist = ''; } d.error = ''; paint();
    }));
    form.addEventListener('change', (e) => {
      if (e.target.name === 'person') { keep(); d.person = e.target.value; if (d.assist === d.person) d.assist = ''; paint(); }
      if (e.target.name === 'assist') d.assist = e.target.value;
    });
    dlg.querySelector('[data-remove]')?.addEventListener('click', async () => {
      if (!confirm(t('report_edit_remove_confirm'))) return;
      close();
      actaWrite(() => S.backend.deleteReportEvent(editing.id));
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (d.busy) return;
      keep();
      const minute = RF.parseMinute(d.minute);
      if (!minute) { d.badMinute = true; d.error = ''; return paint(); }
      const people = a.roster.filter((p) => p.side === d.side);
      const person = d.kind === 'timeout' ? null : people.find((p) => RUI.rosterKey(p) === d.person) ?? null;
      const assist = d.kind === 'goal' ? people.find((p) => RUI.rosterKey(p) === d.assist) ?? null : null;
      // 0047: a yellow to a player already booked in this report is his second yellow.
      const kind2 = RF.cardKind(d.kind, person, a.events, editing?.id ?? null);
      const draft = { side: d.side, kind: kind2, minute: minute.minute, added: minute.added, person, assist };
      const p = a.report.periods ?? RF.DEFAULT_PERIODS;
      const timeoutGone = kind2 === 'timeout' && !RF.timeoutLeft(a.events, d.side, RF.halfOfMinute(minute.minute ?? 0, p), a.report.timeouts, p, a.report.secondHalfAt, editing?.id ?? null);
      const bad = RF.checkEvent(draft, a.fixture.home.id, a.fixture.away.id, a.roster, a.report.gameFormat === '5');
      if (bad || timeoutGone) { d.badMinute = false; d.error = t(bad ? 'league_error_bad_event' : 'league_error_timeouts_used_up'); return paint(); }
      d.busy = true; d.error = ''; d.badMinute = false; paint();
      try {
        if (editing) await S.backend.updateReportEvent(editing.id, draft); else await S.backend.addReportEvent(a.fixture.id, draft);
        close();
        if (S.acta) S.acta.failed = null;
        await refreshActa(a.fixture.id);
      } catch (err) {
        d.busy = false;
        d.error = err?.kind === 'network' ? t('web_ref_offline') : refusalText(err);
        paint();
      }
    });
  });
}

/** «Elige el MVP del partido» (0045): both rosters; «Ahora no» leaves it for later. */
function mvpDialog() {
  const a = S.acta;
  if (!a) return;
  const d = { picked: a.mvp?.id ? `${a.mvp.kind}:${a.mvp.id}` : '', busy: false, error: '' };
  sheet(() => RUI.mvpForm(a, d), (dlg, paint, close) => {
    const form = dlg.querySelector('form');
    form.addEventListener('change', (e) => { if (e.target.name === 'mvp') d.picked = e.target.value; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (d.busy) return;
      const person = a.roster.find((p) => RUI.rosterKey(p) === d.picked) ?? null;
      d.busy = true; d.error = ''; paint();
      try {
        await S.backend.setReportMvp(a.fixture.id, person);
        close();
        await refreshActa(a.fixture.id);
      } catch (err) {
        d.busy = false;
        d.error = err?.kind === 'network' ? t('web_ref_offline') : refusalText(err);
        paint();
      }
    });
  });
}

/** «Añadir invitado» (Android's GuestDialog + MatchReportViewModel.saveGuest); only while the side is under the max. */
function guestDialog(side) {
  const a = S.acta;
  if (!a || RF.abilities(a).guestBlock(side)) return;
  const d = { side, name: '', number: '', busy: false, error: '', offline: false };
  sheet(() => RUI.guestForm(a, d), (dlg, paint) => {
    const form = dlg.querySelector('form');
    const keep = () => { d.name = form.gname.value; d.number = form.number.value; };
    form.addEventListener('input', () => { keep(); dlg.querySelector('[data-save]').disabled = d.busy || !d.name.trim(); });
    form.number.addEventListener('input', () => { form.number.value = form.number.value.replace(/\D/g, '').slice(0, 2); d.number = form.number.value; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (d.busy) return;
      keep();
      const guest = RF.checkGuest(d.name, d.number);
      if (!guest) { d.error = t('league_error_bad_guest'); d.offline = false; return paint(); }
      d.busy = true; d.error = ''; paint();
      try {
        await S.backend.addGuest(a.fixture.id, side, guest.name, guest.number);
        dlg.close(); dlg.remove();
        if (S.acta) S.acta.failed = null;
        await refreshActa(a.fixture.id);
      } catch (err) {
        d.busy = false;
        // Without connection nothing is saved: the sheet keeps what was typed and «Añadir» tries again.
        d.offline = err?.kind === 'network';
        d.error = d.offline ? t('web_ref_offline') : refusalText(err);
        paint();
      }
    });
    if (!d.busy) setTimeout(() => form.gname.focus(), 0);
  });
}

/** «Quitar» a guest: asks first (his goals and cards go with him), then delete_league_match_guest. */
function onGuestDelete(guestId) {
  const a = S.acta;
  const g = a?.roster.find((p) => p.kind === 'guest' && p.id === guestId);
  if (!g || !RF.abilities(a).editing) return;
  if (!confirm(t('report_guest_delete_confirm', g.name))) return;
  actaWrite(() => S.backend.deleteGuest(guestId));
}

// ---------- Reply dialog ----------

function replyDialog(type, day, current) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'sheet';
    const late = type === 'late';
    const startValue = shortTime(current?.arrivalTime ?? (day?.kind === 'training' ? day?.startsAt : day?.meetAt ?? day?.startsAt) ?? '');
    dlg.innerHTML = `<form method="dialog" novalidate>
      <h2 class="h">${esc(late ? t('dialog_late_title') : t('dialog_cant_go_title'))}</h2>
      ${late ? `<label class="field"><span>${requiredLabel(t('web_time_label'))}</span><input type="time" name="time" value="${attr(startValue)}" required></label>`
        : `<div class="chips">${['reply_notif_reason_injury', 'reply_notif_reason_work', 'reply_notif_reason_other'].map((k) => `<button type="button" class="chip" data-reason="${attr(t(k))}">${esc(t(k))}</button>`).join('')}</div>
           <label class="field"><span>${requiredLabel(t('dialog_reason_hint'))}</span><textarea name="reason" rows="2" maxlength="200" aria-required="true" placeholder="${attr(t('dialog_reason_hint'))}">${esc(current?.type === 'cant_go' ? current.reason : '')}</textarea></label>`}
      ${requiredNote()}
      <p class="error" role="alert" hidden></p>
      <div class="row end"><button type="button" class="btn" value="cancel" data-close>${esc(t('dialog_cancel'))}</button>
        <button class="btn primary" value="send">${esc(t('dialog_send'))}</button></div></form>`;
    document.body.append(dlg);
    const form = dlg.querySelector('form'), err = dlg.querySelector('.error');
    const done = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    dlg.querySelector('[data-close]').addEventListener('click', () => done(null));
    dlg.querySelectorAll('[data-reason]').forEach((b) => b.addEventListener('click', () => { form.reason.value = b.dataset.reason; form.reason.focus(); }));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const time = late ? timeText(form.time.value) : null;
      const reason = late ? '' : form.reason.value;
      const v = R.validateReply(type, time, reason);
      if (!v.ok) { err.hidden = false; err.textContent = v.error === 'time' ? t('web_time_error') : t('manage_error_reason'); return; }
      done(v.row);
    });
    dlg.showModal();
    (late ? form.time : form.reason).focus();
  });
}

async function onReply(btn) {
  const { team: teamId, day: dayId, type } = btn.dataset;
  const ctx = S.ctx.get(teamId) ?? await teamCtx(teamId);
  if (!ctx?.playerId) return;
  const data = await S.backend.days(ctx);
  const day = data.days.find((d) => d.id === dayId) ?? (await S.backend.dayDetail(ctx, dayId))?.day;
  if (!day || !R.replyOpen(day, nowIn(ctx.team))) { toast(t('reply_closed')); return render(); }
  const current = data.replies[dayId];
  let row;
  if (type === 'going') row = R.validateReply('going').row;
  else row = await replyDialog(type, day, current);
  if (!row) return;
  btn.closest('.rbtns')?.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  try {
    await S.backend.reply(teamId, dayId, ctx.playerId, row);
    toast(t('web_reply_saved'), 'ok');
  } catch (e) {
    toast(e?.kind === 'network' ? t('backend_error_network') : t('reply_not_saved'), 'error');
  }
  render();
}

// ---------- Votaciones ----------

const voteRefusal = (e) => (e?.kind === 'network' ? t('backend_error_network') : t(V.refusal(e?.detail) ?? (e?.kind === 'not_allowed' ? 'vote_error_not_allowed' : 'backend_error_unknown')));

/** One vote write: buttons off meanwhile, a toast, then the list read again (keeps the scroll). */
async function votesWrite(action, okText) {
  if (S.votes.busy) return;
  S.votes.busy = true;
  root.querySelectorAll('[data-act="vote-cast"], [data-act="league-vote"], .poll-form button').forEach((b) => { b.disabled = true; });
  try {
    await action();
    toast(okText, 'ok');
    return true;
  } catch (e) {
    toast(voteRefusal(e), 'error');
    return false;
  } finally {
    S.votes.busy = false;
    await render();
  }
}

/** Tap an option: cast_vote (changed until it closes); tapping my current choice does nothing. */
function onVoteCast(el) {
  const v = S.votes.list.find((x) => x.id === el.dataset.vote);
  const choice = Number(el.dataset.choice);
  if (!v?.canVote || v.myChoice === choice) return;
  votesWrite(() => S.backend.castVote(v.id, choice), t('web_vote_saved'));
}

/** A league vote is secret and final: confirm «¿Votar «A favor» por CD Roots?» first. */
function onLeagueVote(el) {
  const a = S.votes.asks.find((x) => x.id === el.dataset.vote && x.leagueTeamId === el.dataset.lt);
  const choice = Number(el.dataset.choice);
  if (!a?.isOpen || a.answered) return;
  if (!confirm(t('league_vote_confirm', t(V.LEAGUE_CHOICE_KEYS[choice]), a.leagueTeamName))) return;
  votesWrite(() => S.backend.castLeagueVote(a.id, a.leagueTeamId, choice), t('web_vote_saved'));
}

function onPollSubmit(form) {
  const a = S.votes.asks.find((x) => x.id === form.dataset.poll && x.leagueTeamId === form.dataset.lt);
  if (!a?.isOpen) return;
  const picked = form.querySelector('input[name="can"]:checked');
  const err = form.querySelector('.error');
  const note = form.note.value.trim();
  if (!picked) { err.hidden = false; err.textContent = t('web_poll_pick'); return; }
  if (!V.noteOk(note)) return;
  votesWrite(async () => { await S.backend.answerPoll(a.id, a.leagueTeamId, picked.value === '1', note); S.votes.editing.delete(a.id); }, t('web_poll_saved'));
}

/** «Quién ha votado»: vote_voters() is only called when the server said I see names. */
async function onVoters(el) {
  const v = S.votes.list.find((x) => x.id === el.dataset.vote);
  if (!v?.seesNames) return;
  let rows;
  try { rows = await S.backend.voteVoters(v.id); } catch (e) { toast(voteRefusal(e), 'error'); return; }
  sheet(() => VUI.votersSheet(v, rows), () => {});
}

// ---------- Code screen ----------

let codeTimer = null;
function onCodeInput(input) {
  const raw = codeFromInput(input.value);
  S.code = { ...S.code, raw: input.value, result: null, error: '' };
  const compact = compactCode(raw);
  clearTimeout(codeTimer);
  const status = document.getElementById('code-status');
  if (compact.length < CODE_LENGTH) { if (status) status.innerHTML = ''; return; }
  if (compact.length > CODE_LENGTH || !normaliseCode(compact)) {
    S.code.result = { kind: 'bad_format' };
    if (status) status.innerHTML = `<p class="error" role="alert">${esc(t('join_bad_format'))}</p>`;
    return;
  }
  S.code.fromLink = false;
  codeTimer = setTimeout(() => lookup(compact, true), 250);
}

/** Looks a complete code up (typed or from a join link); a league team code also loads the claim form. */
async function lookup(code, refocus = false) {
  S.code.searching = true;
  const status = document.getElementById('code-status');
  if (status) status.innerHTML = `<p class="muted" role="status">${esc(t('join_searching'))}</p>`;
  try {
    const r = await S.backend.lookupCode(code);
    if (r.kind === 'league_team' && !r.linked) {
      const adminTeams = await S.backend.myAdminTeams(S.user.id).catch(() => []);
      S.code.league = J.openClaim(r.name, S.user.name, adminTeams);
    }
    S.code.result = r;
  } catch (e) {
    S.code.result = null;
    toast(errorText(e), 'error');
  }
  S.code.searching = false;
  if (parseRoute().name !== 'code') return;
  await render();
  if (!refocus) return;
  const again = document.getElementById('code-input');
  if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
}

/** «Solicitar plaza», «Retirar solicitud», «Ya no puedo ir»: the RPC's answer is shown at once; a refusal reads the match again. */
async function onPachanga(act) {
  const p = S.pach;
  const m = p.match;
  if (!m || p.busy) return;
  if (act === 'pach-leave' && m.myStatus === 'in' && !confirm(t('web_pach_cant_go_confirm'))) return;
  if (act === 'pach-leave' && m.myStatus === 'reserve' && !confirm(t('web_pach_reserve_confirm'))) return;
  p.busy = true; p.fresh = true; // the busy state paints what is shown, without reading it again
  render();
  try {
    const next = act === 'pach-ask' ? await S.backend.requestOpenMatch(p.code) : await S.backend.leaveOpenMatch(m.id);
    if (S.pach !== p) return;
    p.match = next; p.fresh = true;
    if (act === 'pach-leave') toast(t('web_pach_left'), 'ok');
  } catch (e) {
    if (S.pach !== p) return;
    toast(pachangaErrorText(e), 'error');
  }
  p.busy = false;
  if (parseRoute().name === 'pachanga') render();
}

function pachangaErrorText(e) {
  return { open_match_not_found: t('web_pach_gone'), open_match_closed: t('web_pach_closed'), open_match_is_organizer: t('web_pach_organizer_note') }[e?.kind] ?? errorText(e);
}

/** After a code was redeemed: the lobby (or the space it opened) says what happened. */
function joined(found, result) {
  const o = J.outcome(found, result);
  S.code = { raw: '', result: null, searching: false, joining: false, error: '', fromLink: false };
  S.ctx.clear();
  S.notice = o.key ? { text: t(o.key, ...o.args) } : null;
  if (o.go !== '#/') toast(S.notice?.text ?? '', 'ok');
  go(o.go);
}

function redeemRefusal(e, found) {
  if (e?.kind === 'unknown_code') return S.code.fromLink ? t('web_link_dead') : t('join_not_found', found.code);
  if (e?.kind?.startsWith?.('handover_')) return t(`web_${e.kind}`);
  return errorText(e);
}

/** One button codes: coach, club staff, helper, referee, handover. */
async function onRedeem() {
  const r = S.code.result;
  if (!r || S.code.joining) return;
  S.code.joining = true; S.code.error = '';
  await render();
  try {
    joined(r, await S.backend.redeem(r));
  } catch (e) {
    S.code.joining = false;
    S.code.error = redeemRefusal(e, r);
    render();
  }
}

/**
 * The league team claim (claim_league_team), checked first like Android's LeagueClaimUi. A new team takes the
 * league team's name (the RPC's own default): it is the league's, not ours to edit.
 */
async function onLeagueClaim(form) {
  const r = S.code.result;
  if (!r || S.code.joining) return;
  const f = { ...S.code.league, contactName: form.contact.value, phone: form.phone.value, choice: form.choice?.value ?? S.code.league?.choice ?? null, tried: true };
  S.code.league = f;
  const problem = J.claimProblem(f);
  if (problem) { S.code.error = problem === 'team' ? '' : t('web_league_bad_contact'); return render(); }
  const linkTeamId = f.choice.startsWith('link:') ? f.choice.slice(5) : null;
  const team = f.adminTeams?.find((x) => x.id === linkTeamId);
  if (team?.hasDays && !confirm(t('web_league_link_days', team.name))) return;
  S.code.joining = true; S.code.error = '';
  await render();
  try {
    const res = await S.backend.redeem(r, { contactName: f.contactName, phone: J.normalisePhone(f.phone), linkTeamId, newTeamName: null });
    joined(r, { ...res, teamName: team?.name ?? r.name });
  } catch (e) {
    S.code.joining = false;
    S.code.error = redeemRefusal(e, r);
    render();
  }
}

async function onJoin(form) {
  const r = S.code.result;
  const name = form.name.value.trim();
  const num = parseShirtNumber(form.number.value);
  S.code.name = form.name.value; S.code.number = form.number.value;
  if (!name) { S.code.error = t('join_name_required'); return render(); }
  if (!num.ok) { S.code.error = t('web_number_error'); return render(); }
  S.code.joining = true; S.code.error = '';
  await render();
  try {
    await S.backend.joinTeam(r, name, num.value);
    joined(r, {});
  } catch (e) {
    S.code.joining = false;
    S.code.error = redeemRefusal(e, r);
    render();
  }
}

// ---------- Events ----------

MDUI.install(root, { S, teamCtx, teamShell, render, go, toast, nowIn, route: parseRoute });

root.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act === 'refresh') { S.ctx.clear(); return render(); }
  if (act === 'back') { if (history.length > 1) history.back(); else go(`#/t/${el.dataset.team}`); return; }
  if (act === 'signin') {
    el.disabled = true; el.querySelector('span').textContent = t('welcome_signing_in');
    try { await S.backend.signIn(location.origin + location.pathname); } catch (err) { toast(errorText(err), 'error'); el.disabled = false; render(); }
    return;
  }
  if (act === 'lang') { await setLang(el.dataset.lang); return render(); }
  if (act === 'theme') { store.set('theme', el.dataset.theme); applyTheme(); return render(); }
  if (act === 'signout') { if (!confirm(t('sign_out_confirm'))) return; await S.backend.signOut(); return afterSignOut(); }
  if (act === 'signout-now') { await S.backend.signOut(); return afterSignOut(); }
  if (act === 'install-ok') { store.set('install_hint', 'done'); return render(); }
  if (act === 'notice-close') { S.notice = null; return render(); }
  if (act === 'redeem') return onRedeem();
  if (act === 'pach-ask' || act === 'pach-leave') return onPachanga(act);
  if (act === 'age-under') { S.underAge = true; return render(); }
  if (act === 'age-back') { S.underAge = false; return render(); }
  if (act === 'age-continue') {
    S.ageSaving = true; S.ageFailed = false; render();
    try { await S.backend.confirmAge(S.user.id); S.age = true; } catch { S.ageFailed = true; }
    S.ageSaving = false; return render();
  }
  if (act === 'cancel-request') {
    if (!confirm(t('web_cancel_confirm', el.dataset.name || '…'))) return;
    try { await S.backend.cancelRequest(S.user.id, el.dataset.team); } catch (err) { toast(errorText(err), 'error'); }
    S.code.result = S.code.result?.kind === 'team' ? S.code.result : null;
    return render();
  }
  if (act === 'reply') return onReply(el);
  if (act === 'acta-next') return onActaNext();
  if (act === 'acta-ev') return eventDialog(el.dataset.kind, el.dataset.side);
  if (act === 'acta-timeout') return onActaTimeout(el.dataset.side);
  if (act === 'acta-edit') { const ev = S.acta?.events.find((x) => x.id === el.dataset.id); if (ev) eventDialog(ev.kind, ev.side, ev); return; }
  if (act === 'acta-mvp') return mvpDialog();
  if (act === 'acta-guest') return guestDialog(el.dataset.side);
  if (act === 'acta-guest-del') return onGuestDelete(el.dataset.id);
  if (act === 'vote-cast') return onVoteCast(el);
  if (act === 'league-vote') return onLeagueVote(el);
  if (act === 'vote-voters') return onVoters(el);
  if (act === 'poll-change') { S.votes.editing.add(el.dataset.poll); return render(); }
  if (act === 'acta-retry') { const again = S.acta?.failed; if (again) actaWrite(again); return; }
  if (act === 'delete') {
    S.del.busy = true; S.del.error = ''; render();
    try {
      await S.backend.deleteAccount(S.user.id);
      S.del = { typed: '', busy: false, error: '' };
      toast(t('web_delete_done'), 'ok');
      return afterSignOut();
    } catch (err) {
      S.del.busy = false;
      S.del.error = err?.kind === 'last_admin' ? t('delete_account_last_admin', err.teams || '…') : t('delete_account_failed');
      return render();
    }
  }
});

// «Gestión» › Miembros, Plantilla, Invitar: their own [data-mg] clicks and sheets.
const MGUI = installManage({ root, S, render: () => render(), toast, sheet });
installMoney({ root, S, render: () => render(), toast, sheet });

root.addEventListener('input', (e) => {
  if (e.target.id === 'code-input') onCodeInput(e.target);
  if (e.target.id === 'delete-word') {
    S.del.typed = e.target.value;
    const ok = S.del.typed.trim().toUpperCase() === t('delete_account_word').toUpperCase();
    document.getElementById('delete-go').disabled = !ok || S.del.busy;
  }
  if (e.target.id === 'age-check') document.getElementById('age-continue').disabled = !e.target.checked || S.ageSaving;
});

root.addEventListener('submit', (e) => {
  if (e.target.id === 'join-form') { e.preventDefault(); onJoin(e.target); }
  if (e.target.id === 'league-form') { e.preventDefault(); onLeagueClaim(e.target); }
  if (e.target.dataset.poll) { e.preventDefault(); onPollSubmit(e.target); }
});

function afterSignOut() {
  clearCrests();
  S.user = null; S.age = null; S.ctx.clear(); S.underAge = false;
  history.replaceState(null, '', location.pathname + location.search);
  render();
}

// Leaving a screen closes its open sheet (a report line dialog belongs to the report it was opened on).
window.addEventListener('hashchange', () => { document.querySelectorAll('dialog.sheet').forEach((d) => { d.close(); d.remove(); }); showUpdate(); render(); });
// No realtime on the web yet: read again whenever the app comes back to the front.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  checkUpdate();
  if (S.user) { S.ctx.clear(); render(); }
});

// ---------- New web version ----------

let swReg = null;

/** registration.update() on load and when the tab comes back, at most every 30 min. */
function checkUpdate() {
  if (!swReg || !updateDue(S.update.lastCheck, Date.now())) return;
  S.update.lastCheck = Date.now();
  swReg.update().catch(() => {});
}

/** The banner lives outside #app (renders never wipe it); on an open acta it never offers to reload. */
function showUpdate() {
  let el = document.getElementById('update-banner');
  const st = bannerState({ waiting: !!S.update.waiting, dismissed: S.update.dismissed, hash: location.hash });
  if (!st.show) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'update-banner'; el.className = 'update-banner'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = `<p><b>${esc(t('web_update_title'))}</b>${st.canUpdate ? '' : `<small>${esc(t('web_update_after_acta'))}</small>`}</p>
    <div class="row">${st.canUpdate ? `<button type="button" class="btn small primary" data-up="now">${esc(t('web_update_now'))}</button>` : ''}
    <button type="button" class="btn small" data-up="later">${esc(t('web_update_later'))}</button></div>`;
}

document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-up]');
  if (!b) return;
  if (b.dataset.up === 'later') { S.update.dismissed = true; return showUpdate(); }
  if (!bannerState({ waiting: !!S.update.waiting, dismissed: false, hash: location.hash }).canUpdate) return;
  S.update.asked = true;
  // The registration's current waiting worker: the one remembered may be stale (a newer one installed meanwhile).
  (swReg?.waiting ?? S.update.waiting)?.postMessage('SKIP_WAITING');
});

function waitingFound(worker) {
  if (!worker || !navigator.serviceWorker.controller) return; // the very first install is not an update
  S.update.waiting = worker; S.update.dismissed = false;
  showUpdate();
}

async function registerWorker() {
  try { swReg = await navigator.serviceWorker.register('sw.js'); } catch { return; }
  waitingFound(swReg.waiting);
  swReg.addEventListener('updatefound', () => {
    const w = swReg.installing;
    w?.addEventListener('statechange', () => { if (w.state === 'installed') waitingFound(swReg.waiting ?? w); });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!shouldReload(S.update)) return;
    S.update.reloaded = true;
    location.reload();
  });
  checkUpdate();
}

// ---------- Start ----------

async function start() {
  applyTheme();
  await load(detect());
  // The public league page (?liga=CODE): read only, no account and no sign-in, signed in or not; `?liga=` stays in
  // the address (it is the link people share). Nothing of the app below runs.
  const liga = ligaFromSearch(location.search);
  if (liga !== undefined) {
    const source = await createPublicSource(location);
    startPublicLeague({ root, code: liga, source, appHref: location.pathname + (source?.demo ? '?demo=1' : '') });
    return;
  }
  loadAndroid();
  // A join link (?code=ABC-1234): kept for after sign-in and taken off the address before supabase-js reads it.
  const invite = J.inviteFromSearch(location.search);
  if (invite) {
    pending.save(invite);
    history.replaceState(null, '', location.pathname + J.withoutInvite(location.search) + location.hash);
  }
  // A pachanga link (?pachanga=7ACFD59B): the same, its page opens once signed in.
  const pach = P.pachangaFromSearch(location.search);
  if (pach) {
    pendingPach.save(pach);
    history.replaceState(null, '', location.pathname + P.withoutPachanga(location.search) + location.hash);
  }
  S.backend = await createBackend(location);
  if (!S.backend) return render();
  installCrests(root, S.backend);
  S.backend.onAuth((u) => {
    const changed = (u?.id ?? null) !== (S.user?.id ?? null);
    S.user = u;
    if (changed) { S.age = null; S.ctx.clear(); render(); }
  });
  S.user = await S.backend.user();
  render();
  if ('serviceWorker' in navigator && !S.backend.demo && window.isSecureContext) registerWorker();
  // Demo only: ?demo=1&update=1 shows the banner as if a new version were waiting (nothing is reloaded).
  if (S.backend.demo && new URLSearchParams(location.search).has('update')) { S.update.waiting = { postMessage() {} }; showUpdate(); }
}

start();
