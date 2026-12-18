// The guest referee's page (`?arbitro=<CODE>`, 0067): the match's preview, «Tu nombre» + «Código del partido», and
// then the same live report as the signed-in referee's (referee-ui.js actaBody, acta-dialogs.js sheets), writing
// through the guest_referee_* RPCs with the session token kept on this phone until the match's window closes.
// No account and no sign-in (signed in or not, it never uses the session). Pure HTML builders (every server value
// through esc(); mapped and checked in logic/guest-referee.js) plus the small controller.
import { t, tp, lang, setLang } from './i18n.js';
import { esc, attr, ICON, requiredLabel, requiredNote } from './ui.js';
import { mapsUrl } from './logic/mapping.js';
import * as GR from './logic/guest-referee.js';
import * as PL from './logic/public-league.js';
import * as RF from './logic/referee.js';
import * as RUI from './referee-ui.js';
import { actaActions, closeSheets } from './acta-dialogs.js';

const ROOTS_RED = '#C62828';
/** The open report is read again this often (no realtime on the web), and its clock ticks every second. */
const REPORT_POLL_MS = 10_000;
const NAME_KEY = 'roots.guestRefereeName';

// ---------- Pieces ----------

const dot = (s) => {
  const c1 = PL.safeColour(s?.colour, '#8A919C');
  const c2 = PL.safeColour(s?.colour2, c1);
  return `<span class="pl-dot" style="--c1:${c1};--c2:${c2}" aria-hidden="true"></span>`;
};

// One match, so the singular: «Semifinal», not «Semifinales» (the public league page names whole rounds).
const ROUND_KEYS = { final: 'web_gr_round_final', third_place: 'web_gr_round_third_place', semifinal: 'web_gr_round_semifinal',
  quarterfinal: 'web_gr_round_quarterfinal', round_of_16: 'web_gr_round_round_of_16', round_of_32: 'web_gr_round_round_of_32',
  round_of_64: 'web_gr_round_round_of_64' };

/** «Semifinal» / «Jornada 6» / nothing. */
export function stageText(f) {
  if (f.roundLabel) return t(ROUND_KEYS[f.roundLabel]);
  return f.matchday != null ? t('pl_matchday', f.matchday) : '';
}

/** «Hoy · 20:00» / «Sáb 20 dic · 20:00» / «Fecha por decidir». */
export function whenText(f, env) {
  const w = PL.whenOf({ date: f.date, kickOff: f.kickOff }, { lang: lang(), today: env.today, viewerZone: env.viewerZone });
  if (!w) return t('league_date_tbd');
  const day = w.rel ? t(w.rel === 'today' ? 'pl_today' : 'pl_tomorrow') : w.day;
  return w.time ? `${day} · ${w.time}` : day;
}

/** The match: stage and when, both sides with their colours (and the result once there is one), the ground. */
export function matchCard(p, env) {
  const f = p.fixture;
  const played = f.homeGoals != null && f.awayGoals != null;
  const row = (s, goals) => `<div class="pl-side">${dot(s)}<span class="pl-name">${esc(s?.name || t('pl_tbd_team'))}</span>${played ? `<b class="pl-goals">${goals}</b>` : ''}</div>`;
  const pens = f.penHome != null && f.penAway != null ? `<p class="pl-pens">${esc(t('pl_pens', f.penHome, f.penAway))}</p>` : '';
  const place = [f.ground, f.groundAddress].filter(Boolean).join(' · ');
  const maps = mapsUrl({ ground: f.ground, address: f.groundAddress, url: f.groundUrl ?? '' });
  const meta = [stageText(f), whenText(f, env)].filter(Boolean);
  return `<section class="card gr-match" aria-label="${attr(t('match_title'))}">
    <p class="pl-when">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</p>
    ${row(f.home, f.homeGoals)}${row(f.away, f.awayGoals)}${pens}
    ${place ? `<p class="pl-place">${ICON.pin}<span>${esc(place)}</span></p>` : ''}
    ${maps ? `<a class="btn small block" href="${attr(maps)}" target="_blank" rel="noopener noreferrer">${esc(t('day_directions'))}</a>` : ''}
  </section>`;
}

/** Why the link can't be used now (not yet, expired, validated, locked, no date), with «Volver a comprobar». */
export function statePanel(p, env) {
  const key = GR.stateMessage(p.state);
  const day = p.state === 'not_yet' && p.fixture.date ? PL.dayName(p.fixture.date, lang()) : null;
  const again = ['not_yet', 'locked', 'no_date'].includes(p.state);
  return `<section class="card gr-state" role="status">
    <p class="gr-state-text">${esc(t(key))}</p>
    ${day ? `<p class="note">${esc(t('web_gr_opens', day))}</p>` : ''}
    ${again ? `<button type="button" class="btn block" data-gr-act="recheck">${esc(t('web_gr_check_again'))}</button>` : ''}
  </section>`;
}

/**
 * «Entrar a arbitrar»: «Tu nombre» (2–40) and «Código del partido» (4 digits, numeric keyboard). [form] = { name, pin,
 * busy, fields: { name?, pin? } (message keys), error: { key, n } | null }.
 */
export function entryForm(form) {
  const fe = form.fields ?? {};
  const field = (name, label, input, err) => `<label class="field"><span>${requiredLabel(label)}</span>${input}</label>
    ${err ? `<p class="error" id="gr-${name}-err" role="alert">${esc(t(err))}</p>` : ''}`;
  const general = form.error ? (form.error.n != null ? tp(form.error.key, form.error.n) : t(form.error.key)) : '';
  const pinDesc = [fe.pin ? 'gr-pin-err' : '', general ? 'gr-err' : ''].filter(Boolean).join(' ');
  return `<form class="card gr-form" data-gr-form novalidate>
    <h2 class="h">${esc(t('web_gr_enter_title'))}</h2>
    <p class="note">${esc(t('web_gr_enter_hint'))}</p>
    ${field('name', t('web_gr_name'), `<input name="gname" autocomplete="name" autocapitalize="words" maxlength="${GR.NAME_MAX}" required aria-required="true"
      value="${attr(form.name)}" ${fe.name ? 'aria-invalid="true" aria-describedby="gr-name-err"' : ''}>`, fe.name)}
    ${field('pin', t('web_gr_pin'), `<input name="pin" class="gr-pin" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="${GR.PIN_LENGTH}"
      autocomplete="one-time-code" required aria-required="true" value="${attr(form.pin)}" ${pinDesc ? `aria-invalid="true" aria-describedby="${pinDesc}"` : ''}>`, fe.pin)}
    ${requiredNote()}
    ${general ? `<p class="error" id="gr-err" role="alert">${esc(general)}</p>` : ''}
    <button class="btn primary block" ${form.busy ? 'disabled' : ''}>${esc(form.busy ? t('web_loading') : t('web_gr_enter'))}</button>
  </form>`;
}

/** «Arbitras como Marcos (invitado)» + «Salir». */
export function meBar(name) {
  return `<div class="gr-me" role="note"><span class="gr-me-text">${esc(t('web_gr_as', name))}</span>
    <button type="button" class="btn small" data-gr-act="exit">${esc(t('web_gr_exit'))}</button></div>`;
}

function header(p, env) {
  const name = p?.league?.name || t('web_gr_title');
  return `${env.demo ? `<div class="demo-banner" role="note">${esc(t('web_demo'))}</div>` : ''}<header class="hero pl-hero">
      <div class="club"><h1 class="h">${esc(name)}</h1><p>${esc(t('web_gr_title'))}</p></div>
    </header>`;
}

function footer(appHref) {
  const langs = ['es', 'en'].map((l) => `<button type="button" class="seg ${lang() === l ? 'on' : ''}" data-gr-lang="${l}" aria-pressed="${lang() === l}">${esc(t(`web_lang_${l}`))}</button>`).join('');
  return `<footer class="pl-foot">
    <p class="pl-made">${esc(t('pl_made_with'))}</p>
    <a class="link" href="${attr(appHref)}">${esc(t('web_gr_open_app'))}</a>
    <div class="segs pl-langs">${langs}</div>
  </footer>`;
}

/**
 * The whole page for [S] = { view: 'loading' | 'gone' | 'error' | 'entry' | 'acta', preview, notice (key), form,
 * acta, me } and [env] = { today, viewerZone, now, demo, appHref }.
 */
export function guestPage(S, env) {
  if (S.view === 'loading') return `${header(S.preview, env)}<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span>${esc(t('web_loading'))}</div>`;
  if (S.view === 'gone') {
    return `${header(null, env)}<main class="page center pl-gone">
      <img class="pl-logo" src="icons/pwa-192.png" width="72" height="72" alt="">
      <h1 class="h big">${esc(t('web_gr_gone_title'))}</h1><p>${esc(t('web_gr_state_not_found'))}</p>${footer(env.appHref)}</main>`;
  }
  if (S.view === 'error') {
    return `${header(S.preview, env)}<main class="page center pl-gone"><p class="error" role="alert">${esc(t('web_gr_load_error'))}</p>
      <button type="button" class="btn primary" data-gr-act="retry">${esc(t('web_retry'))}</button>${footer(env.appHref)}</main>`;
  }
  if (S.view === 'acta') {
    return `${header(S.preview, env)}${meBar(S.me?.name ?? '')}<main class="page acta gr-acta">${RUI.actaBody(S.acta, env.now)}</main>`;
  }
  const p = S.preview;
  const notice = S.notice ? `<p class="banner" role="alert">${esc(t(S.notice))}</p>` : '';
  return `${header(p, env)}<main class="page gr-page">${notice}${matchCard(p, env)}
    ${p.state === 'open' ? entryForm(S.form) : statePanel(p, env)}${footer(env.appHref)}</main>`;
}

// ---------- Controller ----------

/** [source] = backend.createGuestRefereeSource(); [appHref] = the app's start. */
export function startGuestReferee({ root, code, source, appHref, storage = safeLocal() }) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const store = GR.tokenStore(storage);
  const S = {
    view: 'loading', preview: null, notice: null, session: null, me: null, acta: null, token: 0, tick: null, busy: false,
    form: { name: readName(storage), pin: '', busy: false, fields: {}, error: null },
  };
  const env = () => {
    const now = Date.now();
    const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } })();
    return { now, today: PL.dateIn(new Date(now), zone), viewerZone: zone, demo: !!source?.demo, appHref };
  };

  function paint() {
    const colour = S.preview?.league?.colour ?? ROOTS_RED;
    doc.documentElement.style.setProperty('--club', colour);
    doc.documentElement.style.setProperty('--on-club', PL.onColour(colour));
    doc.title = `${t('web_gr_title')} · Roots Club`;
    root.innerHTML = guestPage(S, env());
  }

  /** Only the report (keeps the scroll), as the signed-in acta does. */
  function redraw() {
    const main = root.querySelector('main.acta');
    if (main && S.acta) main.innerHTML = RUI.actaBody(S.acta, Date.now()); else paint();
  }

  function toast(text) {
    const el = doc.getElementById('toast');
    if (!el) return;
    el.textContent = text;
    el.className = 'toast show error';
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { el.className = 'toast'; }, 3600);
  }

  function stopTimers() { clearInterval(S.tick); S.tick = null; }

  async function loadPreview() {
    S.preview = GR.preview(await source.preview(code));
    return S.preview;
  }

  /** The report from guest_referee_sheet; a session error ends the session (back to the code form). */
  async function loadSheet() {
    const sh = GR.sheet(await source.sheet(S.session.token));
    if (!sh) throw Object.assign(new Error('unknown'), { kind: 'unknown' });
    const keep = S.acta;
    S.me = sh.me;
    S.acta = { ...sh.acta, failed: keep?.failed ?? null, stale: false };
    if (sh.league.name && S.preview) S.preview.league = { ...S.preview.league, ...sh.league };
  }

  async function start() {
    stopTimers();
    S.view = 'loading'; paint();
    if (code == null || source == null) { S.view = code == null ? 'gone' : 'error'; return paint(); }
    try {
      if (!(await loadPreview())) { S.view = 'gone'; store.clear(code); return paint(); }
    } catch (e) { console.warn(e); S.view = 'error'; return paint(); }
    S.session = store.load(code);
    // A session keeps working while the link is locked (the lock is only for typing the code).
    if (S.session && !['open', 'locked'].includes(S.preview.state)) { store.clear(code); S.session = null; }
    if (S.session) return openActa();
    S.view = 'entry';
    paint();
  }

  async function openActa() {
    try {
      await loadSheet();
      S.view = 'acta';
      paint();
      startTimers();
    } catch (e) { onFail(e, true); }
  }

  /** Back to the code form with [key] said at the top (the session ended, or «Salir»). */
  async function bounce(key) {
    closeSheets();
    stopTimers();
    store.clear(code);
    S.session = null; S.acta = null; S.me = null; S.notice = key;
    S.form = { ...S.form, pin: '', busy: false, fields: {}, error: null };
    try { await loadPreview(); } catch { /* keep the last preview */ }
    S.view = S.preview ? 'entry' : 'gone';
    paint();
    win.scrollTo(0, 0);
  }

  /** A failed read: session errors bounce; [first] = nothing on screen yet (the error page), else «sin conexión». */
  function onFail(e, first = false) {
    const key = GR.sessionError(e);
    if (key) { bounce(key); return; }
    console.warn(e);
    if (first) { S.view = 'error'; paint(); return; }
    if (S.acta && !S.acta.stale) { S.acta.stale = e?.kind === 'network'; redraw(); }
  }

  function startTimers() {
    stopTimers();
    let since = 0;
    S.tick = setInterval(() => {
      if (S.view !== 'acta' || !S.acta) { stopTimers(); return; }
      const now = Date.now();
      const clock = doc.getElementById('acta-clock');
      if (clock) clock.textContent = RUI.clockNow(S.acta.report, now);
      const fs = doc.getElementById('acta-futsal');
      if (fs) fs.innerHTML = RUI.futsalStatus(S.acta, RF.abilities(S.acta, now), now);
      since += 1000;
      if (since >= REPORT_POLL_MS && doc.visibilityState === 'visible' && !S.busy && !doc.querySelector('dialog[open]')) { since = 0; poll(); }
    }, 1000);
  }

  async function poll() {
    if (!S.session) return;
    const before = JSON.stringify([S.acta?.report, S.acta?.events, S.acta?.roster, S.acta?.mvp, S.acta?.tie, S.acta?.stale]);
    try {
      await loadSheet();
      if (S.view !== 'acta') return;
      if (JSON.stringify([S.acta.report, S.acta.events, S.acta.roster, S.acta.mvp, S.acta.tie, false]) !== before) redraw();
    } catch (e) { onFail(e); }
  }

  const refusalText = (e) => {
    if (GR.isFrozen(e)) return t('web_gr_frozen');
    if (/invalid penalties/i.test(`${e?.detail ?? ''}`)) return t('web_gr_penalties_bad');
    return t(RF.refusal(e?.detail) ?? 'backend_error_unknown');
  };

  /** One write, as the signed-in acta's: offline = «Reintentar»; a refusal is said once and the report read again. */
  async function write(action) {
    if (!S.session || S.busy) return false;
    S.busy = true;
    try {
      await action();
      if (S.acta) S.acta.failed = null;
      await refresh();
      return true;
    } catch (e) {
      if (GR.sessionError(e)) { bounce(GR.sessionError(e)); return false; }
      if (e?.kind === 'network') { if (S.acta) S.acta.failed = action; redraw(); } else { toast(refusalText(e)); await refresh(); }
      return false;
    } finally { S.busy = false; }
  }

  async function refresh() {
    try { await loadSheet(); if (S.acta) S.acta.stale = false; redraw(); } catch (e) { onFail(e); }
  }

  const tok = () => S.session?.token;
  const backend = {
    setReportPhase: (_, step) => source.setPeriod(tok(), step),
    addReportEvent: (_, draft) => source.addEvent(tok(), draft),
    updateReportEvent: (eventId, draft) => source.updateEvent(tok(), eventId, draft),
    deleteReportEvent: (eventId) => source.deleteEvent(tok(), eventId),
    setReportMvp: (_, person) => source.setMvp(tok(), person),
    addGuest: (_, side, name, number) => source.addGuest(tok(), side, name, number),
    deleteGuest: (guestId) => source.deleteGuest(tok(), guestId),
    setPenalties: (_, home, away) => source.setPenalties(tok(), home, away),
  };
  const acts = actaActions({
    acta: () => (S.view === 'acta' ? S.acta : null),
    backend: () => backend,
    write,
    saved: async () => { if (S.acta) S.acta.failed = null; await refresh(); },
    failText: (err) => {
      const key = GR.sessionError(err);
      if (key) { bounce(key); return null; }
      return err?.kind === 'network' ? t('web_ref_offline') : refusalText(err);
    },
  });

  async function onEnter(form) {
    if (S.form.busy) return;
    S.form.name = form.gname.value;
    S.form.pin = GR.cleanPin(form.pin.value);
    const bad = GR.checkEntry(S.form.name, S.form.pin);
    S.form.fields = bad ?? {};
    S.form.error = null;
    if (bad) { paint(); focusFirstError(); return; }
    S.form.busy = true; S.notice = null; paint();
    let res;
    try {
      res = GR.enterResult(await source.enter(code, S.form.pin, GR.cleanName(S.form.name)));
    } catch (e) {
      S.form.busy = false;
      S.form.error = { key: GR.isFrozen(e) ? 'web_gr_frozen' : e?.kind === 'network' ? 'backend_error_network' : 'backend_error_unknown', n: null };
      paint();
      return;
    }
    S.form.busy = false;
    if (res.ok) {
      S.session = { token: res.token, name: res.name, closesAt: res.closesAt };
      store.save(code, S.session);
      saveName(storage, res.name);
      S.form.pin = '';
      return openActa();
    }
    const msg = GR.enterMessage(res);
    if (GR.STATES.includes(res.error) && res.error !== 'open') {
      // The link stopped being usable (locked by this attempt, the window closed…): the panel says why.
      S.preview.state = res.error;
      S.notice = null;
    } else {
      if (msg.field === 'name') S.form.fields = { name: msg.key };
      else S.form.error = { key: msg.key, n: msg.n };
      if (msg.field === 'pin') S.form.pin = '';
    }
    paint();
    if (S.preview.state === 'open') root.querySelector(msg.field === 'name' ? 'input[name="gname"]' : 'input[name="pin"]')?.focus();
  }

  function focusFirstError() {
    root.querySelector('[aria-invalid="true"]')?.focus();
  }

  root.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-gr-form]');
    if (!form) return;
    e.preventDefault();
    onEnter(form);
  });
  root.addEventListener('input', (e) => {
    if (e.target.name === 'pin') { const v = GR.cleanPin(e.target.value); if (v !== e.target.value) e.target.value = v; S.form.pin = v; }
    if (e.target.name === 'gname') S.form.name = e.target.value;
  });
  root.addEventListener('click', async (e) => {
    const l = e.target.closest('[data-gr-lang]');
    if (l) { await setLang(l.dataset.grLang); paint(); return; }
    const g = e.target.closest('[data-gr-act]');
    if (g) {
      const act = g.dataset.grAct;
      if (act === 'retry' || act === 'recheck') { S.notice = null; start(); }
      if (act === 'exit' && confirm(t('web_gr_exit_confirm'))) bounce(null);
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el || S.view !== 'acta') return;
    if (el.dataset.act === 'acta-retry') { const again = S.acta?.failed; if (again) write(again); return; }
    acts.onAct(el.dataset.act, el);
  });
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible' && S.view === 'acta') poll();
  });

  start();
}

function safeLocal() { try { return window.localStorage; } catch { return null; } }
function readName(storage) { try { return storage?.getItem(NAME_KEY) ?? ''; } catch { return ''; } }
function saveName(storage, name) { try { storage?.setItem(NAME_KEY, name); } catch { /* private mode */ } }
