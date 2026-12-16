// «Gestión» › Multas and Tesorería against the live project: the same tables and RPCs as Android's SupabaseTreasury
// (fines, fine_rules, fee_templates, charges, ledger_entries, team_balance, pay_from_credit; triggers fine_settle and
// keep_paid_as_credit of 0025 do the rest). Reads return what RLS lets through (everybody's money only to those with the
// perm); writes are checked first like Android's checkMoney so the screens can explain a refusal. Amounts are cents.
import * as TR from './logic/treasury.js';

const FINE_COLS = 'id,team_id,season_id,player_id,date,reason,amount,day_id,rule_code,paid,paid_on';
const CHARGE_COLS = 'id,team_id,player_id,date,concept,amount,due_on,club_id';
const LEDGER_COLS = 'id,team_id,date,type,category,concept,amount,player_id,fine_id,charge_id';

const refused = (kind) => Object.assign(new Error(kind), { kind });

/** A refused write → { kind } the screens explain (WriteRefusals.treasury), else the classified error. */
export function moneyError(e) {
  if (e?.kind === 'network' || e?.kind === 'not_signed_in') return e;
  const text = `${e?.detail ?? ''}`.toLowerCase();
  if (e?.code === '23505' && text.includes('fine_rules')) return refused('rule_taken');
  if (e?.kind === 'not_allowed' || e?.code === '42501') return refused('not_allowed');
  return e;
}

/** The money calls, mixed into the Supabase adapter ([q] / [soft] are its query runners). */
export function moneyCalls({ sb, q, soft }) {
  const write = async (run) => { try { return await run(); } catch (e) { throw moneyError(e); } };
  /** No row back = RLS let nothing through (Android's orRefused). */
  const orRefused = (rows) => { if (!rows?.length) throw refused('not_allowed'); return rows; };
  const uid = async () => { try { return (await sb.auth.getSession()).data?.session?.user?.id ?? null; } catch { return null; } };
  /** can_do(team, perms, feature): my perm and the team's plan. A failed check lets the server decide. */
  const canDo = async (teamId, perms, feature) => (await soft(sb.rpc('can_do', { p_team: teamId, p_perms: perms, p_feature: feature }), true)) !== false;
  const ensure = (ok, kind = 'not_allowed') => { if (!ok) throw refused(kind); };
  const check = (problem) => { if (problem) throw refused(problem); };
  const today = () => new Date().toISOString().slice(0, 10);

  async function fineById(id) {
    const rows = await q(sb.from('fines').select(FINE_COLS).eq('id', id));
    const f = rows?.[0] ? TR.fine(rows[0]) : null;
    if (!f) throw refused('unknown');
    return { f, teamId: rows[0].team_id };
  }
  async function paidSoFar(column, id) {
    const rows = await q(sb.from('ledger_entries').select('amount').eq(column, id).in('type', ['income', 'transfer']));
    return rows.reduce((s, r) => s + Math.round(Number(r.amount) * 100), 0);
  }

  return {
    /**
     * Everything the money screens read (observeTreasury): fines, team charges, ledger, rules, templates (active season),
     * the kitty (team_balance, only with a money perm) and which plan features the team has (fines / fees / treasury).
     */
    async treasury(ctx, perms) {
      const teamId = ctx.team.id;
      const [fines, charges, ledger, rules, templates] = await Promise.all([
        q(sb.from('fines').select(FINE_COLS).eq('team_id', teamId).order('date')),
        q(sb.from('charges').select(CHARGE_COLS).eq('team_id', teamId).order('date')),
        q(sb.from('ledger_entries').select(LEDGER_COLS).eq('team_id', teamId).order('date')),
        q(sb.from('fine_rules').select('id,team_id,code,label,amount,active').eq('team_id', teamId)),
        q(sb.from('fee_templates').select('id,team_id,season_id,name,amount,due_day').eq('team_id', teamId)),
      ]);
      const mine = ['fines_view', 'fines_manage', 'fines_collect', 'money_view', 'money_manage'].filter((p) => perms?.has(p));
      const [balance, fOn, feesOn, tOn] = await Promise.all([
        TR.seesAllMoney(perms) ? soft(sb.rpc('team_balance', { p_team: teamId }), null) : null,
        canDo(teamId, mine, 'fines'), canDo(teamId, mine, 'fees'), canDo(teamId, mine, 'treasury'),
      ]);
      return { ...TR.treasury({ fines, charges, ledger, rules, templates, balance }, ctx.seasonId), features: { fines: fOn, fees: feesOn, treasury: tOn } };
    },

    // ---- Fines ----

    async addFine(ctx, draft) {
      ensure(await canDo(ctx.team.id, ['fines_manage'], 'fines'));
      check(TR.checkText(draft.reason) ?? TR.checkAmount(draft.amount));
      await write(() => q(sb.from('fines').insert(TR.fineWrite(ctx.team.id, draft)).select('id')));
    },
    /** Its payments become the player's credit (0025 keep_paid_as_credit); transfers from his credit go back to it. */
    async deleteFine(ctx, fineId) {
      ensure(await canDo(ctx.team.id, ['fines_manage'], 'fines'));
      await write(async () => orRefused(await q(sb.from('fines').delete().eq('id', fineId).select('id'))));
    },
    /** Paid also writes its kitty income for what is left after part payments; undoing removes its payments again. */
    async setFinePaid(ctx, fineId, paid, on) {
      ensure(await canDo(ctx.team.id, ['fines_collect'], 'fines'));
      const { f } = await fineById(fineId);
      if (f.paid === paid) return;
      const treasuryOn = await canDo(ctx.team.id, ['fines_collect'], 'treasury');
      const already = paid && treasuryOn ? await paidSoFar('fine_id', fineId) : 0;
      const by = await uid();
      await write(async () => {
        orRefused(await q(sb.from('fines').update(TR.finePaidWrite(paid, on)).eq('id', fineId).select('id')));
        if (paid) {
          const left = Math.max(0, f.amount - already);
          if (treasuryOn && left > 0) await q(sb.from('ledger_entries').insert(TR.fineIncome(ctx.team.id, f, left, on, by)));
        } else {
          await q(sb.from('ledger_entries').delete().eq('fine_id', fineId).in('type', ['income', 'transfer']));
        }
      });
    },
    /** A part payment (Friendly «Abonar»): income with the fine's id; fine_settle marks it paid once they reach it. */
    async payFine(ctx, fineId, amount, on) {
      ensure(await canDo(ctx.team.id, ['fines_collect'], 'treasury'));
      const { f } = await fineById(fineId);
      const left = f.paid ? 0 : Math.max(0, f.amount - await paidSoFar('fine_id', fineId));
      check(TR.checkPayment(amount, left));
      const by = await uid();
      await write(() => q(sb.from('ledger_entries').insert(TR.fineIncome(ctx.team.id, f, amount, on, by))));
    },
    /** pay_from_credit (0025): what is left of a fine ('fines_collect') or a fee ('money_manage'); returns cents used. */
    async payFromCredit(ctx, { fineId = null, chargeId = null }) {
      ensure(await canDo(ctx.team.id, [fineId ? 'fines_collect' : 'money_manage'], 'treasury'));
      const used = await write(() => q(sb.rpc('pay_from_credit', { p_fine: fineId, p_charge: chargeId })));
      return Math.round(Number(used ?? 0) * 100);
    },

    // ---- Fine rules ----

    async saveFineRule(ctx, r, rules) {
      ensure(await canDo(ctx.team.id, ['fines_manage'], 'fines'));
      const editing = r.id ? rules.find((x) => x.id === r.id) : null;
      if (r.id && !editing) throw refused('unknown');
      check(TR.checkRule(r.kind, r.label, r.amount, rules, r.id || null));
      const values = TR.ruleWrite(ctx.team.id, r, TR.ruleCode(r.kind, editing, rules));
      await write(async () => (r.id
        ? orRefused(await q(sb.from('fine_rules').update(values).eq('id', r.id).select('id')))
        : q(sb.from('fine_rules').insert(values).select('id'))));
    },
    async deleteFineRule(ctx, ruleId) {
      ensure(await canDo(ctx.team.id, ['fines_manage'], 'fines'));
      await write(async () => orRefused(await q(sb.from('fine_rules').delete().eq('id', ruleId).select('id'))));
    },

    // ---- Fees ----

    /** One charge per player (the whole squad or the ones picked); how many. */
    async chargeFee(ctx, { concept, amount, dueOn, playerIds }) {
      ensure(await canDo(ctx.team.id, ['money_manage'], 'fees'));
      check(TR.checkText(concept) ?? TR.checkAmount(amount));
      const rows = TR.chargeWrites(ctx.team.id, playerIds, concept, amount, dueOn, today(), await uid());
      if (!rows.length) throw refused('no_players');
      await write(() => q(sb.from('charges').insert(rows)));
      return rows.length;
    },
    /** A part payment or the rest of a fee: ledger income with its charge id. */
    async recordChargePayment(ctx, chargeId, amount, on) {
      ensure(await canDo(ctx.team.id, ['money_manage'], 'treasury'));
      const rows = await q(sb.from('charges').select(CHARGE_COLS).eq('id', chargeId));
      const c = rows?.[0] ? TR.charge(rows[0]) : null;
      if (!c) throw refused('unknown');
      check(TR.checkPayment(amount, Math.max(0, c.amount - await paidSoFar('charge_id', chargeId))));
      const by = await uid();
      await write(() => q(sb.from('ledger_entries').insert(TR.chargePayment(ctx.team.id, c, amount, on, by))));
    },
    /** «Cobrar» a debtor (settlePlayer): every unpaid fine marked paid and every fee paid up, one write at a time. */
    async settlePlayer(ctx, playerId, on) {
      ensure(await canDo(ctx.team.id, ['money_manage', 'fines_collect'], 'treasury'));
      const fines = await q(sb.from('fines').select('id').eq('team_id', ctx.team.id).eq('player_id', playerId).eq('paid', false));
      for (const f of fines) await this.setFinePaid(ctx, f.id, true, on);
      const owed = await q(sb.from('account_items').select('*').eq('team_id', ctx.team.id).eq('player_id', playerId).eq('kind', 'charge').eq('paid', false));
      for (const row of owed) {
        const left = Math.round(Number(row.amount) * 100) - Math.round(Number(row.paid_amount ?? 0) * 100);
        if (left > 0) await this.recordChargePayment(ctx, row.id, left, on);
      }
    },

    // ---- Ledger ----

    async addLedgerEntry(ctx, draft) {
      ensure(await canDo(ctx.team.id, ['money_manage'], 'treasury'));
      check(TR.checkText(draft.concept) ?? TR.checkAmount(draft.amount));
      const by = await uid();
      await write(() => q(sb.from('ledger_entries').insert(TR.ledgerWrite(ctx.team.id, draft, by)).select('id')));
    },
    /** A fine's payment going away leaves the fine unpaid again (fine_settle); a fee's simply owes more. */
    async deleteLedgerEntry(ctx, entryId) {
      ensure(await canDo(ctx.team.id, ['money_manage'], 'treasury'));
      await write(async () => orRefused(await q(sb.from('ledger_entries').delete().eq('id', entryId).select('id'))));
    },
  };
}
