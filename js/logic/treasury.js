// «Gestión» › Multas and Tesorería (fees, payments, the kitty), ported from Android's domain/logic/TreasuryLogic.kt
// (TreasuryRules, MoneyInput, FinePayments, ChargePayments, Credit, Kitty, Accounts, FeeRules), Batch3Mapping
// (MoneyMapping) and WhatsAppMessages.debt. Amounts are cents (integers) everywhere, so totals never pick up float noise.
// Money is private: RLS returns everybody's rows only to those with the perm; the web only hides on top of it.
import { can, canAny } from './perms.js';
import { cents } from './money.js';

// ---- Who sees and writes what (TreasuryRules, 0013 role presets: admin / co_admin / treasurer have all five) ----

/** Everybody's fines: see, manage or collect them. */
export const seesAllFines = (perms) => canAny(perms, ['fines_view', 'fines_manage', 'fines_collect']);
/** Put and remove fines, fine rules, apply the day's fines. */
export const managesFines = (perms) => can(perms, 'fines_manage');
/** Mark fines paid or unpaid, part payments, pay from the credit (0016: putting fines is not collecting them). */
export const collectsFines = (perms) => can(perms, 'fines_collect');
/** The ledger, the fees, every player's debts and the kitty. */
export const seesAllMoney = (perms) => canAny(perms, ['money_view', 'money_manage']);
/** Ledger entries, fees and their payments. */
export const managesMoney = (perms) => can(perms, 'money_manage');
/** «Cobrar» a debtor: marks his fines paid and pays his fees, so both permissions. */
export const settles = (perms) => managesMoney(perms) && collectsFines(perms);

// ---- Rows (MoneyMapping) ----

export const RULE_KINDS = ['late', 'wrong_kit', 'yellow', 'double_yellow', 'red', 'custom'];
/** Any code that is not a fixed kind is a custom rule (`custom_1`, `custom_2`…). */
export const ruleKind = (code) => (RULE_KINDS.includes(code) && code !== 'custom' ? code : 'custom');

export const CATEGORIES = ['fee', 'credit', 'fine', 'referee', 'coach', 'pitch', 'kit', 'material', 'federation', 'food', 'other'];
export const LEDGER_TYPES = ['income', 'expense', 'transfer'];

const day = (v) => (v ? String(v).slice(0, 10) : null);

export function fine(row) {
  if (!row?.date) return null;
  return {
    id: row.id, playerId: row.player_id, date: day(row.date), reason: row.reason ?? '', amount: cents(row.amount),
    dayId: row.day_id ?? null, ruleCode: row.rule_code ?? null, paid: !!row.paid, paidOn: day(row.paid_on),
  };
}

export function charge(row) {
  if (!row?.date) return null;
  return { id: row.id, playerId: row.player_id, date: day(row.date), concept: row.concept ?? '', amount: cents(row.amount), dueOn: day(row.due_on) };
}

export function ledgerEntry(row) {
  if (!row?.date || !LEDGER_TYPES.includes(row.type)) return null;
  return {
    id: row.id, date: day(row.date), type: row.type, category: CATEGORIES.includes(row.category) ? row.category : 'other',
    concept: row.concept ?? '', amount: cents(row.amount), playerId: row.player_id ?? null, fineId: row.fine_id ?? null, chargeId: row.charge_id ?? null,
  };
}

export const rule = (row) => ({ id: row.id, code: row.code, kind: ruleKind(row.code), label: row.label ?? '', amount: cents(row.amount), active: row.active !== false });
export const template = (row) => ({ id: row.id, name: row.name ?? '', amount: cents(row.amount), dueDay: row.due_day ?? null });

/**
 * Everything RLS lets the person read, as Android's MoneyMapping.treasury: fines, fees and payments of every season
 * (debts carry on), the templates of the active season (and those without one), club cuotas left out (0051).
 */
export function treasury({ fines = [], charges = [], ledger = [], rules = [], templates = [], balance = null } = {}, seasonId = null) {
  return {
    fines: fines.map(fine).filter(Boolean),
    charges: charges.filter((c) => !c.club_id).map(charge).filter(Boolean),
    ledger: ledger.map(ledgerEntry).filter(Boolean),
    rules: rules.map(rule),
    templates: templates.filter((x) => !x.season_id || !seasonId || x.season_id === seasonId).map(template),
    balance: balance == null ? null : cents(balance),
  };
}

/**
 * What a select returns to this person (TreasuryRules.visibleTo, the RLS of 0013 / 0025): everybody's fines with a
 * fines perm, everybody's fees, ledger and kitty with a money one; otherwise only rows of their own player. A collector
 * also reads the payments of fines. Rules and templates every member reads. Used by the demo, which has no RLS.
 */
export function visibleTo(all, perms, myPlayerId) {
  const mine = (id) => !!myPlayerId && id === myPlayerId;
  const money = seesAllMoney(perms);
  return {
    ...all,
    fines: seesAllFines(perms) ? all.fines : all.fines.filter((f) => mine(f.player_id ?? f.playerId)),
    charges: money ? all.charges : all.charges.filter((c) => mine(c.player_id ?? c.playerId)),
    ledger: money ? all.ledger : all.ledger.filter((l) => mine(l.player_id ?? l.playerId) || ((l.fine_id ?? l.fineId) && ['income', 'transfer'].includes(l.type) && collectsFines(perms))),
    balance: money ? all.balance : null,
  };
}

// ---- Amounts typed by hand (MoneyInput) ----

/** numeric(10,2). */
export const MAX = 9999999999;

/** "12", "12,5", "12.50" → cents; anything else (letters, three decimals, negative) → null. */
export function parseAmount(text) {
  const clean = String(text ?? '').trim().replace(/\s/g, '');
  const m = /^(\d{1,8})(?:[.,](\d{0,2}))?$/.exec(clean);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** What goes back into a field: "12", "12,5" (no trailing zeros; comma in Spanish). */
export function amountInput(amountCents, lang = 'es') {
  const text = String(Number((amountCents / 100).toFixed(2)));
  return lang === 'en' ? text : text.replace('.', ',');
}

/** Amounts travel as text ("12.50"): Postgres casts them to numeric(10,2) without float noise. */
export const amountText = (amountCents) => (amountCents / 100).toFixed(2);

/** Rule label, fine reason, fee and entry concept are required. */
export const checkText = (text) => (String(text ?? '').trim() ? null : 'text_empty');

/** Positive amounts (0 only for rules), at most numeric(10,2). */
export function checkAmount(amountCents, allowZero = false) {
  if (amountCents == null || Number.isNaN(amountCents) || amountCents < 0 || amountCents > MAX) return 'bad_amount';
  if (amountCents === 0 && !allowZero) return 'bad_amount';
  return null;
}

/** Message key of a refusal (TreasuryError.messageRes). */
export function errorKey(code) {
  return {
    not_allowed: 'manage_error_not_allowed', needs_plan: 'treasury_locked_title', bad_amount: 'money_error_amount',
    text_empty: 'manage_error_name_empty', rule_taken: 'money_error_rule_taken', no_players: 'money_error_no_players',
    overpaid: 'money_error_overpaid', network: 'backend_error_network', no_player: 'money_error_no_players',
  }[code] ?? 'manage_error_unknown';
}

// ---- Payments (FinePayments, ChargePayments): income or a transfer from the credit (0025) ----

const pays = (e) => e.type === 'income' || e.type === 'transfer';
const sum = (list) => list.reduce((s, e) => s + e.amount, 0);

export const finePaid = (fineId, ledger) => sum(ledger.filter((e) => e.fineId === fineId && pays(e)));
/** What is still owed of a fine: nothing once it is paid (even by hand, with no rows). */
export const fineRemaining = (f, ledger) => (f.paid ? 0 : Math.max(0, f.amount - finePaid(f.id, ledger)));

export const chargePaid = (chargeId, ledger) => sum(ledger.filter((e) => e.chargeId === chargeId && pays(e)));
export const chargeLastPaidOn = (chargeId, ledger) => ledger.filter((e) => e.chargeId === chargeId && pays(e)).map((e) => e.date).sort().at(-1) ?? null;
export const chargeRemaining = (c, ledger) => Math.max(0, c.amount - chargePaid(c.id, ledger));
export const chargeIsPaid = (c, ledger) => chargePaid(c.id, ledger) >= c.amount;

/** A part payment must be positive and no more than what is left. */
export const checkPayment = (amountCents, left) => checkAmount(amountCents) ?? (amountCents > left ? 'overpaid' : null);

/** The paid flag after a ledger change, as `fine_settle`: rows reaching the amount pay it, fewer unpay it. */
export function settleFine(f, ledger) {
  const paid = finePaid(f.id, ledger);
  if (paid > 0 && paid >= f.amount) return { ...f, paid: true, paidOn: ledger.filter((e) => e.fineId === f.id && pays(e)).map((e) => e.date).sort().at(-1) };
  return { ...f, paid: false, paidOn: null };
}

// ---- Credit («A cuenta», 0025 player_credit) ----

/** Income in his favour (category credit, not linked to a fine or a fee) minus what was spent from it. Never below 0. */
export function creditOf(playerId, ledger) {
  const mine = ledger.filter((e) => e.playerId === playerId);
  const inFavour = sum(mine.filter((e) => e.type === 'income' && e.category === 'credit' && !e.fineId && !e.chargeId));
  return Math.max(0, inFavour - sum(mine.filter((e) => e.type === 'transfer')));
}

/** Every player with credit: [{ playerId, amount }], most first. */
export function credits(ledger) {
  const ids = [...new Set(ledger.map((e) => e.playerId).filter(Boolean))];
  return ids.map((playerId) => ({ playerId, amount: creditOf(playerId, ledger) })).filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount);
}

/**
 * Spends [credit] on [items] in order (each { id, left }) as pay_from_credit does: each takes min(left, what remains).
 * Returns the uses ({ id, amount }) and the credit left over.
 */
export function allocate(credit, items) {
  let rest = Math.max(0, credit);
  const uses = [];
  for (const item of items) {
    if (rest <= 0) break;
    const use = Math.min(item.left, rest);
    if (use > 0) { uses.push({ id: item.id, kind: item.kind, amount: use }); rest -= use; }
  }
  return { uses, left: rest };
}

/**
 * «Usar el saldo» (TreasuryViewModel.useCredit): what a player's credit pays, oldest first — his unpaid fines (with
 * 'fines_collect'), then his unpaid fees (with 'money_manage'), until it runs out. The rest stays as credit.
 */
export function creditPlan(playerId, data, perms) {
  const byDate = (a, b) => a.date.localeCompare(b.date);
  const fines = collectsFines(perms) ? data.fines.filter((f) => f.playerId === playerId && !f.paid).sort(byDate)
    .map((f) => ({ id: f.id, kind: 'fine', left: fineRemaining(f, data.ledger) })) : [];
  const fees = managesMoney(perms) ? data.charges.filter((c) => c.playerId === playerId && !chargeIsPaid(c, data.ledger)).sort(byDate)
    .map((c) => ({ id: c.id, kind: 'fee', left: chargeRemaining(c, data.ledger) })) : [];
  return allocate(creditOf(playerId, data.ledger), [...fines, ...fees]);
}

// ---- The kitty (Kitty): income minus expenses; transfers move money between places and do not count ----

export const signed = (e) => (e.type === 'income' ? e.amount : e.type === 'expense' ? -e.amount : 0);
export const kittyBalance = (ledger) => ledger.reduce((s, e) => s + signed(e), 0);
export const income = (ledger) => sum(ledger.filter((e) => e.type === 'income'));
export const expense = (ledger) => sum(ledger.filter((e) => e.type === 'expense'));
/** Friendly «Pagado al entrenador»: expenses of the category coach. */
export const paidToCoach = (ledger) => sum(ledger.filter((e) => e.type === 'expense' && e.category === 'coach'));

/** Every entry with the balance right after it, newest first; same-day entries keep the order they were written in. */
export function running(ledger) {
  let total = 0;
  return ledger.map((entry, index) => ({ entry, index }))
    .sort((a, b) => a.entry.date.localeCompare(b.entry.date) || a.index - b.index)
    .map(({ entry }) => { total += signed(entry); return { entry, balanceAfter: total }; })
    .reverse();
}

/** Months with entries ('YYYY-MM'), newest first, for the month filter. */
export const months = (ledger) => [...new Set(ledger.map((e) => e.date.slice(0, 7)))].sort().reverse();

/** The Caja list: [month] null = all, [filter] all / income / expense; totals of what shows. */
export function ledgerView(ledger, month = null, filter = 'all') {
  const rows = running(ledger).filter(({ entry }) => (!month || entry.date.startsWith(month))
    && (filter === 'all' || entry.type === filter));
  const shown = rows.map((r) => r.entry);
  return { rows, income: income(shown), expense: expense(shown) };
}

// ---- Accounts: what each player owes (Accounts) ----

/** Every fine and fee of [playerId], like the `account_items` view. */
export function accountItems(playerId, { fines, charges, ledger }) {
  const fineItems = fines.filter((f) => f.playerId === playerId).map((f) => {
    const paidAmount = f.paid ? f.amount : Math.min(finePaid(f.id, ledger), f.amount);
    return { id: f.id, kind: 'fine', concept: f.reason, date: f.date, amount: f.amount, paidOn: f.paid ? f.paidOn ?? f.date : null, paidAmount, remaining: f.paid ? 0 : f.amount - paidAmount };
  });
  const feeItems = charges.filter((c) => c.playerId === playerId).map((c) => {
    const paid = chargePaid(c.id, ledger);
    const full = paid >= c.amount;
    const paidAmount = Math.min(paid, c.amount);
    return { id: c.id, kind: 'fee', concept: c.concept, date: c.dueOn ?? c.date, amount: c.amount, paidOn: full ? chargeLastPaidOn(c.id, ledger) ?? c.date : null, paidAmount, remaining: full ? 0 : c.amount - paidAmount };
  });
  return [...fineItems, ...feeItems];
}

/** Total still owed by one player. */
export const owedBy = (playerId, data) => accountItems(playerId, data).reduce((s, i) => s + i.remaining, 0);

const collator = new Intl.Collator('es', { sensitivity: 'base' });

/**
 * Players who owe something, most owed first; ties by more items, then by name. Each row: { playerId, name, owed,
 * items, concepts } («Cuota de diciembre · Amarilla»: the distinct concepts still open).
 */
export function debtors(data, nameOf) {
  const ids = [...new Set([...data.fines.map((f) => f.playerId), ...data.charges.map((c) => c.playerId)])];
  return ids.map((playerId) => {
    const open = accountItems(playerId, data).filter((i) => !i.paidOn);
    const owed = open.reduce((s, i) => s + i.remaining, 0);
    return { playerId, name: nameOf(playerId), owed, items: open.length, concepts: [...new Set(open.map((i) => i.concept))].join(' · ') };
  }).filter((d) => d.owed > 0)
    .sort((a, b) => b.owed - a.owed || b.items - a.items || collator.compare(a.name, b.name));
}

/** «Por cobrar»: what the whole squad still owes. */
export const toCollect = (data) => debtors(data, () => '').reduce((s, d) => s + d.owed, 0);

/**
 * The Tesorería home (TreasuryViewModel): kitty (the server's team_balance, else the ledger's), to collect, season in /
 * out, paid to the coach, debtors, credits (with whether he still owes something), unpaid fines and the automatic rules.
 */
export function overview(data, nameOf) {
  const list = debtors(data, nameOf);
  return {
    balance: data.balance ?? kittyBalance(data.ledger),
    toCollect: list.reduce((s, d) => s + d.owed, 0),
    income: income(data.ledger),
    expense: expense(data.ledger),
    paidToCoach: paidToCoach(data.ledger),
    debtors: list,
    credits: credits(data.ledger).map((c) => ({ ...c, name: nameOf(c.playerId), owes: owedBy(c.playerId, data) > 0 })),
    unpaidFines: data.fines.filter((f) => !f.paid).length,
    autoRules: autoRules(data.rules),
  };
}

/** Active rules that fine on their own (late, kit, cards), in kind order. */
export const autoRules = (rules) => rules.filter((r) => r.active && r.kind !== 'custom').sort((a, b) => RULE_KINDS.indexOf(a.kind) - RULE_KINDS.indexOf(b.kind));

// ---- Multas (FinesViewModel) ----

/** One fine as a list row: what was paid so far, what is left and the player's credit. */
export const fineRow = (f, data, nameOf) => ({
  fine: f, name: nameOf(f.playerId), paidSoFar: finePaid(f.id, data.ledger), remaining: fineRemaining(f, data.ledger), credit: creditOf(f.playerId, data.ledger),
});

/** Fines by player: who owes most first (then by name); each player's unpaid first, newest first. */
export function finesByPlayer(data, nameOf) {
  const groups = new Map();
  for (const f of data.fines) {
    if (!groups.has(f.playerId)) groups.set(f.playerId, []);
    groups.get(f.playerId).push(fineRow(f, data, nameOf));
  }
  return [...groups.entries()].map(([playerId, rows]) => ({
    playerId, name: nameOf(playerId), owed: rows.reduce((s, r) => s + r.remaining, 0),
    rows: rows.sort((a, b) => Number(a.fine.paid) - Number(b.fine.paid) || b.fine.date.localeCompare(a.fine.date)),
  })).sort((a, b) => b.owed - a.owed || collator.compare(a.name, b.name));
}

/** Fines by date: newest first, then by name. */
export const finesByDate = (data, nameOf) => data.fines.map((f) => fineRow(f, data, nameOf))
  .sort((a, b) => b.fine.date.localeCompare(a.fine.date) || collator.compare(a.name, b.name));

// ---- Fine rules (FeeRules, FineRulesViewModel) ----

/** `custom_1`, `custom_2`… the next free code for a custom fine rule. */
export function nextCustomCode(rules) {
  const used = rules.map((r) => /^custom_(\d+)$/.exec(r.code)?.[1]).filter(Boolean).map(Number);
  return `custom_${(used.length ? Math.max(...used) : 0) + 1}`;
}

/** First problem of a rule before saving it. A fixed kind can exist once per team. */
export function checkRule(kind, label, amountCents, rules, editingId = null) {
  return checkText(label) ?? checkAmount(amountCents, true)
    ?? (kind !== 'custom' && rules.some((r) => r.id !== editingId && r.code === kind) ? 'rule_taken' : null);
}

/** The code a saved rule gets: the fixed kind, a custom rule keeps its code, a new custom one the next free. */
export function ruleCode(kind, editing, rules) {
  if (kind !== 'custom') return kind;
  if (editing && editing.kind === 'custom') return editing.code;
  return nextCustomCode(rules);
}

/** The rules list: by kind, then label. And the fixed kinds still free for a new rule (plus «Otra»). */
export const sortRules = (rules) => [...rules].sort((a, b) => RULE_KINDS.indexOf(a.kind) - RULE_KINDS.indexOf(b.kind) || collator.compare(a.label, b.label));
export const freeKinds = (rules, editing = null) => RULE_KINDS.filter((k) => k === 'custom' || k === editing?.kind || !rules.some((r) => r.kind === k));

// ---- Cuotas (FeesViewModel, FeeRules) ----

/**
 * The charges of one fee (same concept and due date), newest first; in each, unpaid players first then by name.
 * [focus] (the fee just charged) goes first.
 */
export function feeGroups(data, nameOf, focus = null) {
  const groups = new Map();
  for (const c of data.charges) {
    const key = `${c.concept}|${c.dueOn ?? ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  return [...groups.entries()].map(([key, list]) => {
    const lines = list.map((c) => {
      const remaining = chargeRemaining(c, data.ledger);
      return { charge: c, name: nameOf(c.playerId), paid: Math.min(chargePaid(c.id, data.ledger), c.amount), remaining, isPaid: remaining === 0 };
    }).sort((a, b) => Number(a.isPaid) - Number(b.isPaid) || collator.compare(a.name, b.name));
    return {
      key, concept: list[0].concept, dueOn: list[0].dueOn, lines,
      paidCount: lines.filter((l) => l.isPaid).length, left: lines.reduce((s, l) => s + l.remaining, 0),
      newest: list.map((c) => c.date).sort().at(-1),
    };
  }).sort((a, b) => Number(b.key === focus) - Number(a.key === focus) || (b.dueOn ?? b.newest).localeCompare(a.dueOn ?? a.newest) || collator.compare(a.concept, b.concept));
}

/** Due date for a fee charged on [today] with [dueDay]: that day this month, or next month when passed; short months use their last day. */
export function dueOn(dueDay, today) {
  if (dueDay == null) return null;
  const d = Math.min(Math.max(dueDay, 1), 31);
  const [y, m] = today.split('-').map(Number);
  const at = (year, month) => {
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
  };
  const here = at(y, m);
  if (here >= today) return here;
  return m === 12 ? at(y + 1, 1) : at(y, m + 1);
}

/** [playerIds] null = the whole active squad: players only, a staff record (0033) is charged only when picked. */
export const chargeTargets = (playerIds, activePlayers) => [...new Set(playerIds ?? activePlayers.filter((p) => !p.isStaff).map((p) => p.id))];

// ---- Writes (MoneyMapping.*Write) ----

export const fineWrite = (teamId, f) => ({ team_id: teamId, player_id: f.playerId, date: f.date, reason: f.reason.trim(), amount: amountText(f.amount), day_id: f.dayId ?? null });
export const finePaidWrite = (paid, on) => ({ paid, paid_on: paid ? on : null });
export const ruleWrite = (teamId, r, code) => ({ team_id: teamId, code, label: r.label.trim(), amount: amountText(r.amount), active: r.active });
export const chargeWrites = (teamId, playerIds, concept, amountCents, due, today, userId) => [...new Set(playerIds)].map((id) => ({
  team_id: teamId, player_id: id, date: today, category: 'fee', concept: concept.trim(), amount: amountText(amountCents), due_on: due ?? null, recorded_by: userId ?? null,
}));
/** A fine marked paid: its income in the kitty (category fine, linked with fine_id). */
export const fineIncome = (teamId, f, amountCents, on, userId) => ({
  team_id: teamId, date: on, type: 'income', category: 'fine', concept: f.reason, amount: amountText(amountCents), player_id: f.playerId, fine_id: f.id, charge_id: null, recorded_by: userId ?? null,
});
/** A (part) payment of a fee: income linked with charge_id, which account_items adds up. */
export const chargePayment = (teamId, c, amountCents, on, userId) => ({
  team_id: teamId, date: on, type: 'income', category: 'fee', concept: c.concept, amount: amountText(amountCents), player_id: c.playerId, fine_id: null, charge_id: c.id, recorded_by: userId ?? null,
});
export const ledgerWrite = (teamId, d, userId) => ({
  team_id: teamId, date: d.date, type: d.type, category: d.category, concept: d.concept.trim(), amount: amountText(d.amount), player_id: d.playerId ?? null, fine_id: null, charge_id: null, recorded_by: userId ?? null,
});

// ---- WhatsApp (WhatsAppMessages.debt), in the team's language ----

const DEBT = {
  es: 'Hola {name}, tienes pendiente {amount} con {team}: {concepts}. Lo tienes en la app {app}, en Mi cuenta.',
  en: 'Hi {name}, you still owe {amount} to {team}: {concepts}. You can see it in the {app} app, under My account.',
};

/** One debtor: the amount (already formatted with its currency) and what it is for. */
export function debtMessage(name, team, amount, concepts, locale, app) {
  const text = DEBT[locale === 'en' ? 'en' : 'es'];
  const values = { name, team, amount, concepts: String(concepts ?? '').trim() || '—', app };
  return text.replace(/\{(\w+)\}/g, (_, k) => values[k]);
}
