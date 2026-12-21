// «Gestión» › Calendario / Convocatorias / Pasar lista on the web, for managers (Android's DayEditScreen,
// CallupEditScreen and AttendanceScreen). Rules in js/logic/manage-days.js; who sees what in js/logic/perms.js. The web
// only hides what I can't do: RLS, days_guard, callups_limit and entity_frozen have the last word.
import { t, tp, lang } from './i18n.js';
import { esc, attr, ICON, kindLabel, statusTag, dateBadge, longDate, shortDate, timeLine, versus, requiredLabel, requiredNote, empty } from './ui.js';
import * as MD from './logic/manage-days.js';
import { myPerms, can, canAny } from './logic/perms.js';
import { backToMenu } from './manage-menu.js';
import { where } from './logic/mapping.js';
import { timeText, shortTime } from './logic/time.js';

/** What app.js lends: { S, teamCtx, teamShell, render, go, toast, nowIn, route }. */
let D = null;

/** The screens' own state: the day form, the call-up being picked and the last list read. */
const M = {
  form: null, formKey: '', original: null, rivals: [], days: [], formError: '', busy: false, ctx: null,
  cu: { key: '', selected: [], players: [], replies: {}, max: MD.DEFAULT_MAX_CALLED_UP, locale: 'es', kits: [], day: null, perms: new Set() },
};

const backend = () => D.S.backend;
const today = (ctx) => D.nowIn(ctx.team).slice(0, 10);
const back = (teamId, href) => `<a class="back-link" href="${attr(href ?? `#/t/${teamId}/manage`)}">${ICON.back}<span>${esc(t('web_back'))}</span></a>`;
const FROM = ['cal', 'callup', 'att'];
/**
 * A day's management page: opened from a Gestión list (`?from=cal|callup|att`) it goes back there as «‹ Gestión», like
 * every other Gestión page; opened from the day's own screen, «‹ Atrás» to the day.
 */
const backFor = (route, teamId, dayHref) => {
  const from = route.params?.get('from');
  return FROM.includes(from) ? backToMenu(teamId, `#/t/${teamId}/mdays?m=${from}`) : back(teamId, dayHref);
};
const notAllowed = () => `<p class="empty">${esc(t('manage_error_not_allowed'))}</p>`;

/** The message for a refused or failed write (BackendFailures / WriteRefusals). */
export function refusalKey(e) {
  const text = `${e?.detail ?? ''} ${e?.message ?? ''}`.toLowerCase();
  if (e?.kind === 'network') return 'backend_error_network';
  if (text.includes('callup_limit_reached')) return 'live_error_callup_limit';
  if (text.includes('entity_frozen')) return 'web_frozen';
  if (e?.kind === 'not_allowed') return 'manage_error_not_allowed';
  return 'manage_error_unknown';
}
const fail = (e) => { console.warn(e); D.toast(t(refusalKey(e)), 'error'); };

/** The reply as words (AttendanceScreen.replyText): Va / Llega 20:50 / No va · motivo / Sin responder. */
function replyText(reply) {
  if (!reply) return `<small class="md-reply none">${esc(t('pill_no_answer'))}</small>`;
  if (reply.type === 'going') return `<small class="md-reply going">${esc(t('pill_going'))}</small>`;
  if (reply.type === 'late') return `<small class="md-reply late">${esc(reply.arrivalTime ? t('pill_late', shortTime(reply.arrivalTime)) : t('counter_late'))}</small>`;
  return `<small class="md-reply cant_go">${esc(reply.reason ? t('pill_cant_go_reason', reply.reason) : t('pill_cant_go'))}</small>`;
}

/** A two- or three-button choice in a bottom sheet; resolves with the button's value, null when closed. */
function choose({ title, body = '', buttons }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'sheet';
    dlg.innerHTML = `<form method="dialog" class="md-ask"><h2 class="h">${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ''}
      <div class="md-actions">${buttons.map((b) => (b.href
    ? `<a class="btn ${b.primary ? 'primary' : ''}" href="${attr(b.href)}" target="_blank" rel="noopener" data-v="${attr(b.value)}">${esc(b.label)}</a>`
    : `<button type="button" class="btn ${b.primary ? 'primary' : ''}" data-v="${attr(b.value)}">${esc(b.label)}</button>`)).join('')}</div></form>`;
    document.body.append(dlg);
    const done = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    dlg.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => done(b.dataset.v)));
    dlg.showModal();
  });
}

/** One day as a row of the management lists (date badge, what and when, status), linking to [href]. */
function dayRow(d, ctx, href, extra = '') {
  const sub = [d.kind === 'training' ? '' : kindLabel(d.kind), d.startsAt ? timeLine(d) : '', d.kind === 'league_match' && d.matchday ? t('match_matchday', d.matchday) : ''].filter(Boolean).join(' · ');
  return `<article class="day-card"><a class="day-row" href="${attr(href)}">${dateBadge(d.date)}
    <span class="info"><b>${esc(d.kind === 'training' ? kindLabel(d.kind) : versus(d, ctx.team))}</b><small>${esc(sub)}</small>${extra}</span>
    <span class="state">${statusTag(d)}</span>${ICON.chevron}</a></article>`;
}

// ---------- Pages ----------

/** `#/t/<team>/mdays?m=cal|callup|att`: the days to edit, the matches to call up, the days to take the list of. */
export async function listPage(route, token) {
  const ctx = await D.teamCtx(route.teamId);
  if (!ctx) return null;
  const mode = ['callup', 'att'].includes(route.params.get('m')) ? route.params.get('m') : 'cal';
  const [perms, data] = await Promise.all([myPerms(backend(), ctx), backend().days(ctx)]);
  if (token !== D.S.token) return null;
  const tid = ctx.team.id, now = today(ctx);
  const shell = (title, body) => D.teamShell(ctx, 'manage', `${backToMenu(tid)}<h2 class="h page-title">${esc(title)}</h2>${body}`);
  if (mode === 'callup') {
    if (!can(perms, 'callups')) return shell(t('web_md_menu_callups'), notAllowed());
    const list = MD.callupDays(data.days, now);
    return shell(t('web_md_menu_callups'), list.length ? `<div class="days">${list.map((d) => dayRow(d, ctx, `#/t/${tid}/callup/${d.id}?from=callup`,
      `<span class="md-tagline"><span class="tag small ${d.callupConfirmed ? '' : 'warn'}">${esc(d.callupConfirmed ? t('web_md_callup_done') : t('match_callup_draft'))}</span></span>`)).join('')}</div>`
      : empty(t('web_md_no_callups')));
  }
  if (mode === 'att') {
    if (!can(perms, 'attendance')) return shell(t('web_md_menu_attendance'), notAllowed());
    const list = MD.attendanceDays(data.days, now);
    return shell(t('web_md_menu_attendance'), list.length ? `<div class="days">${list.map((d) => dayRow(d, ctx, `#/t/${tid}/attendance/${d.id}?from=att`)).join('')}</div>` : empty(t('web_md_no_attendance')));
  }
  if (!canAny(perms, ['calendar', 'delete_days'])) return shell(t('web_md_menu_calendar'), notAllowed());
  const coming = data.days.filter((d) => d.date >= now);
  const past = data.days.filter((d) => d.date < now).slice(-10).reverse();
  const row = (d) => dayRow(d, ctx, `#/t/${tid}/dayedit/${d.id}?from=cal`);
  return shell(t('web_md_menu_calendar'), `
    ${can(perms, 'calendar') && !ctx.frozen ? `<a class="btn primary block" href="#/t/${attr(tid)}/dayedit/new?from=cal">${esc(t('web_md_new_day'))}</a>` : ''}
    <h3 class="label">${esc(t('web_md_coming'))}</h3>${coming.length ? `<div class="days">${coming.map(row).join('')}</div>` : empty(t('web_md_no_days'))}
    ${past.length ? `<h3 class="label">${esc(t('web_md_past'))}</h3><div class="days">${past.map(row).join('')}</div>` : ''}
    <p class="note">${esc(t('web_md_android_rest'))}</p>`);
}

// ---------- Day form ----------

/** `#/t/<team>/dayedit/<id|new>`: create, edit, move or delete a day (DayEditScreen). */
export async function dayEditPage(route, token) {
  const ctx = await D.teamCtx(route.teamId);
  if (!ctx) return null;
  const isNew = route.dayId === 'new';
  const [perms, rivals, data, day] = await Promise.all([
    myPerms(backend(), ctx), backend().rivals(ctx), backend().days(ctx), isNew ? null : backend().manageDay(ctx, route.dayId),
  ]);
  if (token !== D.S.token) return null;
  const tid = ctx.team.id;
  const shell = (body) => D.teamShell(ctx, 'manage', `${isNew ? backToMenu(tid, `#/t/${tid}/mdays?m=cal`) : backFor(route, tid, `#/t/${tid}/day/${route.dayId}`)}${body}`);
  if (!isNew && !day) return shell(empty(t('match_not_found')));
  const mayEdit = can(perms, 'calendar') && !ctx.frozen;
  const mayDelete = can(perms, 'delete_days') && !ctx.frozen && !isNew && !day.leagueFixtureId;
  if (!mayEdit && !mayDelete) return shell(notAllowed());
  const key = `${tid}:${route.dayId}`;
  if (M.formKey !== key) {
    M.formKey = key;
    M.form = isNew ? MD.newForm(today(ctx)) : MD.formOf(day);
    M.original = day;
    M.formError = '';
  }
  M.ctx = ctx; M.rivals = rivals; M.days = data.days; M.busy = false;
  M.perms = perms;
  return shell(`<h2 class="h page-title">${esc(t(isNew ? 'day_new_title' : 'day_edit_title'))}</h2>
    <div id="md-form">${formBody()}</div>`);
}

function deadlineChips(f) {
  const choice = MD.deadlineChoice(f.replyBy, f.date);
  const chip = (v, label) => `<button type="button" class="chip ${String(choice) === String(v) ? 'on' : ''}" data-act="md-deadline" data-v="${v}" aria-pressed="${String(choice) === String(v)}">${esc(label)}</button>`;
  return `<div class="chips">${chip('none', t('day_reply_by_none'))}${MD.DEADLINE_DAYS.map((n) => chip(n, tp('web_md_deadline_days', n))).join('')}
    ${choice === 'other' ? chip('other', t('web_md_deadline_other', `${shortDate(f.replyBy.slice(0, 10))} ${shortTime(f.replyBy.slice(11))}`)) : ''}</div>`;
}

/** The form itself (repainted in place: chips and kinds never reload the page). */
function formBody() {
  const f = M.form, ctx = M.ctx, perms = M.perms;
  const mayEdit = can(perms, 'calendar') && !ctx.frozen;
  const match = MD.isMatch(f.kind);
  const field = (label, input, { req = false, hint = '' } = {}) => `<label class="field"><span>${req ? requiredLabel(label) : esc(label)}</span>${input}${hint ? `<small>${esc(hint)}</small>` : ''}</label>`;
  const dis = mayEdit ? '' : 'disabled';
  const rv = M.rivals.find((r) => r.id === f.rivalId);
  // Where it is played while the day has no ground of its own (PlaceRules.defaultGround), shown as the placeholder.
  const def = where({ ...f, place: '', rivalGround: rv ? { ground: rv.ground, address: rv.address, url: rv.url } : null }, ctx.team);
  const league = f.leagueDay ? `<section class="card"><p class="label">${esc(t('day_league_managed'))}</p>
      <b>${esc(M.original?.rivalName ? t('day_league_vs', M.original.rivalName) : t('day_league_rival_unknown'))}${M.original?.matchday ? ` · ${esc(t('match_matchday', M.original.matchday))}` : ''}</b>
      <span>${esc(longDate(f.date))}${f.startsAt ? ` · ${esc(shortTime(f.startsAt))}` : ''}</span>
      <small class="muted">${esc(t('day_league_managed_hint'))}</small></section>` : '';
  const kinds = f.leagueDay ? '' : `<section class="card"><p class="label">${requiredLabel(t('day_kind'))}</p><div class="md-kinds" role="group" aria-label="${attr(t('day_kind'))}">
      ${MD.KINDS.map((k) => `<button type="button" class="seg ${f.kind === k ? 'on' : ''}" data-act="md-kind" data-v="${k}" aria-pressed="${f.kind === k}" ${dis}>${esc(kindLabel(k))}</button>`).join('')}</div></section>`;
  const rival = match && !f.leagueDay ? `<section class="card"><p class="label">${requiredLabel(t('day_rival'))}</p>
      <label class="field"><span class="sr-only">${esc(t('day_rival'))}</span><select data-f="rivalId" ${dis}>
        <option value="">${esc(t('day_rival_pick'))}</option>
        ${M.rivals.map((r) => `<option value="${attr(r.id)}" ${r.id === f.rivalId ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      ${MD.canTypeRival(f.kind) ? field(t('web_md_rival_typed'), `<input type="text" data-f="rivalName" maxlength="${MD.RIVAL_NAME_MAX}" value="${attr(f.rivalId ? '' : f.rivalName)}" placeholder="${attr(t('day_rival_other_name'))}" ${dis}>`) : ''}
      <small class="muted">${esc(t('web_md_rival_android'))}</small>
      ${f.kind === 'league_match' ? field(t('day_matchday'), `<input type="number" inputmode="numeric" min="1" max="99" data-f="matchday" value="${attr(f.matchday)}" ${dis}>`, { req: true }) : ''}
      <div class="md-sides" role="group" aria-label="${attr(t('day_rival'))}">${['home', 'away', 'neutral'].map((s) => `<button type="button" class="seg ${f.homeAway === s ? 'on' : ''}" data-act="md-side" data-v="${s}" aria-pressed="${f.homeAway === s}" ${dis}>${esc(t(`side_${s}`))}</button>`).join('')}</div>
    </section>` : '';
  const when = `<section class="card"><div class="md-two">
      ${f.leagueDay ? '' : field(t('day_date'), `<input type="date" data-f="date" value="${attr(f.date)}" required ${dis}>`, { req: true })}
      ${f.leagueDay ? '' : field(t('day_time'), `<input type="time" data-f="startsAt" value="${attr(f.timeTbd ? '' : shortTime(f.startsAt))}" ${f.timeTbd ? '' : 'required'} ${dis}>`, { req: !f.timeTbd, hint: f.timeTbd ? t('day_time_tbd_value') : '' })}
      ${match && !(f.timeTbd && !f.leagueDay) ? field(t('day_meet'), `<input type="time" data-f="meetAt" value="${attr(shortTime(f.meetAt))}" ${dis}>`, { hint: f.meetAt ? '' : t('day_meet_none') }) : ''}
      </div>
      ${f.leagueDay ? '' : `<label class="check"><input type="checkbox" data-f="timeTbd" ${f.timeTbd ? 'checked' : ''} ${dis}><span>${esc(t('day_time_tbd'))}<small class="muted"> · ${esc(t('day_time_tbd_hint'))}</small></span></label>`}
      <p class="label">${esc(t('day_reply_by'))}</p>${deadlineChips(f)}</section>`;
  const place = f.leagueDay ? '' : `<section class="card">
      ${field(t('day_place'), `<input type="text" data-f="place" maxlength="${MD.MAX_NAME}" value="${attr(f.place)}" placeholder="${attr(def.ground ? t('day_place_default', def.ground) : t('day_place_none'))}" ${dis}>`)}
      ${field(t('place_address'), `<input type="text" data-f="placeAddress" maxlength="${MD.MAX_ADDRESS}" value="${attr(f.placeAddress)}" autocomplete="street-address" ${dis}>`)}
      ${field(t('place_maps'), `<input type="url" inputmode="url" data-f="placeUrl" maxlength="${MD.MAX_URL}" value="${attr(f.placeUrl)}" placeholder="https://maps.app.goo.gl/…" ${dis}>`, { hint: t('place_maps_hint') })}
    </section>`;
  const notes = `<section class="card">${field(t('day_notes'), `<textarea data-f="notes" rows="3" maxlength="${MD.NOTES_MAX}" placeholder="${attr(t('day_notes_hint'))}" ${dis}>${esc(f.notes)}</textarea>`)}</section>`;
  const saveLabel = !f.id ? (match ? t('day_create') : t('day_create_training')) : t('day_save');
  return `${league}${f.leagueDay ? '' : requiredNote()}${kinds}${rival}${when}${place}${notes}
    <p class="error" role="alert" ${M.formError ? '' : 'hidden'}>${esc(M.formError ? t(M.formError) : '')}</p>
    ${mayEdit ? `<button type="button" class="btn primary block" data-act="md-save" ${M.busy ? 'disabled' : ''}>${esc(saveLabel)}</button>` : ''}
    ${can(perms, 'delete_days') && !ctx.frozen && f.id && !f.leagueDay ? `<button type="button" class="btn block danger-text" data-act="md-delete" ${M.busy ? 'disabled' : ''}>${esc(t('day_delete'))}</button>` : ''}`;
}

function repaintForm() {
  const el = document.getElementById('md-form');
  if (el) el.innerHTML = formBody();
}

function onField(el) {
  const k = el.dataset.f;
  const v = el.value;
  const f = M.form;
  if (!f) return;
  if (k === 'date') { M.form = MD.setDate(f, v); repaintChips(); return; }
  if (k === 'timeTbd') { M.form = MD.setTimeTbd(f, el.checked); repaintForm(); return; }
  if (k === 'startsAt') {
    // A time typed while «Hora por confirmar» is ticked unticks it: the box now, the rest of the form once the
    // time is done (on change), so the time field keeps its focus while it is being typed.
    M.form = MD.setStart(f, v);
    if (f.timeTbd && M.form.timeTbd === false) {
      const box = document.querySelector('[data-f="timeTbd"]');
      if (box) box.checked = false;
      M.repaintOnChange = true;
    }
    return;
  }
  if (k === 'meetAt') { M.form = { ...f, meetAt: v ? timeText(v) : null }; return; }
  if (k === 'rivalId') { M.form = { ...f, rivalId: v || null, rivalName: v ? '' : f.rivalName }; repaintForm(); return; }
  if (k === 'rivalName') { M.form = { ...f, rivalName: v, rivalId: v.trim() ? null : f.rivalId }; const sel = document.querySelector('[data-f="rivalId"]'); if (sel && v.trim()) sel.value = ''; return; }
  if (k === 'matchday') { M.form = { ...f, matchday: v.replace(/\D/g, '').slice(0, 2) }; return; }
  M.form = { ...f, [k]: v };
}

/** The deadline chips follow the date (the deadline keeps its distance). */
function repaintChips() {
  const old = document.querySelector('#md-form .chips');
  if (old) old.outerHTML = deadlineChips(M.form);
}

async function onSave() {
  const ctx = M.ctx, f = M.form;
  const problem = MD.checkDay(f);
  M.formError = problem ?? '';
  if (problem) { repaintForm(); document.querySelector('#md-form .error')?.scrollIntoView({ block: 'center' }); return; }
  let clear = false;
  const moved = MD.moved(M.original, f);
  if (moved) {
    // Friendly «¿Borro las respuestas?»: only when somebody had replied.
    let answered = 0;
    try { answered = Object.keys((await backend().dayDetail(ctx, f.id))?.replies ?? {}).length; } catch { answered = 0; }
    if (answered > 0) {
      const v = await choose({
        title: t('day_clear_replies_title', `${shortDate(f.date)} · ${MD.startOf(f) ? shortTime(MD.startOf(f)) : t('calendar_time_tbd')}`),
        body: tp('day_clear_replies_text', answered),
        buttons: [{ value: 'clear', label: t('day_clear_replies_confirm'), primary: true }, { value: 'keep', label: t('day_clear_replies_keep') }],
      });
      if (!v) return;
      clear = v === 'clear';
    }
  }
  M.busy = true; repaintForm();
  let id;
  try {
    const team = await backend().manageTeam(ctx.team.id);
    id = await backend().saveDay(ctx, f, team.maxCalledUp);
    if (clear) await backend().clearDayReplies(id);
  } catch (e) {
    M.busy = false; repaintForm(); fail(e); return;
  }
  D.toast(t(f.id ? 'web_md_saved' : 'web_md_created'), 'ok');
  M.formKey = '';
  if (moved) {
    // Friendly's «Cambio de fecha» for the team group (WhatsApp, the team's language).
    const team = await backend().manageTeam(ctx.team.id).catch(() => ({ locale: 'es' }));
    const text = MD.movedMessage(ctx.team, { ...M.original, date: f.date, startsAt: MD.startOf(f) }, clear, MD.teamLang(team.locale));
    await choose({ title: t('web_md_moved_title'), body: t('web_md_moved_body'), buttons: [
      { value: 'wa', label: t('web_md_send_whatsapp'), primary: true, href: MD.whatsAppUrl(text) }, { value: 'no', label: t('web_md_not_now') }] });
  }
  // A new match goes straight to its call-up (DayEditOutcome.Saved(openCallupFor)).
  D.go(!f.id && MD.isMatch(f.kind) ? `#/t/${ctx.team.id}/callup/${id}` : `#/t/${ctx.team.id}/day/${id}`);
}

async function onDelete() {
  const ctx = M.ctx, f = M.form;
  if (!f?.id || !confirm(t('day_delete_confirm'))) return;
  M.busy = true; repaintForm();
  try { await backend().deleteDay(f.id); } catch (e) { M.busy = false; repaintForm(); fail(e); return; }
  M.formKey = '';
  D.toast(t('web_md_deleted'), 'ok');
  D.go(`#/t/${ctx.team.id}/mdays?m=cal`);
}

// ---------- Call-up ----------

/** `#/t/<team>/callup/<day>`: pick who goes, confirm and send it (CallupEditScreen + Friendly «Confirmar y enviar»). */
export async function callupPage(route, token) {
  const ctx = await D.teamCtx(route.teamId);
  if (!ctx) return null;
  const [perms, det, team, kits] = await Promise.all([
    myPerms(backend(), ctx), backend().dayDetail(ctx, route.dayId), backend().manageTeam(ctx.team.id), backend().teamKits(ctx).catch(() => []),
  ]);
  if (token !== D.S.token) return null;
  const tid = ctx.team.id;
  const shell = (body) => D.teamShell(ctx, 'manage', `${backFor(route, tid, `#/t/${tid}/day/${route.dayId}`)}<h2 class="h page-title">${esc(t('callup_edit_title'))}</h2>${body}`);
  if (!det?.day) return shell(empty(t('match_not_found')));
  if (!MD.isMatch(det.day.kind)) return shell(`<p class="neutral">${esc(t('web_md_only_matches'))}</p>`);
  if (!can(perms, 'callups') || ctx.frozen) return shell(notAllowed());
  const key = `${tid}:${route.dayId}`;
  const players = MD.callupPlayers(det.players, det.callupIds);
  if (M.cu.key !== key) {
    M.cu.key = key;
    M.cu.selected = MD.editorStart(det.callupIds.filter((id) => players.some((p) => p.id === id)), det.day.callupConfirmed, players, team.maxCalledUp, det.replies);
  }
  Object.assign(M.cu, { players, replies: det.replies, max: team.maxCalledUp, locale: team.locale, kits, day: det.day, perms, ctx, busy: false });
  return shell(`<div id="md-callup">${callupBody()}</div>`);
}

function callupBody() {
  const c = M.cu, d = c.day, ctx = c.ctx;
  const selected = c.selected.filter((id) => c.players.some((p) => p.id === id));
  const going = MD.selectGoing(c.players, c.replies, c.max);
  const keepers = MD.keepersGoing(c.players, selected, c.replies);
  const kitPick = canAny(c.perms, ['callups', 'calendar']) ? `<label class="field md-kit"><span>${esc(t('match_kit'))}</span><select data-md-kit>
      <option value="">${esc(t('web_md_kit_none'))}</option>
      ${MD.matchKits(c.kits).map((k) => `<option value="${attr(k.id)}" ${k.id === d.kitId ? 'selected' : ''}>${esc(k.name.trim())}</option>`).join('')}</select>
      ${(() => { const k = c.kits.find((x) => x.id === d.kitId); return k ? `<small class="muted md-kit-desc">${esc(MD.kitDescription(k, lang()).replace(/^[^(]*\(|\)$/g, ''))}</small>` : ''; })()}</label>` : '';
  const lineName = (l) => (l ? t(`pos_${l}`) : t('squad_players'));
  const groups = MD.groupByLine(c.players).map((g) => `<h3 class="label">${esc(lineName(g.line))}</h3><ul class="list">${g.players.map((p) => {
    const on = selected.includes(p.id);
    return `<li><label class="p md-pick ${on ? 'on' : ''}"><input type="checkbox" data-md-pick="${attr(p.id)}" ${on ? 'checked' : ''}>
      <span class="num">${p.shirtNumber ?? ''}</span><span class="name"><b>${esc(p.displayName)}</b>${p.injured ? ` <span class="tag small no">${esc(t('injured'))}</span>` : ''}
      ${replyText(c.replies[p.id])}</span></label></li>`;
  }).join('')}</ul>`).join('');
  return `<section class="card md-head"><b>${esc(versus(d, ctx.team))}</b><span>${esc(longDate(d.date))}${d.startsAt ? ` · ${esc(timeLine(d))}` : ''}</span>
      ${d.callupConfirmed ? `<span class="tag small">${esc(t('web_md_callup_done'))}</span>` : `<span class="tag small warn">${esc(t('match_callup_draft'))}</span>`}</section>
    ${kitPick}
    <section class="card md-counter"><div><b class="md-big">${esc(t('callup_counter', selected.length, c.max))}</b><small class="muted">${esc(t('callup_counter_caption'))}</small></div>
      ${selected.length ? `<button type="button" class="btn small" data-act="md-cu-clear">${esc(t('callup_clear_all'))}</button>` : ''}</section>
    <button type="button" class="btn block" data-act="md-cu-going" ${going.count ? '' : 'disabled'}>${esc(t('callup_select_going', going.count))}</button>
    ${selected.length ? `<p class="md-keepers ${keepers.length ? '' : 'warn-text'}">${esc(keepers.length ? t('match_keepers_going', keepers.map((p) => p.displayName).join(', ')) : t('match_no_keeper'))}</p>` : ''}
    ${c.players.length ? groups : empty(t('callup_no_players'))}
    <div class="md-actions ${d.callupConfirmed ? 'one' : ''}">
      ${d.callupConfirmed ? '' : `<button type="button" class="btn" data-act="md-cu-save" ${c.busy ? 'disabled' : ''}>${esc(t('callup_save'))}</button>`}
      <button type="button" class="btn primary" data-act="md-cu-send" ${c.busy || !selected.length ? 'disabled' : ''}>${esc(t('web_md_confirm_send'))}</button></div>`;
}

function repaintCallup() {
  const el = document.getElementById('md-callup');
  if (el) el.innerHTML = callupBody();
}

function onPick(input) {
  const r = MD.toggle(M.cu.selected, input.dataset.mdPick, M.cu.max);
  if (r.refused) { input.checked = false; D.toast(t('live_error_callup_limit')); return; }
  M.cu.selected = r.selected;
  repaintCallup();
}

async function onKit(select) {
  const c = M.cu;
  const kitId = select.value || null;
  try { await backend().setDayKit(c.day.id, kitId); c.day = { ...c.day, kitId }; repaintCallup(); D.toast(t('web_md_kit_saved'), 'ok'); } catch (e) { fail(e); select.value = c.day.kitId ?? ''; }
}

async function onCallupWrite(confirmIt) {
  const c = M.cu, ctx = c.ctx;
  if (c.busy) return;
  const ids = c.selected.filter((id) => c.players.some((p) => p.id === id));
  // «Confirmar y enviar» opens WhatsApp in the same tap (a window opened later is blocked by the browser).
  const win = confirmIt ? window.open('', '_blank') : null;
  c.busy = true; repaintCallup();
  try {
    await backend().setCallup(ctx, c.day.id, ids, confirmIt);
  } catch (e) {
    win?.close();
    c.busy = false; repaintCallup(); fail(e); return;
  }
  c.key = '';
  if (!confirmIt) { D.toast(t('web_md_callup_saved'), 'ok'); D.go(`#/t/${ctx.team.id}/day/${c.day.id}`); return; }
  const called = c.players.filter((p) => ids.includes(p.id));
  const kit = c.kits.find((k) => k.id === c.day.kitId) ?? null;
  const text = MD.callupMessage({ team: ctx.team, day: c.day, called, lang: MD.teamLang(c.locale), ground: where(c.day, ctx.team), kit, kits: c.kits, max: c.max });
  const url = MD.whatsAppUrl(text);
  D.toast(t('callup_confirmed'), 'ok');
  if (win) { win.opener = null; win.location.href = url; } else {
    await choose({ title: t('callup_confirmed'), body: t('web_md_wa_ready'), buttons: [{ value: 'wa', label: t('web_md_wa_open'), primary: true, href: url }, { value: 'no', label: t('web_md_not_now') }] });
  }
  D.go(`#/t/${ctx.team.id}/day/${c.day.id}`);
}

// ---------- Attendance ----------

/** `#/t/<team>/attendance/<day>`: Vino / Tarde / Faltó / Justif. per player (AttendanceScreen). */
export async function attendancePage(route, token) {
  const ctx = await D.teamCtx(route.teamId);
  if (!ctx) return null;
  const [perms, det, marks] = await Promise.all([myPerms(backend(), ctx), backend().dayDetail(ctx, route.dayId), backend().attendance(route.dayId)]);
  if (ctx.canFines === undefined) ctx.canFines = !ctx.frozen && can(perms, 'fines_manage') ? await backend().canApplyFines(ctx.team.id).catch(() => false) : false;
  if (token !== D.S.token) return null;
  const tid = ctx.team.id;
  const shell = (body) => D.teamShell(ctx, 'manage', `${backFor(route, tid, `#/t/${tid}/day/${route.dayId}`)}<h2 class="h page-title">${esc(t('attendance_title'))}</h2>${body}`);
  if (!det?.day) return shell(empty(t('match_not_found')));
  if (!can(perms, 'attendance') || ctx.frozen) return shell(notAllowed());
  const d = det.day;
  const list = MD.attendanceList(d, det.players, det.callupIds, det.replies);
  const byPlayer = Object.fromEntries(Object.entries(marks).map(([id, m]) => [id, m.mark]));
  const s = MD.summary(list.map((p) => p.id), byPlayer);
  const open = MD.canTakeAttendance(d, today(ctx));
  const fromReplies = MD.marksFromReplies(list, byPlayer, det.replies);
  const title = [kindLabel(d.kind), d.kind === 'training' ? '' : t('calendar_vs', d.rivalName || '—'), shortDate(d.date)].filter(Boolean).join(' · ');
  const markLabel = { present: 'att_present', late: 'att_late', absent: 'att_absent', justified: 'att_justified' };
  const rows = list.map((p) => {
    const m = marks[p.id]?.mark ?? null, came = m === 'present' || m === 'late';
    return `<li class="card md-att"><div class="md-att-who"><span class="num">${p.shirtNumber ?? ''}</span><span class="name"><b>${esc(p.displayName)}</b>${replyText(det.replies[p.id])}</span>
        ${came && open ? `<button type="button" class="chip ${marks[p.id]?.wrongKit ? 'on' : ''}" data-act="md-att-kit" data-p="${attr(p.id)}" aria-pressed="${!!marks[p.id]?.wrongKit}">${esc(t('att_wrong_kit'))}</button>` : ''}</div>
      <div class="md-marks" role="group" aria-label="${attr(t('web_md_mark_label', p.displayName))}">${MD.MARKS.map((k) => `<button type="button" class="md-mark ${k} ${m === k ? 'on' : ''}"
        data-act="md-att" data-p="${attr(p.id)}" data-v="${k}" aria-pressed="${m === k}" ${open ? '' : 'disabled'}>${esc(t(markLabel[k]))}</button>`).join('')}</div></li>`;
  }).join('');
  return shell(`<p class="md-title"><b>${esc(title)}</b></p>
    <div class="counts md-counts"><div class="count ok"><b>${s.present}</b><span>${esc(t('att_count_present'))}</span></div>
      <div class="count late"><b>${s.late}</b><span>${esc(t('att_count_late'))}</span></div>
      <div class="count no"><b>${s.absent}</b><span>${esc(t('att_count_absent'))}</span></div>
      <div class="count"><b>${s.justified}</b><span>${esc(t('att_count_justified'))}</span></div></div>
    ${!open ? `<p class="neutral">${esc(t('att_not_yet'))}</p>` : s.unmarked > 0 ? `<div class="md-rest"><b>${esc(tp('att_unmarked', s.unmarked))}</b>
      <button type="button" class="btn small" data-act="md-att-rest">${esc(t('att_mark_rest'))}</button></div>` : ''}
    ${open && Object.keys(fromReplies).length ? `<button type="button" class="btn block" data-act="md-att-replies">${esc(t('att_from_replies'))}</button>` : ''}
    ${list.length ? `<ul class="list md-att-list">${rows}</ul>` : empty(t(d.kind === 'training' ? 'callup_no_players' : 'att_empty'))}
    ${ctx.canFines && open && list.length ? `<button type="button" class="btn block" data-act="md-att-fines">${esc(t('att_apply_fines'))}</button>` : ''}`);
}

/** One write of the list, then the list again (no realtime on the web). */
async function attendanceWrite(el, write) {
  el.closest('main')?.querySelectorAll('[data-act^="md-att"]').forEach((b) => { b.disabled = true; });
  try { await write(); } catch (e) { fail(e); }
  D.render();
}

async function onAttendance(el, act) {
  const route = D.route();
  const ctx = await D.teamCtx(route.teamId);
  const dayId = route.dayId;
  if (act === 'md-att') {
    const marks = await backend().attendance(dayId);
    const next = MD.nextMark(marks[el.dataset.p]?.mark ?? null, el.dataset.v);
    return attendanceWrite(el, () => backend().setAttendance(ctx, dayId, el.dataset.p, next));
  }
  if (act === 'md-att-kit') return attendanceWrite(el, () => backend().setWrongKit(dayId, el.dataset.p, el.getAttribute('aria-pressed') !== 'true'));
  const [det, marks] = await Promise.all([backend().dayDetail(ctx, dayId), backend().attendance(dayId)]);
  const list = MD.attendanceList(det.day, det.players, det.callupIds, det.replies);
  const byPlayer = Object.fromEntries(Object.entries(marks).map(([id, m]) => [id, m.mark]));
  if (act === 'md-att-rest') {
    const rest = Object.fromEntries(list.filter((p) => !byPlayer[p.id]).map((p) => [p.id, 'present']));
    return attendanceWrite(el, () => backend().setAttendanceMany(ctx, dayId, rest));
  }
  if (act === 'md-att-replies') return attendanceWrite(el, () => backend().setAttendanceMany(ctx, dayId, MD.marksFromReplies(list, byPlayer, det.replies)));
  if (act === 'md-att-fines') {
    return attendanceWrite(el, async () => {
      const n = await backend().applyDayFines(dayId);
      D.toast(n > 0 ? tp('fines_applied', n) : t('fines_applied_none'), 'ok');
    });
  }
  return null;
}

// ---------- The day screen's buttons ----------

/** «Editar día», «Convocatoria», «Pasar lista» on a day for whoever may (MatchManageNav). */
export async function dayButtons(ctx, d) {
  const perms = await myPerms(backend(), ctx);
  if (ctx.frozen) return '';
  const tid = ctx.team.id;
  const b = [];
  if (can(perms, 'calendar') || (can(perms, 'delete_days') && !d.leagueFixtureId)) b.push(`<a class="btn small" href="#/t/${attr(tid)}/dayedit/${attr(d.id)}">${esc(t('match_edit_day'))}</a>`);
  if (MD.isMatch(d.kind) && can(perms, 'callups')) b.push(`<a class="btn small" href="#/t/${attr(tid)}/callup/${attr(d.id)}">${esc(t('match_edit_callup'))}</a>`);
  if (can(perms, 'attendance') && d.status !== 'cancelled' && d.status !== 'postponed') b.push(`<a class="btn small" href="#/t/${attr(tid)}/attendance/${attr(d.id)}">${esc(t('web_md_menu_attendance'))}</a>`);
  return b.length ? `<nav class="md-daybtns n${b.length}" aria-label="${attr(t('match_manage'))}">${b.join('')}</nav>` : '';
}

// ---------- Events ----------

/** Wires the screens' events on [root]; [deps] = what app.js lends (see D). */
export function install(root, deps) {
  D = deps;
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act^="md-"]');
    if (!el || el.disabled) return;
    const act = el.dataset.act;
    if (act === 'md-kind') { M.form = MD.setKind(M.form, el.dataset.v, MD.suggestedMatchday(M.days)); M.formError = ''; return repaintForm(); }
    if (act === 'md-side') { M.form = { ...M.form, homeAway: el.dataset.v }; return repaintForm(); }
    if (act === 'md-deadline') {
      const v = el.dataset.v;
      if (v !== 'other') M.form = { ...M.form, replyBy: v === 'none' ? null : MD.deadlineFor(M.form.date, Number(v)) };
      return repaintForm();
    }
    if (act === 'md-save') return onSave();
    if (act === 'md-delete') return onDelete();
    if (act === 'md-cu-clear') { M.cu.selected = []; return repaintCallup(); }
    if (act === 'md-cu-going') {
      const r = MD.selectGoing(M.cu.players, M.cu.replies, M.cu.max);
      M.cu.selected = r.selected;
      if (r.full) D.toast(t('live_error_callup_limit'));
      return repaintCallup();
    }
    if (act === 'md-cu-save') return onCallupWrite(false);
    if (act === 'md-cu-send') return onCallupWrite(true);
    if (act.startsWith('md-att')) return onAttendance(el, act);
    return null;
  });
  root.addEventListener('input', (e) => { if (e.target.dataset?.f && M.form) onField(e.target); });
  root.addEventListener('change', (e) => {
    if (e.target.dataset?.f === 'rivalId' || e.target.dataset?.f === 'date') onField(e.target);
    if (e.target.dataset?.f === 'startsAt' && M.repaintOnChange) { M.repaintOnChange = false; repaintForm(); }
    if (e.target.dataset?.mdPick !== undefined) onPick(e.target);
    if (e.target.dataset?.mdKit !== undefined) onKit(e.target);
  });
}

/** For tests: the state of the screens. */
export const _state = M;
