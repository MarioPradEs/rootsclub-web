// «Mis pagos» (account_items), ported from MoneyMapping.accountItem / myAccount and MyAccount in the Android app.
// Amounts are kept in cents (integers) so totals never pick up float noise. Money here is only notes («apuntes»).

export const cents = (v) => Math.round(Number(v ?? 0) * 100);

/** One account_items row; a kind the app does not know is dropped (null). */
export function accountItem(row) {
  const kind = row.kind === 'fine' ? 'fine' : row.kind === 'charge' ? 'fee' : null;
  if (!kind || !row.date) return null;
  const amount = cents(row.amount);
  const paidOn = row.paid ? String(row.paid_on ?? row.date).slice(0, 10) : null;
  const paidAmount = paidOn ? amount : Math.min(cents(row.paid_amount), amount);
  return {
    id: row.id,
    kind,
    concept: row.concept ?? '',
    date: String(kind === 'fee' ? row.due_on ?? row.date : row.date).slice(0, 10),
    hasDueDate: kind === 'fee' && !!row.due_on,
    amount,
    paidOn,
    paidAmount,
    remaining: paidOn ? 0 : Math.max(0, amount - paidAmount),
    partPaid: !paidOn && paidAmount > 0,
  };
}

/** This season's items plus anything still owed from earlier seasons: owed and paid (newest first) and the total owed. */
export function myAccount(rows, playerId, seasonId, credit = 0) {
  const mine = playerId ? rows.filter((r) => r.player_id === playerId) : [];
  const items = mine.filter((r) => !seasonId || r.season_id === seasonId || !r.paid).map(accountItem).filter(Boolean);
  const owed = items.filter((i) => !i.paidOn).sort((a, b) => b.date.localeCompare(a.date));
  const paid = items.filter((i) => i.paidOn).sort((a, b) => b.paidOn.localeCompare(a.paidOn));
  return { owed, paid, totalOwed: owed.reduce((s, i) => s + i.remaining, 0), credit: Math.max(0, cents(credit)) };
}

/** "15,00 €" / "€15.00". */
export function formatMoney(amountCents, currency = 'EUR', lang = 'es') {
  try {
    return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'es-ES', { style: 'currency', currency }).format(amountCents / 100);
  } catch {
    return `${(amountCents / 100).toFixed(2)} ${currency}`;
  }
}
