// Demo «Gestión» › Multas and Tesorería: the same calls as data-supabase-money.js over in-memory rows shaped like the
// tables (fines, fine_rules, fee_templates, charges, ledger_entries), with what the server does on its own: RLS (each
// player reads only his own money; 0013 / 0025 visibleTo), fine_settle, keep_paid_as_credit (a deleted fine's or fee's
// payments become the player's credit), pay_from_credit, team_balance and apply_day_fines. Part of the one demo dataset
// of data-fake-manage.js (same players, days and ?role=). Nothing is saved.
import * as TR from './logic/treasury.js';

/**
 * [w] = { d(n), later, online(), allowed(teamId, perm), permsOf(teamId), playerOf(teamId), me, attendance(), replies() }.
 * Sam (p1) owes 48 € (December fee, a yellow card, half his kit) and has 5 € of credit, like «Mis pagos» showed before.
 */
export function demoMoney(w) {
  const { d, later, online, allowed, permsOf, playerOf, me } = w;
  let seq = 0;
  const id = (p) => `${p}${++seq}`;
  const squad = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11', 'p12', 'p13', 'p14'];

  const rules = [
    { id: 'fr1', team_id: 't1', code: 'late', label: 'Llegar tarde', amount: 1, active: true },
    { id: 'fr2', team_id: 't1', code: 'wrong_kit', label: 'Sin equipación', amount: 1, active: true },
    { id: 'fr3', team_id: 't1', code: 'yellow', label: 'Tarjeta amarilla', amount: 3, active: true },
    { id: 'fr4', team_id: 't1', code: 'red', label: 'Tarjeta roja', amount: 10, active: true },
    { id: 'fr5', team_id: 't1', code: 'custom_1', label: 'Móvil en la charla', amount: 2, active: true },
    { id: 'fr6', team_id: 't1', code: 'double_yellow', label: 'Doble amarilla', amount: 5, active: false },
  ];
  const templates = [
    { id: 'ft1', team_id: 't1', season_id: 's1', name: 'Cuota mensual', amount: 25, due_day: 5 },
    { id: 'ft2', team_id: 't1', season_id: 's1', name: 'Equipación', amount: 40, due_day: null },
    { id: 'ft3', team_id: 't1', season_id: 's1', name: 'Ropa de paseo', amount: 30, due_day: null },
  ];
  const fine = (o) => ({ team_id: 't1', season_id: 's1', day_id: null, rule_code: null, paid: false, paid_on: null, ...o });
  let fines = [
    fine({ id: 'f1', player_id: 'p1', date: d(-6), reason: 'Tarjeta amarilla', amount: 3, rule_code: 'yellow' }),
    fine({ id: 'f2', player_id: 'p3', date: d(-8), reason: 'Llegar tarde', amount: 1, rule_code: 'late' }),
    fine({ id: 'f3', player_id: 'p3', date: d(-8), reason: 'Sin equipación', amount: 1, rule_code: 'wrong_kit', paid: true, paid_on: d(-5) }),
    fine({ id: 'f4', player_id: 'p7', date: d(-15), reason: 'Tarjeta roja', amount: 10, rule_code: 'red' }),
    fine({ id: 'f5', player_id: 'p10', date: d(-1), reason: 'Llegar tarde', amount: 1, rule_code: 'late' }),
    fine({ id: 'f6', player_id: 'p5', date: d(-20), reason: 'Móvil en la charla', amount: 2, rule_code: 'custom_1', paid: true, paid_on: d(-18) }),
    fine({ id: 'f7', player_id: 'p11', date: d(-3), reason: 'Tarjeta amarilla', amount: 3, rule_code: 'yellow' }),
  ];
  const charge = (o) => ({ team_id: 't1', season_id: 's1', category: 'fee', club_id: null, recorded_by: 'u-boss', ...o });
  let charges = [
    ...squad.map((p) => charge({ id: `cn-${p}`, player_id: p, date: d(-50), concept: 'Cuota de noviembre', amount: 25, due_on: d(-40) })),
    ...squad.map((p) => charge({ id: `cd-${p}`, player_id: p, date: d(-20), concept: 'Cuota de diciembre', amount: 25, due_on: d(10) })),
    ...['p1', 'p12', 'p13'].map((p) => charge({ id: `ce-${p}`, player_id: p, date: d(-40), concept: 'Equipación', amount: 40, due_on: d(-30) })),
  ];
  const entry = (o) => ({ team_id: 't1', season_id: 's1', player_id: null, fine_id: null, charge_id: null, recorded_by: 'u-boss', ...o });
  const feePaid = (p, c, amount, date) => entry({ id: id('l'), date, type: 'income', category: 'fee', concept: c, amount, player_id: p, charge_id: `${c === 'Equipación' ? 'ce' : c.includes('nov') ? 'cn' : 'cd'}-${p}` });
  let ledger = [
    ...squad.filter((p) => !['p8', 'p11'].includes(p)).map((p, i) => feePaid(p, 'Cuota de noviembre', 25, d(-38 + (i % 4)))),
    entry({ id: 'l-coach', date: d(-30), type: 'expense', category: 'coach', concept: 'Entrenador · noviembre', amount: 100 }),
    entry({ id: 'l-mat', date: d(-45), type: 'expense', category: 'material', concept: 'Balones y conos', amount: 30 }),
    feePaid('p1', 'Equipación', 20, d(-28)),
    feePaid('p13', 'Equipación', 40, d(-29)),
    entry({ id: 'l-f6', date: d(-18), type: 'income', category: 'fine', concept: 'Móvil en la charla', amount: 2, player_id: 'p5', fine_id: 'f6' }),
    entry({ id: 'l-pitch', date: d(-14), type: 'expense', category: 'pitch', concept: 'Alquiler del campo', amount: 60 }),
    entry({ id: 'l-f4', date: d(-12), type: 'income', category: 'fine', concept: 'Tarjeta roja', amount: 4, player_id: 'p7', fine_id: 'f4' }),
    entry({ id: 'l-cr1', date: d(-12), type: 'income', category: 'credit', concept: 'A cuenta', amount: 5, player_id: 'p1' }),
    entry({ id: 'l-cr2', date: d(-10), type: 'income', category: 'credit', concept: 'A cuenta (multa quitada)', amount: 3, player_id: 'p9' }),
    ...['p2', 'p4', 'p5'].map((p) => feePaid(p, 'Cuota de diciembre', 25, d(-9))),
    feePaid('p6', 'Cuota de diciembre', 10, d(-8)),
    entry({ id: 'l-ref', date: d(-7), type: 'expense', category: 'referee', concept: 'Árbitro jornada 9', amount: 45 }),
    entry({ id: 'l-f3', date: d(-5), type: 'income', category: 'fine', concept: 'Sin equipación', amount: 1, player_id: 'p3', fine_id: 'f3' }),
  ];

  // ---- What the server does on its own ----
  const teamOfRow = (rows, rowId) => rows.find((r) => r.id === rowId)?.team_id;
  const mapped = (teamId) => TR.treasury({
    fines: fines.filter((r) => r.team_id === teamId), charges: charges.filter((r) => r.team_id === teamId),
    ledger: ledger.filter((r) => r.team_id === teamId), rules: rules.filter((r) => r.team_id === teamId), templates: templates.filter((r) => r.team_id === teamId),
  });
  /** fine_settle: payments reaching the amount pay the fine (paid_on = the last one), fewer unpay it. */
  function settle(fineId) {
    const row = fines.find((f) => f.id === fineId);
    if (!row) return;
    const s = TR.settleFine(TR.fine(row), ledger.map(TR.ledgerEntry).filter(Boolean));
    Object.assign(row, { paid: s.paid, paid_on: s.paidOn });
  }
  const insertEntry = (row) => { ledger.push(entry({ id: id('l'), ...row, amount: Number(row.amount) })); if (row.fine_id) settle(row.fine_id); };
  /** keep_paid_as_credit: a fine or fee that goes leaves its income as the player's credit; transfers go back to it. */
  function keepAsCredit(column, rowId, concept) {
    ledger = ledger.filter((l) => !(l[column] === rowId && l.type === 'transfer'));
    for (const l of ledger.filter((x) => x[column] === rowId && x.type === 'income')) Object.assign(l, { [column]: null, category: 'credit', concept });
  }
  const today = () => d(0);

  return {
    async treasury(ctx) {
      const teamId = ctx.team.id;
      const all = mapped(teamId);
      const visible = TR.visibleTo({ ...all, balance: TR.kittyBalance(all.ledger) }, permsOf(teamId), playerOf(teamId));
      return later({ ...visible, features: { fines: true, fees: true, treasury: true } });
    },
    /** account_items rows of one team (the view), for «Mis pagos». */
    accountRows(teamId) {
      const data = mapped(teamId);
      return [...new Set([...data.fines, ...data.charges].map((x) => x.playerId))].flatMap((p) => TR.accountItems(p, data).map((i) => ({
        team_id: teamId, season_id: 's1', player_id: p, kind: i.kind === 'fine' ? 'fine' : 'charge', id: i.id, date: i.kind === 'fee' ? charges.find((c) => c.id === i.id).date : i.date,
        due_on: i.kind === 'fee' ? charges.find((c) => c.id === i.id).due_on : null, concept: i.concept, amount: i.amount / 100,
        paid_amount: i.paidAmount / 100, paid: !!i.paidOn, paid_on: i.paidOn,
      })));
    },
    creditOf(playerId) { return TR.creditOf(playerId, ledger.map(TR.ledgerEntry).filter(Boolean)) / 100; },

    // ---- Fines ----
    async addFine(ctx, draft) {
      online();
      allowed(ctx.team.id, 'fines_manage');
      const problem = TR.checkText(draft.reason) ?? TR.checkAmount(draft.amount);
      if (problem) throw Object.assign(new Error(problem), { kind: problem });
      fines.push(fine({ id: id('f'), team_id: ctx.team.id, ...TR.fineWrite(ctx.team.id, draft), amount: draft.amount / 100 }));
      return later(null);
    },
    async deleteFine(ctx, fineId) {
      online();
      allowed(teamOfRow(fines, fineId), 'fines_manage');
      keepAsCredit('fine_id', fineId, 'A cuenta (multa quitada)');
      fines = fines.filter((f) => f.id !== fineId);
      return later(null);
    },
    async setFinePaid(ctx, fineId, paid, on) {
      online();
      allowed(teamOfRow(fines, fineId), 'fines_collect');
      const row = fines.find((f) => f.id === fineId);
      if (!row || row.paid === paid) return later(null);
      const f = TR.fine(row);
      if (paid) {
        const left = Math.max(0, f.amount - TR.finePaid(fineId, ledger.map(TR.ledgerEntry).filter(Boolean)));
        Object.assign(row, { paid: true, paid_on: on });
        if (left > 0) insertEntry(TR.fineIncome(row.team_id, f, left, on, me));
      } else {
        Object.assign(row, { paid: false, paid_on: null });
        ledger = ledger.filter((l) => !(l.fine_id === fineId && ['income', 'transfer'].includes(l.type)));
      }
      return later(null);
    },
    async payFine(ctx, fineId, amount, on) {
      online();
      allowed(teamOfRow(fines, fineId), 'fines_collect');
      const f = TR.fine(fines.find((x) => x.id === fineId));
      const problem = TR.checkPayment(amount, TR.fineRemaining(f, ledger.map(TR.ledgerEntry).filter(Boolean)));
      if (problem) throw Object.assign(new Error(problem), { kind: problem });
      insertEntry(TR.fineIncome(ctx.team.id, f, amount, on, me));
      return later(null);
    },
    /** pay_from_credit: a transfer (the kitty does not change) of min(what is left, his credit). */
    async payFromCredit(ctx, { fineId = null, chargeId = null }) {
      online();
      allowed(ctx.team.id, fineId ? 'fines_collect' : 'money_manage');
      const all = ledger.map(TR.ledgerEntry).filter(Boolean);
      const row = fineId ? fines.find((f) => f.id === fineId) : charges.find((c) => c.id === chargeId);
      const left = fineId ? TR.fineRemaining(TR.fine(row), all) : TR.chargeRemaining(TR.charge(row), all);
      const use = Math.min(left, TR.creditOf(row.player_id, all));
      if (use <= 0) throw Object.assign(new Error('not_allowed'), { kind: 'not_allowed' });
      const concept = fineId ? `Multa: ${row.reason} (de su saldo)` : `${row.concept || 'Cuota'} (de su saldo)`;
      insertEntry({ team_id: ctx.team.id, date: today(), type: 'transfer', category: fineId ? 'fine' : 'fee', concept, amount: use / 100, player_id: row.player_id, fine_id: fineId, charge_id: chargeId });
      return later(use);
    },

    // ---- Fine rules ----
    async saveFineRule(ctx, r, list) {
      online();
      allowed(ctx.team.id, 'fines_manage');
      const editing = r.id ? list.find((x) => x.id === r.id) : null;
      const problem = TR.checkRule(r.kind, r.label, r.amount, list, r.id || null);
      if (problem) throw Object.assign(new Error(problem), { kind: problem });
      const values = { ...TR.ruleWrite(ctx.team.id, r, TR.ruleCode(r.kind, editing, list)), amount: r.amount / 100 };
      if (editing) Object.assign(rules.find((x) => x.id === r.id), values);
      else rules.push({ id: id('fr'), ...values });
      return later(null);
    },
    async deleteFineRule(ctx, ruleId) {
      online();
      allowed(ctx.team.id, 'fines_manage');
      rules.splice(rules.findIndex((x) => x.id === ruleId), 1);
      return later(null);
    },

    // ---- Fees ----
    async chargeFee(ctx, { concept, amount, dueOn, playerIds }) {
      online();
      allowed(ctx.team.id, 'money_manage');
      const problem = TR.checkText(concept) ?? TR.checkAmount(amount);
      if (problem) throw Object.assign(new Error(problem), { kind: problem });
      const rows = TR.chargeWrites(ctx.team.id, playerIds, concept, amount, dueOn, today(), me);
      if (!rows.length) throw Object.assign(new Error('no_players'), { kind: 'no_players' });
      for (const row of rows) charges.push(charge({ id: id('c'), ...row, amount: amount / 100 }));
      return later(rows.length);
    },
    async recordChargePayment(ctx, chargeId, amount, on) {
      online();
      allowed(ctx.team.id, 'money_manage');
      const c = TR.charge(charges.find((x) => x.id === chargeId));
      const problem = TR.checkPayment(amount, TR.chargeRemaining(c, ledger.map(TR.ledgerEntry).filter(Boolean)));
      if (problem) throw Object.assign(new Error(problem), { kind: problem });
      insertEntry(TR.chargePayment(ctx.team.id, c, amount, on, me));
      return later(null);
    },
    async settlePlayer(ctx, playerId, on) {
      online();
      allowed(ctx.team.id, 'money_manage');
      allowed(ctx.team.id, 'fines_collect');
      for (const f of fines.filter((x) => x.team_id === ctx.team.id && x.player_id === playerId && !x.paid)) await this.setFinePaid(ctx, f.id, true, on);
      const all = ledger.map(TR.ledgerEntry).filter(Boolean);
      for (const c of charges.filter((x) => x.team_id === ctx.team.id && x.player_id === playerId).map(TR.charge)) {
        const left = TR.chargeRemaining(c, all);
        if (left > 0) await this.recordChargePayment(ctx, c.id, left, on);
      }
      return later(null);
    },

    // ---- Ledger ----
    async addLedgerEntry(ctx, draft) {
      online();
      allowed(ctx.team.id, 'money_manage');
      const problem = TR.checkText(draft.concept) ?? TR.checkAmount(draft.amount);
      if (problem) throw Object.assign(new Error(problem), { kind: problem });
      insertEntry(TR.ledgerWrite(ctx.team.id, draft, me));
      return later(null);
    },
    async deleteLedgerEntry(ctx, entryId) {
      online();
      allowed(ctx.team.id, 'money_manage');
      const row = ledger.find((l) => l.id === entryId);
      ledger = ledger.filter((l) => l.id !== entryId);
      if (row?.fine_id) settle(row.fine_id);
      return later(null);
    },

    /** apply_day_fines(day): late not warned and not justified, wrong kit of who came; never the same rule twice. */
    applyDayFines(teamId, dayId, date) {
      const active = new Map(rules.filter((r) => r.team_id === teamId && r.active).map((r) => [r.code, r]));
      let put = 0;
      const add = (playerId, code) => {
        const r = active.get(code);
        if (!r || fines.some((f) => f.day_id === dayId && f.player_id === playerId && f.rule_code === code)) return;
        fines.push(fine({ id: id('f'), team_id: teamId, player_id: playerId, date, reason: r.label, amount: r.amount, day_id: dayId, rule_code: code }));
        put += 1;
      };
      for (const a of w.attendance().filter((x) => x.day_id === dayId)) {
        const warned = w.replies().some((r) => r.day_id === dayId && r.player_id === a.player_id && r.reply === 'late');
        if (a.status === 'late' && !a.justified && !warned) add(a.player_id, 'late');
        if (a.wrong_kit && a.status !== 'absent') add(a.player_id, 'wrong_kit');
      }
      return put;
    },
  };
}
