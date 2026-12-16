// «Gestión» › Multas and Tesorería (batch C), the web side of Android's FinesScreen, FineRulesScreen, TreasuryScreen,
// FeesScreen and LedgerScreen. Rules in logic/treasury.js; calls in data-supabase-money.js (demo: data-fake-money.js).
// Money is private: the sections show only with a fines / money permission (my_permissions), RLS returns everybody's
// rows only to those, and every action shows only with the permission Android asks for. What stays in Android: club
// cuotas (TeamClubCuotasScreen) and editing the «Cuotas habituales» templates. Every server value goes through esc() / attr().
import { t, tp, lang } from './i18n.js';
import { esc, attr, requiredLabel, requiredNote, shortDate, empty, kindLabel, ICON } from './ui.js';
import * as TR from './logic/treasury.js';
import { formatMoney } from './logic/money.js';
import { zoned } from './logic/time.js';
import { whatsappUrl } from './logic/manage.js';
import { registerManagePages, backToMenu, backLink } from './manage-menu.js';

const APP_NAME = 'Roots Club';
const TOP_DEBTORS = 5;
const PAST_DAYS = 30;

/**
 * Wires the money sections into «Gestión». [S] is the app state (backend, user, token), [render] draws the route again,
 * [sheet](draw, wire) opens a bottom sheet, [toast](text, kind) says what happened.
 */
export function installMoney({ root, S, render, toast, sheet }) {
  /** What the open section last read (the click handlers act on it). */
  const st = { ctx: null, data: null, players: [], names: new Map(), days: [], locale: 'es', busy: false, showAll: false, view: 'player', month: null, filter: 'all', focus: null };
  const current = (token) => token === S.token;
  const perms = () => st.ctx?.access?.perms ?? new Set();
  const money = (c) => formatMoney(c, st.ctx?.team.currency ?? 'EUR', lang());
  const nameOf = (id) => st.names.get(id) ?? '?';
  const errText = (e) => t(TR.errorKey(e?.kind));
  const today = () => zoned(new Date(), st.ctx?.team.timezone ?? 'Europe/Madrid').date;
  const dis = () => (st.busy ? 'disabled' : '');

  /** Everything a money page needs: the rows RLS lets me read, the squad (names; left players too) and the team language. */
  async function load(ctx, { days = false } = {}) {
    const [data, players, team, dayList] = await Promise.all([
      S.backend.treasury(ctx, ctx.access?.perms ?? new Set()), S.backend.roster(ctx),
      S.backend.manageTeam(ctx.team.id).catch(() => ({ locale: 'es' })),
      days ? S.backend.days(ctx).then((r) => r.days).catch(() => []) : Promise.resolve(st.days),
    ]);
    Object.assign(st, { ctx, data, players, locale: team.locale ?? 'es', names: new Map(players.map((p) => [p.id, p.displayName])) });
    if (days) {
      const now = today();
      st.days = dayList.filter((d) => d.date <= now && !['cancelled', 'postponed'].includes(d.status)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, PAST_DAYS);
    }
  }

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
      console.warn(e);
      toast(errText(e), 'error');
      return false;
    } finally {
      st.busy = false;
      render();
    }
  }

  /** A sheet's save: busy and error inside the sheet, closed and the page read again when it worked. */
  async function save(f, paint, close, run, okText) {
    if (f.busy) return;
    f.busy = true; f.error = ''; paint();
    try {
      const out = await run();
      close();
      toast(typeof okText === 'function' ? okText(out) : okText, 'ok');
      render();
    } catch (e) { console.warn(e); f.busy = false; f.error = errText(e); paint(); }
  }

  const locked = () => `<section class="card mn-locked"><b>${esc(t('treasury_locked_title'))}</b><p class="muted">${esc(t('treasury_locked_body'))}</p></section>`;
  const notAllowed = () => `<p class="empty">${esc(t('treasury_not_allowed'))}</p>`;
  const amountField = (name, label, value, required = true) => `<label class="field"><span>${required ? requiredLabel(label) : esc(label)}</span>
      <input name="${name}" inputmode="decimal" maxlength="10" autocomplete="off" ${required ? 'aria-required="true"' : ''} placeholder="0,00" value="${attr(value)}"></label>`;
  const textField = (name, label, value, max = 80) => `<label class="field"><span>${requiredLabel(label)}</span>
      <input name="${name}" maxlength="${max}" autocomplete="off" aria-required="true" value="${attr(value)}"></label>`;
  const errorLine = (f) => (f.error ? `<p class="error" role="alert">${esc(f.error)}</p>` : '');
  const actions = (label, f, ok = true) => `<div class="mg-two sheet-actions"><button type="button" class="btn" data-close>${esc(t('dialog_cancel'))}</button>
      <button class="btn primary" data-save ${f.busy || !ok ? 'disabled' : ''}>${esc(label)}</button></div>`;
  const playerOptions = (selected, placeholder) => `<option value="">${esc(placeholder)}</option>${st.players.filter((p) => p.active)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'es', { sensitivity: 'base' }))
    .map((p) => `<option value="${attr(p.id)}" ${p.id === selected ? 'selected' : ''}>${esc(p.shirtNumber != null ? `${p.displayName} · ${p.shirtNumber}` : p.displayName)}</option>`).join('')}`;
  const dayLabel = (d) => [shortDate(d.date), d.rivalName ? t('calendar_vs', d.rivalName) : kindLabel(d.kind)].join(' · ');

  // ---------- Multas ----------

  async function finesPage({ route, token, ctx }) {
    await load(ctx, { days: true });
    if (!current(token)) return null;
    const p = perms();
    const head = `${backToMenu(route.teamId)}<h2 class="h page-title">${esc(t('fines_title'))}</h2>`;
    if (!TR.seesAllFines(p)) return head + notAllowed();
    if (!st.data.features.fines) return head + locked();
    st.view = route.params?.get('v') === 'date' ? 'date' : 'player';
    const canAdd = TR.managesFines(p);
    const canCollect = TR.collectsFines(p);
    const tid = attr(route.teamId);
    const top = canAdd ? `<div class="mn-actions">
        <button type="button" class="btn primary" data-mn="add-fine" ${dis()}>${esc(t('fines_add'))}</button>
        <button type="button" class="btn" data-mn="apply-day" ${dis()}>${esc(t('fines_apply_day'))}</button>
        <a class="btn" href="#/t/${tid}/manage/rules">${esc(t('treasury_rules'))}</a></div>` : '';
    const segs = `<div class="segs" role="tablist">
        <a class="seg ${st.view === 'player' ? 'on' : ''}" href="#/t/${tid}/manage/fines" role="tab" aria-selected="${st.view === 'player'}">${esc(t('fines_by_player'))}</a>
        <a class="seg ${st.view === 'date' ? 'on' : ''}" href="#/t/${tid}/manage/fines?v=date" role="tab" aria-selected="${st.view === 'date'}">${esc(t('fines_by_date'))}</a></div>`;
    if (!st.data.fines.length) return `${head}${top}${segs}${empty(t('fines_empty'))}`;
    const line = (row, showPlayer) => fineLine(row, showPlayer, canCollect, canAdd || canCollect);
    const body = st.view === 'player'
      ? TR.finesByPlayer(st.data, nameOf).map((g) => `<section class="mn-group"><div class="mn-group-head"><b>${esc(g.name)}</b>
          <span class="${g.owed > 0 ? 'mn-owes' : 'mn-ok'}">${esc(g.owed > 0 ? t('fines_owes', money(g.owed)) : t('fines_all_paid'))}</span></div>
          <ul class="mn-list">${g.rows.map((r) => line(r, false)).join('')}</ul></section>`).join('')
      : `<ul class="mn-list mn-card">${TR.finesByDate(st.data, nameOf).map((r) => line(r, true)).join('')}</ul>`;
    return `${head}${top}${segs}${body}`;
  }

  /** One fine: reason, when (or paid on / part paid), amount and «Cobrar» / «Deshacer»; a tap opens its actions. */
  function fineLine(row, showPlayer, canCollect, opens) {
    const f = row.fine;
    const base = f.paid ? t('account_paid_on', shortDate(f.paidOn ?? f.date)) : showPlayer ? `${row.name} · ${shortDate(f.date)}` : shortDate(f.date);
    const caption = !f.paid && row.paidSoFar > 0 ? `${base} · ${t('fines_part_paid', money(row.paidSoFar), money(f.amount))}` : base;
    const text = showPlayer && f.paid ? `${row.name} · ${caption}` : caption;
    const info = `<span class="info"><b>${esc(f.reason)}</b><small>${esc(text)}</small></span>`;
    return `<li class="mn-line">
      ${opens ? `<button type="button" class="mn-open" data-mn="fine" data-id="${attr(f.id)}">${info}</button>` : `<div class="mn-open">${info}</div>`}
      <b class="amount ${f.paid ? 'paid mn-strike' : ''}">${esc(money(f.amount))}</b>
      ${canCollect ? `<button type="button" class="btn small ${f.paid ? '' : 'primary'} mn-act" data-mn="toggle-paid" data-id="${attr(f.id)}" ${dis()}>${esc(t(f.paid ? 'fines_undo' : 'treasury_paid'))}</button>` : ''}
    </li>`;
  }

  /** «+ Multa» (FineDialog): player, a rule (fills reason and amount) or by hand, date and an optional day. */
  function fineSheet() {
    const f = { playerId: '', reason: '', amount: '', date: today(), dayId: '', error: '', busy: false };
    const rules = st.data.rules.filter((r) => r.active);
    const ok = () => f.playerId && f.reason.trim() && f.amount.trim();
    sheet(() => `<form novalidate>
        <h2 class="h">${esc(t('fines_new'))}</h2>
        <label class="field"><span>${requiredLabel(t('money_player'))}</span><select name="player" aria-required="true">${playerOptions(f.playerId, t('money_pick_player'))}</select></label>
        ${rules.length ? `<fieldset class="pick"><legend class="label">${esc(t('fines_from_rule'))}</legend><div class="chips">
          ${rules.map((r) => `<button type="button" class="chip ${f.reason === r.label ? 'on' : ''}" data-rule="${attr(r.id)}" aria-pressed="${f.reason === r.label}">${esc(`${r.label} · ${money(r.amount)}`)}</button>`).join('')}</div></fieldset>` : ''}
        ${textField('reason', t('fines_reason'), f.reason)}
        ${amountField('amount', t('money_amount'), f.amount)}
        <label class="field"><span>${esc(t('money_date'))}</span><input type="date" name="date" value="${attr(f.date)}"></label>
        <label class="field"><span>${esc(t('fines_day'))}</span><select name="day"><option value="">${esc(t('fines_day_none'))}</option>
          ${st.days.map((d) => `<option value="${attr(d.id)}" ${d.id === f.dayId ? 'selected' : ''}>${esc(dayLabel(d))}</option>`).join('')}</select></label>
        ${requiredNote()}${errorLine(f)}${actions(t('dialog_save'), f, ok())}</form>`,
    (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      const keep = () => { f.playerId = form.player.value; f.reason = form.reason.value; f.amount = form.amount.value; f.date = form.date.value || today(); f.dayId = form.day.value; };
      const sync = () => { keep(); dlg.querySelector('[data-save]').disabled = f.busy || !ok(); };
      form.addEventListener('input', sync);
      form.addEventListener('change', sync);
      form.day.addEventListener('change', () => { const d = st.days.find((x) => x.id === form.day.value); if (d) { keep(); f.date = d.date; paint(); } });
      form.querySelectorAll('[data-rule]').forEach((b) => b.addEventListener('click', () => {
        keep();
        const r = rules.find((x) => x.id === b.dataset.rule);
        f.reason = r.label; f.amount = TR.amountInput(r.amount, lang()); paint();
      }));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        keep();
        if (!ok()) return;
        const amount = TR.parseAmount(f.amount);
        if (amount == null) { f.error = t('money_error_amount'); return paint(); }
        save(f, paint, close, () => S.backend.addFine(st.ctx, { playerId: f.playerId, reason: f.reason, amount, date: f.date, dayId: f.dayId || null }), t('web_money_fine_added'));
      });
    });
  }

  /** A fine's actions (FineActionsDialog): pay a part, pay what is left from his credit, delete. */
  function fineActions(fineId) {
    const p = perms();
    const f = { typing: false, amount: '', error: '', busy: false };
    sheet(() => {
      const fineRow = st.data.fines.find((x) => x.id === fineId);
      if (!fineRow) return '<form></form>';
      const row = TR.fineRow(fineRow, st.data, nameOf);
      const collect = TR.collectsFines(p) && st.data.features.treasury && !fineRow.paid;
      return `<form novalidate>
        <h2 class="h">${esc(fineRow.reason)}</h2>
        <p class="muted">${esc(`${row.name} · ${t('fines_left', money(row.remaining))}`)}</p>
        <div class="mn-stack">
        ${collect ? (f.typing ? `${amountField('amount', t('fines_part_amount'), f.amount)}${requiredNote()}
            <button class="btn primary block" data-save ${f.busy || !f.amount.trim() ? 'disabled' : ''}>${esc(t('fines_part_save'))}</button>`
          : `<button type="button" class="btn block" data-part>${esc(t('fines_part'))}</button>`) : ''}
        ${collect && row.credit > 0 ? `<button type="button" class="btn block" data-credit ${f.busy ? 'disabled' : ''}>${esc(t('fines_from_credit', money(Math.min(row.credit, row.remaining))))}</button>` : ''}
        ${TR.managesFines(p) ? `<button type="button" class="btn block danger-text" data-delete ${f.busy ? 'disabled' : ''}>${esc(t('fines_delete'))}</button>` : ''}
        </div>${errorLine(f)}
        <div class="sheet-actions"><button type="button" class="btn block" data-close>${esc(t('dialog_cancel'))}</button></div></form>`;
    }, (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      dlg.querySelector('[data-part]')?.addEventListener('click', () => { f.typing = true; paint(); setTimeout(() => form.amount?.focus(), 0); });
      form.amount?.addEventListener('input', () => { f.amount = form.amount.value; dlg.querySelector('[data-save]').disabled = f.busy || !f.amount.trim(); });
      dlg.querySelector('[data-credit]')?.addEventListener('click', () => save(f, paint, close, () => S.backend.payFromCredit(st.ctx, { fineId }), (used) => t('web_money_from_credit_done', money(used))));
      dlg.querySelector('[data-delete]')?.addEventListener('click', () => {
        const fineRow = st.data.fines.find((x) => x.id === fineId);
        if (!confirm(`${t('fines_delete_confirm', fineRow.reason, nameOf(fineRow.playerId))}\n${t('web_money_fine_delete_note')}`)) return;
        save(f, paint, close, () => S.backend.deleteFine(st.ctx, fineId), t('web_money_fine_deleted'));
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const amount = TR.parseAmount(f.amount);
        if (amount == null) { f.error = t('money_error_amount'); return paint(); }
        save(f, paint, close, () => S.backend.payFine(st.ctx, fineId, amount, today()), t('web_money_payment_saved'));
      });
    });
  }

  /** «Aplicar multas del día»: which past day (late without warning and wrong kit, never twice). */
  function applySheet() {
    const f = { busy: false, error: '' };
    sheet(() => `<form novalidate><h2 class="h">${esc(t('fines_apply_pick'))}</h2>
        ${st.days.length ? `<div class="mn-stack">${st.days.map((d) => `<button type="button" class="btn block mn-day" data-day="${attr(d.id)}" ${f.busy ? 'disabled' : ''}>${esc(dayLabel(d))}</button>`).join('')}</div>` : empty(t('fines_apply_no_days'))}
        ${errorLine(f)}<div class="sheet-actions"><button type="button" class="btn block" data-close>${esc(t('dialog_cancel'))}</button></div></form>`,
    (dlg, paint, close) => {
      dlg.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => save(f, paint, close, () => S.backend.applyDayFines(b.dataset.day),
        (n) => (n ? tp('fines_applied', n, n) : t('fines_applied_none')))));
    });
  }

  // ---------- Reglas de multas ----------

  async function rulesPage({ route, token, ctx }) {
    await load(ctx);
    if (!current(token)) return null;
    const head = `${backLink(`#/t/${route.teamId}/manage/fines`, t('fines_title'))}<h2 class="h page-title">${esc(t('rules_title'))}</h2>`;
    if (!TR.managesFines(perms())) return head + notAllowed();
    if (!st.data.features.fines) return head + locked();
    const rules = TR.sortRules(st.data.rules);
    return `${head}<p class="note">${esc(t('rules_hint'))}</p>
      <button type="button" class="btn primary block" data-mn="rule" data-id="" ${dis()}>${esc(t('rules_add'))}</button>
      ${rules.length ? `<ul class="mn-list mn-card">${rules.map((r) => `<li class="mn-line">
        <button type="button" class="mn-open" data-mn="rule" data-id="${attr(r.id)}"><span class="info"><b>${esc(r.label)}</b>
          <small>${esc(`${t(`rule_kind_${r.kind}`)}${r.active ? '' : ` · ${t('web_money_rule_off')}`}`)}</small></span></button>
        <b class="amount mn-plain">${esc(money(r.amount))}</b>
        <label class="mn-switch"><input type="checkbox" data-mn="rule-active" data-id="${attr(r.id)}" ${r.active ? 'checked' : ''} ${dis()}><span>${esc(t('rules_active'))}</span></label>
      </li>`).join('')}</ul>` : empty(t('rules_empty'))}`;
  }

  /** New or edit a rule (RuleDialog): kind (a fixed one only once), label, amount, active; delete when editing. */
  function ruleSheet(rule) {
    const kinds = TR.freeKinds(st.data.rules, rule);
    const f = { kind: rule?.kind ?? kinds[0], label: rule?.label ?? '', amount: rule ? TR.amountInput(rule.amount, lang()) : '', active: rule?.active ?? true, error: '', busy: false };
    const hint = (k) => t({ late: 'rules_hint_late', wrong_kit: 'rules_hint_kit', custom: 'rules_hint_custom' }[k] ?? 'rules_hint_card');
    const ok = () => f.label.trim() && f.amount.trim();
    sheet(() => `<form novalidate>
        <h2 class="h">${esc(t(rule ? 'rules_edit' : 'rules_new'))}</h2>
        <fieldset class="pick"><legend class="label">${esc(t('rules_kind'))}</legend><div class="chips">
          ${kinds.map((k) => `<button type="button" class="chip ${f.kind === k ? 'on' : ''}" data-kind="${k}" aria-pressed="${f.kind === k}">${esc(t(`rule_kind_${k}`))}</button>`).join('')}</div>
          <small class="muted">${esc(hint(f.kind))}</small></fieldset>
        ${textField('label', t('rules_label'), f.label, 60)}
        ${amountField('amount', t('money_amount'), f.amount)}
        <label class="check"><input type="checkbox" name="active" ${f.active ? 'checked' : ''}><span>${esc(t('rules_active'))}</span></label>
        ${rule ? `<button type="button" class="btn block danger-text" data-delete ${f.busy ? 'disabled' : ''}>${esc(t('rules_delete'))}</button>` : ''}
        ${requiredNote()}${errorLine(f)}${actions(t('dialog_save'), f, ok())}</form>`,
    (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      const keep = () => { f.label = form.label.value; f.amount = form.amount.value; f.active = form.active.checked; };
      form.addEventListener('input', () => { keep(); dlg.querySelector('[data-save]').disabled = f.busy || !ok(); });
      form.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
        keep();
        const was = f.kind;
        f.kind = b.dataset.kind;
        // A fixed kind names itself until the person types another label.
        if (!f.label.trim() || (was !== 'custom' && f.label === t(`rule_kind_${was}`))) f.label = f.kind === 'custom' ? '' : t(`rule_kind_${f.kind}`);
        paint();
      }));
      dlg.querySelector('[data-delete]')?.addEventListener('click', () => {
        if (!confirm(t('web_money_rule_delete_confirm', rule.label))) return;
        save(f, paint, close, () => S.backend.deleteFineRule(st.ctx, rule.id), t('web_money_rule_deleted'));
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        keep();
        if (!ok()) return;
        const amount = TR.parseAmount(f.amount);
        if (amount == null) { f.error = t('money_error_amount'); return paint(); }
        const problem = TR.checkRule(f.kind, f.label, amount, st.data.rules, rule?.id ?? null);
        if (problem) { f.error = t(TR.errorKey(problem)); return paint(); }
        save(f, paint, close, () => S.backend.saveFineRule(st.ctx, { id: rule?.id ?? '', kind: f.kind, label: f.label, amount, active: f.active }, st.data.rules), t('web_money_rule_saved'));
      });
    });
  }

  // ---------- Tesorería ----------

  /** Kitty box: two big figures side by side, dark in both themes (KittyBox). */
  const kittyBox = (l1, v1, l2, v2) => `<section class="owe-card mn-kitty"><div><small>${esc(l1)}</small><b>${esc(v1)}</b></div><div><small>${esc(l2)}</small><b>${esc(v2)}</b></div></section>`;

  async function treasuryPage({ route, token, ctx }) {
    await load(ctx, { days: true });
    if (!current(token)) return null;
    const p = perms();
    const head = `${backToMenu(route.teamId)}<h2 class="h page-title">${esc(t('treasury_title'))}</h2>`;
    if (!TR.seesAllMoney(p)) return head + notAllowed();
    if (!st.data.features.treasury) return head + locked();
    const o = TR.overview(st.data, nameOf);
    const tid = attr(route.teamId);
    const shown = st.showAll ? o.debtors : o.debtors.slice(0, TOP_DEBTORS);
    const buttons = [
      TR.managesMoney(p) ? `<button type="button" class="btn primary" data-mn="charge" ${dis()}>${esc(t('treasury_action_fee'))}</button>` : '',
      TR.managesFines(p) ? `<button type="button" class="btn" data-mn="add-fine" ${dis()}>${esc(t('treasury_action_fine'))}</button>` : '',
      TR.managesMoney(p) ? `<button type="button" class="btn" data-mn="entry" data-type="expense" ${dis()}>${esc(t('treasury_action_expense'))}</button>` : '',
    ].filter(Boolean);
    const canUseCredit = TR.settles(p) || TR.managesMoney(p) || TR.collectsFines(p);
    const auto = o.autoRules.map((r) => `${r.label.toLowerCase()} ${money(r.amount)}`).join(', ');
    return `${head}
      ${kittyBox(t('treasury_balance'), money(o.balance), t('treasury_to_collect'), money(o.toCollect))}
      <p class="note">${esc(t('treasury_season_line', money(o.income), money(o.expense)))}${o.paidToCoach > 0 ? `<br>${esc(t('treasury_paid_to_coach', money(o.paidToCoach)))}` : ''}</p>
      ${buttons.length ? `<div class="mn-actions n${buttons.length}">${buttons.join('')}</div>` : ''}
      <section class="card mn-debtors"><div class="mn-group-head"><b class="label">${esc(t('treasury_debtors', o.debtors.length))}</b><b class="label">${esc(money(o.toCollect))}</b></div>
        ${o.debtors.length ? `<ul class="mn-list">${shown.map((d) => `<li class="mn-line">
          <div class="mn-open"><span class="info"><b>${esc(d.name)}</b><small>${esc(d.concepts)}</small>
            <a class="link mn-wa" href="${attr(whatsappUrl(TR.debtMessage(d.name, st.ctx.team.name, formatMoney(d.owed, st.ctx.team.currency, st.locale), d.concepts, st.locale, APP_NAME)))}" target="_blank" rel="noopener">${esc(t('whatsapp_remind_debt'))}</a></span></div>
          <b class="amount">${esc(money(d.owed))}</b>
          ${TR.settles(p) ? `<button type="button" class="btn small primary mn-act" data-mn="settle" data-id="${attr(d.playerId)}" ${dis()}>${esc(t('treasury_paid'))}</button>` : ''}
        </li>`).join('')}</ul>` : `<p class="muted">${esc(t('treasury_nobody_owes'))}</p>`}
        ${o.debtors.length > TOP_DEBTORS ? `<button type="button" class="link mn-more" data-mn="show-all">${esc(st.showAll ? t('treasury_show_less') : t('treasury_show_all', o.debtors.length))}</button>` : ''}
        <p class="note">${esc(t('web_money_wa_hint'))}</p>
      </section>
      ${o.credits.length ? `<section class="card"><b class="label">${esc(t('treasury_credits'))}</b><p class="note">${esc(t('treasury_credits_hint'))}</p>
        <ul class="mn-list">${o.credits.map((c) => `<li class="mn-line"><div class="mn-open"><span class="info"><b>${esc(c.name)}</b></span></div>
          <b class="amount paid">${esc(money(c.amount))}</b>
          ${c.owes && canUseCredit ? `<button type="button" class="btn small mn-act" data-mn="use-credit" data-id="${attr(c.playerId)}" ${dis()}>${esc(t('treasury_use_credit'))}</button>` : ''}</li>`).join('')}</ul></section>` : ''}
      <section class="card mn-auto"><p>${esc(auto ? t('treasury_auto_fines', auto) : t('treasury_auto_none'))}</p>
        ${TR.managesFines(p) ? `<a class="link" href="#/t/${tid}/manage/rules">${esc(t('treasury_rules'))}</a>` : ''}</section>
      <nav class="mg-menu" aria-label="${attr(t('treasury_title'))}">
        ${TR.seesAllFines(p) ? `<a class="mg-row" href="#/t/${tid}/manage/fines"><span class="info"><b>${esc(t('fines_title'))}</b><small>${esc(tp('treasury_fines_hint', o.unpaidFines, o.unpaidFines))}</small></span>${ICON.chevron}</a>` : ''}
        <a class="mg-row" href="#/t/${tid}/manage/fees"><span class="info"><b>${esc(t('fees_title'))}</b><small>${esc(t('treasury_fees_hint'))}</small></span>${ICON.chevron}</a>
        <a class="mg-row" href="#/t/${tid}/manage/ledger"><span class="info"><b>${esc(t('ledger_title'))}</b><small>${esc(t('treasury_ledger_hint'))}</small></span>${ICON.chevron}</a>
      </nav>
      <p class="note">${esc(t('web_money_android'))}</p>`;
  }

  /** «Cobrar» a debtor: everything he owes paid today and into the kitty (confirmed). */
  function onSettle(playerId) {
    const d = TR.debtors(st.data, nameOf).find((x) => x.playerId === playerId);
    if (!d || !confirm(t('treasury_settle_confirm', money(d.owed), d.name))) return;
    act(() => S.backend.settlePlayer(st.ctx, playerId, today()), t('web_money_settled', d.name));
  }

  /** «Usar el saldo»: his credit pays his fines and fees, oldest first, until it runs out (pay_from_credit each). */
  function onUseCredit(playerId) {
    const plan = TR.creditPlan(playerId, st.data, perms());
    if (!plan.uses.length) return;
    let used = 0;
    act(async () => {
      for (const u of plan.uses) used += await S.backend.payFromCredit(st.ctx, u.kind === 'fine' ? { fineId: u.id } : { chargeId: u.id });
    }).then((ok) => { if (ok) toast(t('web_money_from_credit_done', money(used)), 'ok'); });
  }

  // ---------- Cuotas ----------

  async function feesPage({ route, token, ctx }) {
    await load(ctx);
    if (!current(token)) return null;
    const p = perms();
    const head = `${backLink(`#/t/${route.teamId}/manage/treasury`, t('treasury_title'))}<h2 class="h page-title">${esc(t('fees_title'))}</h2>`;
    if (!TR.seesAllMoney(p)) return head + notAllowed();
    if (!st.data.features.fees) return head + locked();
    const canEdit = TR.managesMoney(p);
    const groups = TR.feeGroups(st.data, nameOf, st.focus);
    const templates = st.data.templates;
    return `${head}
      ${canEdit ? `<button type="button" class="btn primary block" data-mn="charge" ${dis()}>${esc(t('fees_add'))}</button>` : ''}
      <section class="card"><b class="label">${esc(t('fees_templates'))}</b>
        ${templates.length ? `<ul class="mn-list">${templates.map((x) => `<li class="mn-line"><div class="mn-open"><span class="info"><b>${esc(x.name)}</b>
          <small>${esc(`${money(x.amount)} · ${x.dueDay ? t('fees_due_day', x.dueDay) : t('fees_no_due_short')}`)}</small></span></div>
          ${canEdit ? `<button type="button" class="btn small mn-act" data-mn="charge" data-template="${attr(x.id)}" ${dis()}>${esc(t('fees_charge'))}</button>` : ''}</li>`).join('')}</ul>`
        : `<p class="muted">${esc(t('fees_templates_empty'))}</p>`}
        <p class="note">${esc(t('web_money_templates_android'))}</p></section>
      ${groups.length ? groups.map((g) => feeGroup(g, canEdit)).join('') : empty(t('fees_empty'))}`;
  }

  function feeGroup(g, canEdit) {
    const pct = g.lines.length ? Math.round((g.paidCount / g.lines.length) * 100) : 0;
    return `<section class="card mn-fee">
      <div class="mn-group-head"><span class="info"><b>${esc(g.concept)}</b>${g.dueOn ? `<small>${esc(t('account_due_on', shortDate(g.dueOn)))}</small>` : ''}</span>
        <span class="mn-left"><small>${esc(t('fees_left'))}</small><b>${esc(money(g.left))}</b></span></div>
      <div class="mn-bar" role="img" aria-label="${attr(t('fees_paid_count', g.paidCount, g.lines.length))}"><span style="width:${pct}%"></span></div>
      <small class="muted">${esc(t('fees_paid_count', g.paidCount, g.lines.length))}</small>
      <ul class="mn-list">${g.lines.map((l) => `<li class="mn-line"><div class="mn-open"><span class="info"><b>${esc(l.name)}</b>
          ${!l.isPaid && l.paid > 0 ? `<small class="warn-text">${esc(t('fees_part_paid', money(l.paid), money(l.charge.amount)))}</small>` : ''}</span></div>
        <b class="amount ${l.isPaid ? 'paid' : ''}">${esc(money(l.isPaid ? l.charge.amount : l.remaining))}</b>
        ${l.isPaid ? `<span class="tag small mn-act">${esc(t('account_paid'))}</span>` : canEdit ? `<button type="button" class="btn small primary mn-act" data-mn="pay" data-id="${attr(l.charge.id)}" ${dis()}>${esc(t('fees_collect'))}</button>` : ''}
      </li>`).join('')}</ul></section>`;
  }

  /** «Poner una cuota» (ChargeDialog): concept, amount each, due date, the whole squad or some players. */
  function chargeSheet(templateId = null) {
    const tpl = st.data.templates.find((x) => x.id === templateId);
    const f = { concept: tpl?.name ?? '', amount: tpl ? TR.amountInput(tpl.amount, lang()) : '', dueOn: tpl ? TR.dueOn(tpl.dueDay, today()) ?? '' : '', all: true, picked: new Set(), error: '', busy: false };
    const squad = st.players.filter((p) => p.active).sort((a, b) => a.displayName.localeCompare(b.displayName, 'es', { sensitivity: 'base' }));
    const squadSize = TR.chargeTargets(null, squad).length;
    const ok = () => f.concept.trim() && f.amount.trim() && (f.all || f.picked.size > 0);
    sheet(() => `<form novalidate>
        <h2 class="h">${esc(t('fees_new'))}</h2>
        ${st.data.templates.length ? `<div class="chips">${st.data.templates.map((x) => `<button type="button" class="chip ${f.concept === x.name ? 'on' : ''}" data-tpl="${attr(x.id)}" aria-pressed="${f.concept === x.name}">${esc(x.name)}</button>`).join('')}</div>` : ''}
        ${textField('concept', t('fees_concept'), f.concept)}
        ${amountField('amount', t('fees_amount_each'), f.amount)}
        <label class="field"><span>${esc(t('fees_due'))}</span><input type="date" name="due" value="${attr(f.dueOn)}"><small>${esc(t('web_money_due_empty'))}</small></label>
        <div class="segs" role="radiogroup">
          <button type="button" class="seg ${f.all ? 'on' : ''}" data-all="1" role="radio" aria-checked="${f.all}">${esc(t('fees_whole_squad'))}</button>
          <button type="button" class="seg ${f.all ? '' : 'on'}" data-all="0" role="radio" aria-checked="${!f.all}">${esc(t('fees_choose'))}</button></div>
        ${f.all ? `<small class="muted">${esc(tp('fees_squad_count', squadSize, squadSize))}</small>` : `<div class="mn-pick">${squad.map((p) => `<label class="check"><input type="checkbox" data-p="${attr(p.id)}" ${f.picked.has(p.id) ? 'checked' : ''}><span>${esc(p.displayName)}</span></label>`).join('')}</div>`}
        ${requiredNote()}${errorLine(f)}${actions(t('fees_charge'), f, ok())}</form>`,
    (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      const keep = () => { f.concept = form.concept.value; f.amount = form.amount.value; f.dueOn = form.due.value; };
      const sync = () => { keep(); dlg.querySelector('[data-save]').disabled = f.busy || !ok(); };
      form.addEventListener('input', sync);
      form.querySelectorAll('[data-p]').forEach((c) => c.addEventListener('change', () => { if (c.checked) f.picked.add(c.dataset.p); else f.picked.delete(c.dataset.p); sync(); }));
      form.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', () => { keep(); f.all = b.dataset.all === '1'; paint(); }));
      form.querySelectorAll('[data-tpl]').forEach((b) => b.addEventListener('click', () => {
        const x = st.data.templates.find((y) => y.id === b.dataset.tpl);
        Object.assign(f, { concept: x.name, amount: TR.amountInput(x.amount, lang()), dueOn: TR.dueOn(x.dueDay, today()) ?? '' });
        paint();
      }));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        keep();
        if (!ok()) return;
        const amount = TR.parseAmount(f.amount);
        if (amount == null) { f.error = t('money_error_amount'); return paint(); }
        const playerIds = TR.chargeTargets(f.all ? null : [...f.picked], squad);
        st.focus = `${f.concept.trim()}|${f.dueOn || ''}`;
        save(f, paint, close, () => S.backend.chargeFee(st.ctx, { concept: f.concept, amount, dueOn: f.dueOn || null, playerIds }), (n) => tp('fees_charged', n, n));
      });
    });
  }

  /** «Cobrar» one fee (PaymentDialog): what is left, lower it for an instalment; income linked to the charge. */
  function paymentSheet(chargeId) {
    const c = st.data.charges.find((x) => x.id === chargeId);
    if (!c) return;
    const left = TR.chargeRemaining(c, st.data.ledger);
    const f = { amount: TR.amountInput(left, lang()), date: today(), error: '', busy: false };
    sheet(() => `<form novalidate>
        <h2 class="h">${esc(t('fees_payment_title', nameOf(c.playerId)))}</h2>
        <p class="muted">${esc(`${c.concept} · ${t('fees_payment_left', money(left), money(c.amount))}`)}</p>
        ${amountField('amount', t('money_amount'), f.amount)}
        <label class="field"><span>${esc(t('money_date'))}</span><input type="date" name="date" value="${attr(f.date)}"></label>
        <p class="note">${esc(t('fees_payment_hint'))}</p>
        ${requiredNote()}${errorLine(f)}${actions(t('fees_record'), f, !!f.amount.trim())}</form>`,
    (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      form.addEventListener('input', () => { f.amount = form.amount.value; f.date = form.date.value || today(); dlg.querySelector('[data-save]').disabled = f.busy || !f.amount.trim(); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const amount = TR.parseAmount(f.amount);
        const problem = amount == null ? 'bad_amount' : TR.checkPayment(amount, left);
        if (problem) { f.error = t(TR.errorKey(problem)); return paint(); }
        save(f, paint, close, () => S.backend.recordChargePayment(st.ctx, chargeId, amount, f.date), t('web_money_payment_saved'));
      });
    });
  }

  // ---------- Caja ----------

  const monthLabel = (ym) => new Intl.DateTimeFormat(lang() === 'en' ? 'en-GB' : 'es-ES', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`));

  async function ledgerPage({ route, token, ctx }) {
    await load(ctx);
    if (!current(token)) return null;
    const p = perms();
    const head = `${backLink(`#/t/${route.teamId}/manage/treasury`, t('treasury_title'))}<h2 class="h page-title">${esc(t('ledger_title'))}</h2>`;
    if (!TR.seesAllMoney(p)) return head + notAllowed();
    if (!st.data.features.treasury) return head + locked();
    const canEdit = TR.managesMoney(p);
    const months = TR.months(st.data.ledger);
    if (st.month && !months.includes(st.month)) st.month = null;
    const v = TR.ledgerView(st.data.ledger, st.month, st.filter);
    const chip = (value, label) => `<button type="button" class="chip ${String(st.month) === String(value) ? 'on' : ''}" data-mn="month" data-v="${attr(value ?? '')}" aria-pressed="${String(st.month) === String(value)}">${esc(label)}</button>`;
    const seg = (value, label) => `<button type="button" class="seg ${st.filter === value ? 'on' : ''}" data-mn="filter" data-v="${value}" aria-pressed="${st.filter === value}">${esc(label)}</button>`;
    const sign = (e) => (e.type === 'income' ? '+' : e.type === 'expense' ? '−' : '');
    return `${head}
      ${kittyBox(t('treasury_balance'), money(st.data.balance ?? TR.kittyBalance(st.data.ledger)), t('ledger_net_shown'), money(v.income - v.expense))}
      <p class="note">${esc(t('treasury_season_line', money(v.income), money(v.expense)))}</p>
      ${canEdit ? `<button type="button" class="btn primary block" data-mn="entry" data-type="income" ${dis()}>${esc(t('ledger_add'))}</button>` : ''}
      <div class="chips mn-months">${chip(null, t('ledger_all_months'))}${months.map((m) => chip(m, monthLabel(m))).join('')}</div>
      <div class="segs">${seg('all', t('ledger_filter_all'))}${seg('income', t('ledger_filter_income'))}${seg('expense', t('ledger_filter_expense'))}</div>
      ${v.rows.length ? `<ul class="mn-list mn-card">${v.rows.map(({ entry: e, balanceAfter }) => {
    const sub = [t(`cat_${e.category}`), shortDate(e.date), e.playerId ? nameOf(e.playerId) : ''].filter(Boolean).join(' · ');
    const info = `<span class="info"><b>${esc(e.concept)}</b><small>${esc(sub)}</small></span>`;
    return `<li class="mn-line">${canEdit ? `<button type="button" class="mn-open" data-mn="entry-del" data-id="${attr(e.id)}">${info}</button>` : `<div class="mn-open">${info}</div>`}
          <span class="mn-right"><b class="amount ${e.type === 'income' ? 'paid' : e.type === 'transfer' ? 'mn-plain' : ''}">${esc(`${sign(e)}${money(e.amount)}`)}</b>
          <small class="muted">${esc(t('ledger_balance_after', money(balanceAfter)))}</small></span></li>`;
  }).join('')}</ul>` : empty(t('ledger_empty'))}
      ${canEdit && v.rows.length ? `<p class="note">${esc(t('web_money_ledger_tap'))}</p>` : ''}`;
  }

  /** «Nuevo apunte» (EntryDialog): income or expense, category, concept, amount, date, an optional player. */
  function entrySheet(type = 'expense') {
    const f = { type, category: type === 'income' ? 'other' : 'referee', concept: '', amount: '', date: today(), playerId: '', error: '', busy: false };
    const ok = () => f.concept.trim() && f.amount.trim();
    const cats = TR.CATEGORIES;
    sheet(() => `<form novalidate>
        <h2 class="h">${esc(t('ledger_new'))}</h2>
        <div class="segs" role="radiogroup">${['income', 'expense'].map((x) => `<button type="button" class="seg ${f.type === x ? 'on' : ''}" data-type="${x}" role="radio" aria-checked="${f.type === x}">${esc(t(`ledger_${x}`))}</button>`).join('')}</div>
        <fieldset class="pick"><legend class="label">${esc(t('ledger_category'))}</legend><div class="chips">
          ${cats.map((c) => `<button type="button" class="chip ${f.category === c ? 'on' : ''}" data-cat="${c}" aria-pressed="${f.category === c}">${esc(t(`cat_${c}`))}</button>`).join('')}</div></fieldset>
        ${f.category === 'credit' ? `<p class="note">${esc(t('web_money_credit_hint'))}</p>` : ''}
        ${textField('concept', t('fees_concept'), f.concept)}
        ${amountField('amount', t('money_amount'), f.amount)}
        <label class="field"><span>${esc(t('money_date'))}</span><input type="date" name="date" value="${attr(f.date)}"></label>
        <label class="field"><span>${esc(t('ledger_player'))}</span><select name="player">${playerOptions(f.playerId, t('ledger_no_player'))}</select></label>
        ${requiredNote()}${errorLine(f)}${actions(t('dialog_save'), f, ok())}</form>`,
    (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      const keep = () => { f.concept = form.concept.value; f.amount = form.amount.value; f.date = form.date.value || today(); f.playerId = form.player.value; };
      const sync = () => { keep(); dlg.querySelector('[data-save]').disabled = f.busy || !ok(); };
      form.addEventListener('input', sync);
      form.addEventListener('change', sync);
      form.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => { keep(); f.type = b.dataset.type; paint(); }));
      form.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { keep(); f.category = b.dataset.cat; paint(); }));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        keep();
        if (!ok()) return;
        const amount = TR.parseAmount(f.amount);
        if (amount == null) { f.error = t('money_error_amount'); return paint(); }
        save(f, paint, close, () => S.backend.addLedgerEntry(st.ctx, { type: f.type, category: f.category, concept: f.concept, amount, date: f.date, playerId: f.playerId || null }), t('web_money_entry_saved'));
      });
    });
  }

  function onDeleteEntry(entryId) {
    const e = st.data.ledger.find((x) => x.id === entryId);
    if (!e || !confirm(t('ledger_delete_confirm', e.concept))) return;
    act(() => S.backend.deleteLedgerEntry(st.ctx, entryId), t('web_money_entry_deleted'));
  }

  // ---------- Events ----------

  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-mn]');
    if (!el || !root.contains(el) || el.disabled || !st.data) return;
    const id = el.dataset.id;
    switch (el.dataset.mn) {
      case 'add-fine': fineSheet(); break;
      case 'apply-day': applySheet(); break;
      case 'fine': fineActions(id); break;
      case 'toggle-paid': {
        const f = st.data.fines.find((x) => x.id === id);
        if (f) act(() => S.backend.setFinePaid(st.ctx, id, !f.paid, today()), t(f.paid ? 'web_money_fine_unpaid' : 'web_money_fine_paid'));
        break;
      }
      case 'rule': ruleSheet(id ? st.data.rules.find((r) => r.id === id) ?? null : null); break;
      case 'settle': onSettle(id); break;
      case 'use-credit': onUseCredit(id); break;
      case 'show-all': st.showAll = !st.showAll; render(); break;
      case 'charge': chargeSheet(el.dataset.template ?? null); break;
      case 'pay': paymentSheet(id); break;
      case 'entry': entrySheet(el.dataset.type); break;
      case 'entry-del': onDeleteEntry(id); break;
      case 'month': st.month = el.dataset.v || null; render(); break;
      case 'filter': st.filter = el.dataset.v; render(); break;
      default:
    }
  });
  root.addEventListener('change', (e) => {
    const el = e.target.closest('[data-mn="rule-active"]');
    if (!el || !st.data) return;
    const r = st.data.rules.find((x) => x.id === el.dataset.id);
    if (r) act(() => S.backend.saveFineRule(st.ctx, { ...r, active: el.checked }, st.data.rules), t('web_money_rule_saved'));
  });

  registerManagePages({ fines: finesPage, rules: rulesPage, treasury: treasuryPage, fees: feesPage, ledger: ledgerPage });
}
