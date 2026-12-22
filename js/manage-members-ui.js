// «Gestión» › Miembros, Plantilla and Invitar (batch A), the web side of Android's MembersScreen, SquadScreen /
// PlayerEditScreen / PhotoReviews and the invite dialog. Rules in logic/manage.js; calls in data-supabase-manage.js.
// What stays in Android: roles and permissions, handing the admin over, a player's photo, staff flag, join date and
// private data. Every value from the server goes through esc() / attr().
import { t, tp, lang } from './i18n.js';
import { esc, attr, requiredLabel, requiredNote } from './ui.js';
import * as MG from './logic/manage.js';
import { registerManagePages, backToMenu } from './manage-menu.js';

const APP_NAME = 'Roots Club';

/**
 * Wires the three sections into «Gestión». [S] is the app state (backend, user, token), [render] draws the route again,
 * [sheet](draw, wire) opens a bottom sheet, [toast](text, kind) says what happened.
 */
export function installManage({ root, S, render, toast, sheet }) {
  /** What the open section last read (the click handlers act on it). */
  const st = { ctx: null, members: [], players: [], photos: {}, code: '', busy: false };
  const current = (token) => token === S.token;
  const errText = (e) => t(MG.errorKey(e?.kind));
  const access = () => st.ctx?.access ?? { roles: [], perms: new Set() };
  const playerById = () => new Map(st.players.map((p) => [p.id, p]));

  /** One write: busy while it runs, then the page is read again; a refusal is said in a toast. */
  async function act(run, okText) {
    if (st.busy) return false;
    st.busy = true;
    render();
    try {
      await run();
      if (okText) toast(okText, 'ok');
      return true;
    } catch (e) {
      toast(errText(e), 'error');
      return false;
    } finally {
      st.busy = false;
      render();
    }
  }

  // ---------- Miembros ----------

  async function membersPage({ route, token, ctx }) {
    const [list, players] = await Promise.all([S.backend.manageMembers(ctx, S.user.id), S.backend.roster(ctx)]);
    if (!current(token)) return null;
    Object.assign(st, { ctx, members: list, players });
    const pending = list.filter((m) => m.status === 'pending');
    const active = list.filter((m) => m.status === 'active');
    return `${backToMenu(route.teamId)}<h2 class="h page-title">${esc(t('members_title'))}</h2>
      ${pending.length ? `<h3 class="label">${esc(t('members_requests', pending.length))}</h3><ul class="mg-list">${pending.map(pendingRow).join('')}</ul>` : ''}
      <h3 class="label">${esc(t('members_active', active.length))}</h3><ul class="mg-list">${active.map(activeRow).join('')}</ul>
      <p class="note">${esc(t('web_manage_android'))}</p>`;
  }

  const nameOf = (m, player = null) => MG.memberName(m, player) ?? t('members_no_name');
  const avatar = (name) => `<span class="mg-av" aria-hidden="true">${esc(MG.initials(name))}</span>`;
  const playerLabel = (p) => (p.shirtNumber != null ? `${p.shirtNumber} · ${p.fullName}` : p.fullName);

  function approvalLine(plan) {
    if (plan.kind === 'plays_as') return t('members_plays_as', playerLabel(plan.player));
    if (plan.kind === 'taken') return t('members_quick_taken', plan.asked, plan.wearer?.displayName ?? '');
    return plan.number != null ? t('members_quick_new', plan.number, plan.name) : t('members_quick_new_no_number', plan.name);
  }

  /** A request: what «Aprobar» will do in one tap, «Cambiar» for the full form, Rechazar / Aprobar. */
  function pendingRow(m) {
    const plan = MG.quickApproval(m, st.players, st.members);
    const name = nameOf(m);
    return `<li class="mg-member">
      <div class="mg-who">${avatar(name)}<div class="info"><b>${esc(name)}</b>
        <small class="${plan.kind === 'taken' ? 'warn-text' : ''}">${esc(approvalLine(plan))}</small>
        <button type="button" class="link mg-change" data-mg="change" data-id="${attr(m.userId)}" ${st.busy ? 'disabled' : ''}>${esc(t('members_quick_change'))}</button></div></div>
      <div class="mg-two">
        <button type="button" class="btn small" data-mg="reject" data-id="${attr(m.userId)}" ${st.busy ? 'disabled' : ''}>${esc(t('members_reject'))}</button>
        <button type="button" class="btn small primary" data-mg="approve" data-id="${attr(m.userId)}" ${st.busy ? 'disabled' : ''}>${esc(t('members_approve'))}</button>
      </div></li>`;
  }

  /** An active member: name (· Tú), roles, «Juega como …» and, when I may, «Quitar del equipo». */
  function activeRow(m) {
    const player = m.playerId ? playerById().get(m.playerId) : null;
    const name = nameOf(m, player);
    const roles = m.roles.map((r) => t(`role_${r}`)).join(' · ') || t('members_no_roles');
    const a = access();
    return `<li class="mg-member${m.isMe ? ' me' : ''}">
      <div class="mg-who">${avatar(name)}<div class="info"><b>${esc(m.isMe ? `${name} · ${t('members_you')}` : name)}</b>
        <small class="${MG.isAdmin(m.roles) ? 'mg-admin' : ''}">${esc(roles)}</small>
        ${player ? `<small>${esc(t('members_plays_as', playerLabel(player)))}</small>` : ''}</div></div>
      ${MG.showRemove(a.roles, a.perms, m) ? `<button type="button" class="btn small danger-text mg-remove" data-mg="remove" data-id="${attr(m.userId)}" ${st.busy ? 'disabled' : ''}>${esc(t('member_remove'))}</button>` : ''}
    </li>`;
  }

  const memberOf = (userId) => st.members.find((m) => m.userId === userId);

  /** «Aprobar»: one tap as Android's quickApprove; a worn number asks for another one first. */
  function onApprove(m) {
    const plan = MG.quickApproval(m, st.players, st.members);
    if (plan.kind === 'taken') return numberSheet(m, plan);
    const go = plan.kind === 'plays_as' ? { playerId: plan.player.id } : { create: { name: plan.name, number: plan.number } };
    return act(() => S.backend.approveMember(st.ctx, m, go), t('members_quick_approved', nameOf(m)));
  }

  /** The asked number is worn: only the number, required, starting at the first free one (NumberAskDialog). */
  function numberSheet(m, plan) {
    const d = { number: plan.firstFree != null ? String(plan.firstFree) : '', error: '', busy: false };
    sheet(() => `<form novalidate>
        <h2 class="h">${esc(t('member_approve_title', nameOf(m)))}</h2>
        <p>${esc(t('members_quick_taken_hint', plan.asked, plan.wearer?.displayName ?? ''))}</p>
        <label class="field"><span>${requiredLabel(t('player_number'))}</span>
          <input name="number" inputmode="numeric" maxlength="2" autocomplete="off" aria-required="true" placeholder="${attr(t('player_number_hint'))}" value="${attr(d.number)}"></label>
        ${requiredNote()}
        ${d.error ? `<p class="error" role="alert">${esc(d.error)}</p>` : ''}
        <div class="mg-two sheet-actions"><button type="button" class="btn" data-close>${esc(t('dialog_cancel'))}</button>
          <button class="btn primary" data-save ${d.busy || !d.number ? 'disabled' : ''}>${esc(t('members_approve'))}</button></div></form>`,
    (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      form.number.addEventListener('input', () => {
        form.number.value = MG.numberInput(form.number.value); d.number = form.number.value; d.error = '';
        dlg.querySelector('[data-save]').disabled = d.busy || !d.number;
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (d.busy || !d.number) return;
        const n = MG.parseNumber(d.number);
        const problem = MG.checkNewShirt(n, st.players);
        if (problem) { d.error = t(MG.errorKey(problem)); return paint(); }
        d.busy = true; paint();
        try {
          await S.backend.approveMember(st.ctx, m, { create: { name: plan.name, number: n } });
          close();
          toast(t('members_quick_approved', nameOf(m)), 'ok');
          render();
        } catch (err) { d.busy = false; d.error = errText(err); paint(); }
      });
    });
  }

  /** «Cambiar»: who they play as (suggested, a new record, none or another free record); roles stay «Jugador». */
  function approveSheet(m) {
    const f = { ...MG.approvalForm(m, st.players, st.members), error: '', busy: false };
    const options = MG.linkOptions(m, st.players, st.members);
    const label = (o) => {
      if (o.value === 'new') return t('member_link_new');
      if (o.value === 'none') return t('member_link_none');
      return o.suggested ? t('member_link_suggested', playerLabel(o.player)) : playerLabel(o.player);
    };
    const asked = m.join ? [m.join.name, m.join.shirtNumber != null ? t('members_join_number', m.join.shirtNumber) : ''].filter(Boolean).join(' · ') : '';
    sheet(() => `<form novalidate>
        <h2 class="h">${esc(t('member_approve_title', nameOf(m)))}</h2>
        ${m.join ? `<div class="mg-asked"><small>${esc(t('members_join_asked'))}</small><b>${esc(asked || '—')}</b></div>` : ''}
        <fieldset class="pick"><legend class="label">${esc(t('member_link'))}</legend>
          ${options.map((o) => `<label class="opt"><input type="radio" name="link" value="${attr(o.value)}" ${f.link === o.value ? 'checked' : ''}><span>${esc(label(o))}</span></label>
          ${o.value === 'new' && f.link === 'new' ? `<div class="mg-new"><label class="field"><span>${requiredLabel(t('player_name'))}</span><input name="pname" maxlength="60" autocomplete="off" aria-required="true" value="${attr(f.name)}"></label>
            <label class="field"><span>${esc(t('player_number'))}</span><input name="number" inputmode="numeric" maxlength="2" autocomplete="off" placeholder="${attr(t('player_number_hint'))}" value="${attr(f.number)}"></label>
            ${requiredNote()}</div>` : ''}`).join('')}
        </fieldset>
        <p class="note">${esc(t('web_approve_as_player'))}</p>
        ${f.error ? `<p class="error" role="alert">${esc(f.error)}</p>` : ''}
        <div class="mg-two sheet-actions"><button type="button" class="btn" data-close>${esc(t('dialog_cancel'))}</button>
          <button class="btn primary" ${f.busy ? 'disabled' : ''}>${esc(t('members_approve'))}</button></div></form>`,
    (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      const keep = () => { if (form.pname) f.name = form.pname.value; if (form.number) f.number = form.number.value; };
      form.querySelectorAll('input[name="link"]').forEach((r) => r.addEventListener('change', () => { keep(); f.link = r.value; f.error = ''; paint(); }));
      form.number?.addEventListener('input', () => { form.number.value = MG.numberInput(form.number.value); });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (f.busy) return;
        keep();
        if (f.link === 'new' && !f.name.trim()) { f.error = t('manage_error_name_empty'); return paint(); }
        const plan = MG.checkApproval(f, m, st.players, st.members);
        if (plan.error) { f.error = t(MG.errorKey(plan.error)); return paint(); }
        f.busy = true; paint();
        try {
          await S.backend.approveMember(st.ctx, m, plan);
          close();
          toast(t('members_quick_approved', nameOf(m)), 'ok');
          render();
        } catch (err) { f.busy = false; f.error = errText(err); paint(); }
      });
    });
  }

  function onReject(m) {
    if (!confirm(t('member_reject_confirm', nameOf(m)))) return;
    act(() => S.backend.rejectMember(m), t('web_member_rejected'));
  }

  function onRemove(m) {
    const a = access();
    const why = MG.checkRemove(a.roles, a.perms, st.members, m.userId);
    if (why) { toast(t(MG.errorKey(why)), 'error'); return; }
    const player = m.playerId ? playerById().get(m.playerId) : null;
    if (!confirm(t('member_remove_confirm', nameOf(m, player), st.ctx.team.name))) return;
    act(() => S.backend.removeMember(m), t('web_member_removed', nameOf(m, player)));
  }

  // ---------- Plantilla ----------

  async function squadPage({ route, token, ctx }) {
    const [players, photos] = await Promise.all([S.backend.roster(ctx), S.backend.pendingPhotos(ctx).catch(() => ({}))]);
    if (!current(token)) return null;
    Object.assign(st, { ctx, players, photos });
    const g = MG.rosterGroups(players);
    const section = (title, list) => (list.length ? `<h3 class="label">${esc(title)} · ${list.length}</h3><ul class="mg-list">${list.map(playerRow).join('')}</ul>` : '');
    const reviews = Object.entries(photos).map(([id, path]) => ({ player: players.find((p) => p.id === id), path })).filter((r) => r.player);
    return `${backToMenu(route.teamId)}<h2 class="h page-title">${esc(t('nav_squad'))}</h2>
      ${reviews.length ? photoCard(reviews) : ''}
      <button type="button" class="btn primary block" data-mg="player" data-id="" ${st.busy ? 'disabled' : ''}>${esc(t('player_add'))}</button>
      ${section(t('squad_players'), g.players)}${section(t('squad_staff'), g.staff)}${section(t('squad_inactive'), g.inactive)}
      ${players.length ? '' : `<p class="empty">${esc(t('squad_empty_body_staff'))}</p>`}
      <p class="note">${esc(t('web_manage_squad_android'))}</p>`;
  }

  function playerRow(p) {
    const detail = p.position.trim() || (p.line ? t(`pos_${p.line}`) : '');
    return `<li><button type="button" class="mg-player" data-mg="player" data-id="${attr(p.id)}">
      <span class="num">${p.shirtNumber ?? ''}</span>
      <span class="info"><b>${esc(p.displayName)}${p.isCaptain ? ' <span class="cap" title="C">C</span>' : ''}</b>${detail ? `<small>${esc(detail)}</small>` : ''}</span>
      ${p.injured ? `<span class="tag no small">${esc(t('injured'))}</span>` : ''}
      <svg class="ico chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></li>`;
  }

  /** «Fotos por aprobar» (0035): now and new, Rechazar / Aprobar. */
  function photoCard(reviews) {
    const face = (p, path) => (path
      ? `<span class="crest mg-photo" data-crest="${attr(path)}" data-colour="${attr(st.ctx.team.colour)}" data-initials="${attr(MG.initials(p.fullName))}" data-size="64"><span class="mg-av big" aria-hidden="true">${esc(MG.initials(p.fullName))}</span></span>`
      : `<span class="mg-av big" aria-hidden="true">${esc(MG.initials(p.fullName))}</span>`);
    return `<section class="card mg-photos"><p class="label">${esc(t('photo_reviews_title'))}</p><p class="note">${esc(t('photo_reviews_hint'))}</p>
      ${reviews.map(({ player: p, path }) => `<div class="mg-review"><b>${esc(p.displayName)}</b>
        <div class="mg-faces"><figure>${face(p, p.photoPath)}<figcaption>${esc(t('photo_review_now'))}</figcaption></figure>
          <figure>${face(p, path)}<figcaption>${esc(t('photo_review_new'))}</figcaption></figure></div>
        <div class="mg-two"><button type="button" class="btn small" data-mg="photo" data-ok="0" data-id="${attr(p.id)}" ${st.busy ? 'disabled' : ''}>${esc(t('photo_review_reject'))}</button>
          <button type="button" class="btn small primary" data-mg="photo" data-ok="1" data-id="${attr(p.id)}" ${st.busy ? 'disabled' : ''}>${esc(t('photo_review_approve'))}</button></div></div>`).join('')}
      <p class="note">${esc(t('photo_review_note'))}</p></section>`;
  }

  /** Add ([p] null) or edit a player: the fields Android's form has that the web edits. */
  function playerSheet(p) {
    const f = { ...MG.playerForm(p), error: '', busy: false };
    const check = (name, label, hint) => `<label class="check mg-check"><input type="checkbox" name="${name}" ${f[name] ? 'checked' : ''}><span>${esc(label)}<small>${esc(hint)}</small></span></label>`;
    sheet(() => `<form novalidate>
        <h2 class="h">${esc(t(p ? 'player_edit_title' : 'player_new_title'))}</h2>
        <label class="field"><span>${requiredLabel(t('player_name'))}</span><input name="pname" maxlength="60" autocomplete="off" aria-required="true" value="${attr(f.name)}"></label>
        <label class="field"><span>${esc(t('player_nickname'))}</span><input name="nickname" maxlength="30" autocomplete="off" value="${attr(f.nickname)}"></label>
        <label class="field"><span>${esc(t('player_number'))}</span><input name="number" inputmode="numeric" maxlength="2" autocomplete="off" placeholder="${attr(t('player_number_hint'))}" value="${attr(f.number)}"></label>
        <label class="field"><span>${esc(t('player_position'))}</span><input name="position" maxlength="40" autocomplete="off" placeholder="${attr(t('player_position_hint'))}" value="${attr(f.position)}"></label>
        <fieldset class="pick"><legend class="label">${esc(t('player_line'))}</legend><div class="mg-lines">
          ${MG.LINES.map((l) => `<button type="button" class="chip${f.line === l ? ' on' : ''}" data-line="${l}" aria-pressed="${f.line === l}">${esc(t(`pos_${l}`))}</button>`).join('')}</div></fieldset>
        ${check('captain', t('captain'), t('player_captain_hint'))}
        ${check('injured', t('injured'), t('player_injured_hint'))}
        ${check('active', t('player_active'), t('player_active_hint'))}
        <p class="note">${esc(t('web_manage_squad_android'))}</p>
        ${requiredNote()}
        ${f.error ? `<p class="error" role="alert">${esc(f.error)}</p>` : ''}
        <div class="mg-two sheet-actions"><button type="button" class="btn" data-close>${esc(t('dialog_cancel'))}</button>
          <button class="btn primary" ${f.busy ? 'disabled' : ''}>${esc(t('dialog_save'))}</button></div></form>`,
    (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      const keep = () => {
        f.name = form.pname.value; f.nickname = form.nickname.value; f.number = form.number.value; f.position = form.position.value;
        f.captain = form.captain.checked; f.injured = form.injured.checked; f.active = form.active.checked;
      };
      form.number.addEventListener('input', () => { form.number.value = MG.numberInput(form.number.value); });
      form.querySelectorAll('[data-line]').forEach((b) => b.addEventListener('click', () => { keep(); f.line = f.line === b.dataset.line ? null : b.dataset.line; paint(); }));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (f.busy) return;
        keep();
        const problem = MG.checkPlayer(MG.draftOf(f), p?.id ?? null, st.players);
        if (problem) { f.error = t(MG.errorKey(problem)); return paint(); }
        f.busy = true; f.error = ''; paint();
        // «¿Dar de baja?» (0070): only when he would leave call-ups to come.
        if (p && MG.leaving(p.active, f.active)) {
          const n = await S.backend.upcomingCallups(st.ctx, p.id).catch(() => 0);
          if (n > 0 && !confirm(tp('player_leave_confirm', n, n))) { f.busy = false; return paint(); }
        }
        try {
          await S.backend.savePlayer(st.ctx, p?.id ?? null, f);
          close();
          toast(t('web_player_saved'), 'ok');
          render();
        } catch (err) { f.busy = false; f.error = errText(err); paint(); }
      });
      if (!p) setTimeout(() => form.pname.focus(), 0);
    });
  }

  // ---------- Invitar ----------

  const shareText = (ctx, code) => MG.joinMessage(t('invite_share_text', ctx.team.name, APP_NAME), MG.webBase(location), code, lang());

  async function invitePage({ route, token, ctx }) {
    const code = await S.backend.inviteCode(ctx);
    if (!current(token)) return null;
    Object.assign(st, { ctx, code });
    const can = MG.canRegenerateCode(ctx.access?.perms ?? new Set());
    return `${backToMenu(route.teamId)}<h2 class="h page-title">${esc(t('invite_title', ctx.team.name))}</h2>
      <section class="card mg-invite"><p>${esc(t('settings_invite_hint'))}</p>
        ${code ? `<button type="button" class="mg-code" data-mg="copy-code" aria-label="${attr(`${t('invite_tap_to_copy')}: ${code}`)}">${esc(code)}</button>
        <small class="muted">${esc(t('invite_tap_to_copy'))}</small>
        <a class="btn primary block" href="${attr(MG.whatsappUrl(shareText(ctx, code)))}" target="_blank" rel="noopener">${esc(t('web_invite_whatsapp'))}</a>
        <button type="button" class="btn block" data-mg="copy-link">${esc(t('web_invite_copy_link'))}</button>` : ''}
        ${can ? `<button type="button" class="btn block danger-text" data-mg="new-code" ${st.busy ? 'disabled' : ''}>${esc(t('settings_invite_new_action'))}</button>` : ''}
      </section>`;
  }

  async function copy(text, okKey) {
    try { await navigator.clipboard.writeText(text); toast(t(okKey), 'ok'); } catch { toast(t('web_copy_failed'), 'error'); }
  }

  function onNewCode() {
    if (!confirm(t('settings_invite_new_confirm'))) return;
    let code = '';
    act(async () => { code = await S.backend.regenerateInviteCode(st.ctx); }).then((ok) => { if (ok && code) toast(t('web_invite_new_done', code), 'ok'); });
  }

  // ---------- Events ----------

  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-mg]');
    if (!el || !root.contains(el) || el.disabled) return;
    const id = el.dataset.id;
    switch (el.dataset.mg) {
      case 'approve': { const m = memberOf(id); if (m) onApprove(m); break; }
      case 'change': { const m = memberOf(id); if (m) approveSheet(m); break; }
      case 'reject': { const m = memberOf(id); if (m) onReject(m); break; }
      case 'remove': { const m = memberOf(id); if (m) onRemove(m); break; }
      case 'player': playerSheet(id ? st.players.find((p) => p.id === id) ?? null : null); break;
      case 'photo': {
        const ok = el.dataset.ok === '1';
        act(() => S.backend.reviewPhoto(id, ok), t(ok ? 'web_photo_approved' : 'web_photo_rejected'));
        break;
      }
      case 'copy-code': copy(st.code, 'web_copied_code'); break;
      case 'copy-link': copy(MG.joinUrl(MG.webBase(location), st.code), 'web_copied_link'); break;
      case 'new-code': onNewCode(); break;
      default:
    }
  });

  registerManagePages({ members: membersPage, squad: squadPage, invite: invitePage });

  /** The menu's counts: pending requests next to «Miembros», photos waiting next to «Plantilla». */
  async function badges(ctx, items) {
    const out = {};
    const ids = new Set(items.map((i) => i.id));
    if (ids.has('members')) out.members = (await S.backend.manageMembers(ctx, S.user.id)).filter((m) => m.status === 'pending').length;
    if (ids.has('squad')) out.squad = Object.keys(await S.backend.pendingPhotos(ctx).catch(() => ({}))).length;
    return out;
  }
  return { badges };
}
