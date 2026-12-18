// The referee report's actions and bottom sheets (line, MVP, guest player, penalties), shared by the signed-in
// referee's acta (app.js, '#/ref/<id>') and the guest referee's page (guest-referee-ui.js, '?arbitro=').
// Both give the same context; only where the writes go changes:
//   acta()           the report on screen ({ fixture, report, events, roster, mvp, sanctioned, tie? }) or null
//   backend()        { setReportPhase, addReportEvent, updateReportEvent, deleteReportEvent, setReportMvp, addGuest,
//                      deleteGuest, setPenalties? } — the same arguments as data-supabase.js
//   write(action)    one write with the screen's offline / refusal handling; resolves true when saved
//   saved(fixtureId) after a sheet saved its own write: clears the offline note and reads the report again
//   failText(err)    the sheet's error line for a failed write (null = already handled, the sheet just closes)
import { t } from './i18n.js';
import * as RF from './logic/referee.js';
import * as RUI from './referee-ui.js';

/** A bottom sheet whose form is rebuilt by [draw]; resolves when closed. */
export function sheet(draw, wire) {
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

/** Closes every open sheet (the guest's session ended while one was open). */
export function closeSheets() {
  document.querySelectorAll('dialog.sheet').forEach((d) => { try { d.close(); } catch { /* already closed */ } d.remove(); });
}

export function actaActions(ctx) {
  const { acta, backend, write, saved, failText } = ctx;

  /** The sheet's failed write: closes it when [failText] already dealt with it, else shows the line. */
  function failed(d, err, paint, close) {
    const text = failText(err);
    if (text == null) { close(); return; }
    d.busy = false;
    d.error = text;
    paint();
  }

  /** «Empezar» / «Descanso» / «2ª parte» / «Final»; the referee's «Final» asks for the match MVP (0045, skippable). */
  async function next() {
    const a = acta();
    const ab = a && RF.abilities(a);
    if (!ab?.next) return;
    const step = ab.next;
    if (step.phase === 'final' && !confirm(t('web_ref_final_confirm'))) return;
    const ok = await write(() => backend().setReportPhase(a.fixture.id, step));
    if (ok && step.phase === 'final' && acta() && !acta().mvp) mvpDialog();
  }

  function timeout(side) {
    const a = acta();
    if (!a || !RF.abilities(a).canCallTimeout(side)) return;
    const m = RF.clockMinute(a.report, Date.now());
    const draft = { side, kind: 'timeout', minute: m?.minute ?? null, added: m?.added ?? 0, person: null, assist: null };
    write(() => backend().addReportEvent(a.fixture.id, draft));
  }

  /** «Apuntar en el acta» / «Editar esta línea» (Android's ReportEventDialog and MatchReportViewModel.saveEvent). */
  function eventDialog(kind, side, editing = null) {
    const a = acta();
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
        write(() => backend().deleteReportEvent(editing.id));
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
          if (editing) await backend().updateReportEvent(editing.id, draft); else await backend().addReportEvent(a.fixture.id, draft);
          close();
          await saved(a.fixture.id);
        } catch (err) { failed(d, err, paint, close); }
      });
    });
  }

  /** «Elige el MVP del partido» (0045): both rosters; «Ahora no» leaves it for later. */
  function mvpDialog() {
    const a = acta();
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
          await backend().setReportMvp(a.fixture.id, person);
          close();
          await saved(a.fixture.id);
        } catch (err) { failed(d, err, paint, close); }
      });
    });
  }

  /** «Añadir invitado» (Android's GuestDialog + MatchReportViewModel.saveGuest); only while the side is under the max. */
  function guestDialog(side) {
    const a = acta();
    if (!a || RF.abilities(a).guestBlock(side)) return;
    const d = { side, name: '', number: '', busy: false, error: '', offline: false };
    sheet(() => RUI.guestForm(a, d), (dlg, paint, close) => {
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
          await backend().addGuest(a.fixture.id, side, guest.name, guest.number);
          close();
          await saved(a.fixture.id);
        } catch (err) {
          // Without connection nothing is saved: the sheet keeps what was typed and «Añadir» tries again.
          d.offline = err?.kind === 'network';
          failed(d, err, paint, close);
        }
      });
      if (!d.busy) setTimeout(() => form.gname.focus(), 0);
    });
  }

  /** «Quitar» a guest: asks first (his goals and cards go with him), then delete_league_match_guest. */
  function guestDelete(guestId) {
    const a = acta();
    const g = a?.roster.find((p) => p.kind === 'guest' && p.id === guestId);
    if (!g || !RF.abilities(a).editing) return;
    if (!confirm(t('report_guest_delete_confirm', g.name))) return;
    write(() => backend().deleteGuest(guestId));
  }

  /** «Tanda de penaltis» (0044): both scores 0–99 and different; only when the report asks for it. */
  function penaltiesDialog() {
    const a = acta();
    if (!a || !RF.abilities(a).editing || RF.penaltiesStep(a.report.phase, a.tie) === 'none') return;
    const d = { home: a.tie?.penaltiesHome != null ? String(a.tie.penaltiesHome) : '', away: a.tie?.penaltiesAway != null ? String(a.tie.penaltiesAway) : '', busy: false, error: '' };
    sheet(() => RUI.penaltiesForm(a, d), (dlg, paint, close) => {
      const form = dlg.querySelector('form');
      const keep = () => { d.home = form.home.value; d.away = form.away.value; };
      for (const input of [form.home, form.away]) input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 2); keep(); });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (d.busy) return;
        keep();
        const pens = RF.checkPenalties(d.home, d.away);
        if (!pens) { d.error = t('web_gr_penalties_bad'); return paint(); }
        d.busy = true; d.error = ''; paint();
        try {
          await backend().setPenalties(a.fixture.id, pens.home, pens.away);
          close();
          await saved(a.fixture.id);
        } catch (err) { failed(d, err, paint, close); }
      });
    });
  }

  /** The acta's buttons (data-act="acta-…"); true when [act] was one of them. */
  function onAct(act, el) {
    const a = acta();
    switch (act) {
      case 'acta-next': next(); return true;
      case 'acta-ev': eventDialog(el.dataset.kind, el.dataset.side); return true;
      case 'acta-timeout': timeout(el.dataset.side); return true;
      case 'acta-edit': { const ev = a?.events.find((x) => x.id === el.dataset.id); if (ev) eventDialog(ev.kind, ev.side, ev); return true; }
      case 'acta-mvp': mvpDialog(); return true;
      case 'acta-guest': guestDialog(el.dataset.side); return true;
      case 'acta-guest-del': guestDelete(el.dataset.id); return true;
      case 'acta-pens': penaltiesDialog(); return true;
      default: return false;
    }
  }

  return { next, timeout, eventDialog, mvpDialog, guestDialog, guestDelete, penaltiesDialog, onAct };
}
