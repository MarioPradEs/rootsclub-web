// HTML of the referee's screens on the web («Arbitraje»: my fixtures and the live report), mirroring the Android
// RefereeHome and MatchReportScreen. Pure builders: they read a state object and return markup (all data via esc()).
import { t, tp } from './i18n.js';
import { esc, attr, ICON, shield, leagueLogo, shortDate, requiredLabel, requiredNote } from './ui.js';
import { crestInitials, mapsUrl } from './logic/mapping.js';
import * as R from './logic/referee.js';
import * as C from './logic/cards.js';
import { sanctionedChip } from './cards-ui.js';

const svg = (paths, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const WHISTLE = svg('<path d="M3 10.5A4.5 4.5 0 0 1 7.5 6H21v4.5h-5.2a6 6 0 1 1-12.8 0z"/><circle cx="9" cy="12.5" r="1.6"/><path d="M14 3v3"/>');
const BALL = svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5l4 2.9-1.5 4.7h-5L8 10.4z"/><path d="M12 3v4.5M16 10.4l4.6-1.6M14.5 15.1l2.8 4M9.5 15.1l-2.8 4M8 10.4 3.4 8.8"/>');
const PLUS = svg('<path d="M12 5v14M5 12h14"/>');
const card = (colour, cls = '') => `<span class="cardi ${cls}" style="background:${colour}" aria-hidden="true"></span>`;
const YELLOW = '#F2B705', RED = '#D32F2F';

/** A side's crest (its uploaded image, else the initials in its colour); a side not known yet is a grey «?». */
export const sideCrest = (s, size) => shield({ colour: s.colour, initials: s.id ? crestInitials(s.name) : '?', crestPath: s.id ? s.crestPath : null }, size);
export const sideName = (s) => (s.id ? s.name : t('web_ref_tbd'));

/** «Jornada 6 · mié 9 dic · 20:00». */
function fixtureHead(f) {
  return [f.matchday ? t('match_matchday', f.matchday) : '', f.date ? shortDate(f.date) : t('league_date_tbd'), f.kickOff ?? ''].filter(Boolean).join(' · ');
}

/** «En juego» / «Pendiente de validar» / «Acta validada». */
export function statusTag(phase, status) {
  if (status === 'validated') return `<span class="rtag ok">${esc(t('report_status_validated'))}</span>`;
  if (phase !== 'final') return `<span class="rtag live">${esc(t('report_status_live'))}</span>`;
  return `<span class="rtag pending">${esc(t('report_status_pending'))}</span>`;
}

// ---------- «Tus espacios» and «Mis partidos a pitar» ----------

/** The «Arbitraje» space of the lobby. */
export function refereeSpace(leagues) {
  const toPlay = leagues.reduce((n, l) => n + (l.toPlay ?? 0), 0);
  return `<h2 class="label">${esc(t('lobby_refereeing'))}</h2><div class="spaces">
    <a class="space" href="#/ref"><span class="whistle-badge">${WHISTLE}</span><span class="info"><b>${esc(t('lobby_refereeing'))}</b>
      <small>${esc(leagues.map((l) => l.leagueName).join(' · '))}</small>
      <small class="${toPlay ? 'strong' : ''}">${esc(toPlay ? tp('referee_to_play', toPlay) : t('lobby_referee_none'))}</small></span>${ICON.chevron}</a></div>`;
}

function fixtureCard(f, showLeague, done) {
  const side = (s) => `<span class="fx-side">${sideCrest(s, 36)}<b class="${s.id ? '' : 'muted'}">${esc(sideName(s))}</b></span>`;
  const ground = [f.ground.ground, f.ground.address].filter((x) => x?.trim()).join(' · ');
  const maps = !done ? mapsUrl(f.ground) : null;
  const sides = !!(f.home.id && f.away.id);
  const started = f.phase !== 'ready';
  const open = sides
    ? `<a class="btn primary" href="#/ref/${attr(f.id)}">${esc(t(f.played || f.role === 'assistant' ? 'report_open' : 'referee_open_report'))}</a>`
    : `<p class="note">${esc(t('report_sides_unknown'))}</p>`;
  return `<article class="card fx">
    ${showLeague ? `<p class="fx-league">${leagueLogo(f.logoPath, 18)}<span>${esc(f.leagueName)}</span></p>` : ''}
    <div class="fx-head"><span>${esc(fixtureHead(f))}</span>${f.role === 'assistant' ? `<span class="tag small">${esc(t('referee_assistant'))}</span>` : ''}</div>
    <div class="fx-teams">${side(f.home)}<b class="fx-score">${f.played ? `${f.homeGoals} – ${f.awayGoals}` : 'vs'}</b>${side(f.away)}</div>
    ${ground ? `<p class="fx-ground">${ICON.pin}<span>${esc(ground)}</span></p>` : ''}
    ${started || f.played ? `<div>${statusTag(f.phase, f.status)}</div>` : ''}
    <div class="fx-actions">${maps ? `<a class="btn" href="${attr(maps)}" target="_blank" rel="noopener">${esc(t('day_directions'))}</a>` : ''}${open}</div>
  </article>`;
}

/** Today's first, the rest to play, then the refereed ones; league chips when there are several. */
export function refereeList({ leagues, fixtures, today, leagueId }) {
  const shown = leagueId ? fixtures.filter((f) => f.leagueId === leagueId) : fixtures;
  const parts = R.split(shown, today);
  const several = leagues.length > 1;
  const section = (key, list, done = false) => (list.length ? `<h2 class="label">${esc(t(key))}</h2>${list.map((f) => fixtureCard(f, several && !leagueId, done)).join('')}` : '');
  const chips = several ? `<div class="chips" role="group">
      <a class="chip ${leagueId ? '' : 'on'}" href="#/ref" ${leagueId ? '' : 'aria-current="true"'}>${esc(t('agenda_all'))}</a>
      ${leagues.map((l) => `<a class="chip ${leagueId === l.leagueId ? 'on' : ''}" href="#/ref?league=${attr(l.leagueId)}" ${leagueId === l.leagueId ? 'aria-current="true"' : ''}>${leagueLogo(l.logoPath, 16)}${esc(l.leagueName)}</a>`).join('')}</div>` : '';
  const nothing = !parts.today.length && !parts.coming.length && !parts.done.length;
  return `${chips}<p class="note">${esc(t('referee_home_hint'))}</p>
    ${nothing ? `<p class="empty">${esc(t('referee_home_empty'))}</p>` : ''}
    ${section('referee_today', parts.today)}${section('referee_coming', parts.coming)}${section('referee_done', parts.done, true)}`;
}

// ---------- The report ----------

const quarter = (n) => t(`live_phase_quarter_${Math.min(Math.max(n, 1), 4)}`);

/** What the match is at: the half or quarter played, «Descanso», «Final». */
export function stepLabel(r) {
  const p = r.periods ?? R.DEFAULT_PERIODS;
  return R.isRunning(r.phase) && p.count === 4 ? quarter(R.currentPeriod(r)) : t(`live_phase_${r.phase}`);
}

/** The phase button: «Empezar», «Descanso», «2ª parte» / «3.er cuarto», «Final». */
export function nextLabel(step, p) {
  return R.isRunning(step.phase) && p.count === 4 && step.period > 1 ? quarter(step.period) : t(`live_next_${step.phase}`);
}

export const personText = (p) => (p ? `${p.number != null ? `#${p.number} ` : ''}${p.name}` : '');

export function eventText(e) {
  const main = personText(e.person);
  switch (e.kind) {
    case 'goal': return !e.person ? t('report_goal_unknown') : e.assist ? t('ev_goal', main, personText(e.assist)) : t('ev_goal_solo', main);
    case 'own_goal': return e.person ? t('ev_own_goal', main) : t('report_kind_own_goal');
    case 'yellow': return t('ev_yellow', main);
    case 'second_yellow': return t('ev_double_yellow', main);
    case 'red': return t('ev_red', main);
    case 'foul': return e.person ? t('ev_foul', main) : t('ev_foul_team');
    default: return t('ev_timeout');
  }
}

function marker(kind) {
  switch (kind) {
    case 'goal': return `<span class="mk">${BALL}</span>`;
    case 'own_goal': return `<span class="mk own">${BALL}</span>`;
    case 'yellow': return `<span class="mk">${card(YELLOW)}</span>`;
    case 'second_yellow': return `<span class="mk">${card(YELLOW, 'back')}${card(RED, 'front')}</span>`;
    case 'red': return `<span class="mk">${card(RED)}</span>`;
    case 'foul': return `<span class="mk muted">${WHISTLE}</span>`;
    default: return '<span class="mk"><span class="tbox" aria-hidden="true">T</span></span>';
  }
}

/** Under each side on the scoreboard: «Faltas 4» (amber at 5, red from 6), «TM» (struck once used), «−1 · 1:42». */
export function futsalStatus(a, ab, now) {
  const one = (s) => {
    const n = ab.fouls(s.id), note = R.foulNote(n), left = ab.timeoutLeft(s.id);
    const downs = ab.reductions(s.id, now).map((end) => R.countdown(end, now)).filter(Boolean)
      .map((x) => `<span class="fs-down" role="timer" aria-label="${attr(t('futsal_one_short_cd', x))}">${esc(t('futsal_one_short', x))}</span>`).join('');
    return `<div class="fs-side"><div class="fs-chips"><span class="fs-fouls ${note ?? ''}">${esc(t('futsal_fouls', n))}</span>
        <span class="fs-tm ${left ? '' : 'used'}" aria-label="${attr(t(left ? 'futsal_timeout_left_cd' : 'futsal_timeout_used_cd'))}">${esc(t('futsal_timeout_short'))}</span></div>
      ${downs}${note ? `<span class="fs-note ${note}">${esc(t(note === 'warning' ? 'futsal_foul_warning' : 'futsal_double_penalty'))}</span>` : ''}</div>`;
  };
  return one(a.fixture.home) + one(a.fixture.away);
}

export function clockNow(r, now) { return R.clockText(R.elapsedSeconds(r, now)); }

/** «Ana», «Ana y Luis», «Ana, Luis y Pepe». */
export function namesText(names) {
  if (names.length <= 1) return names[0] ?? '';
  return t('report_names_and', names.slice(0, -1).join(', '), names[names.length - 1]);
}

const authorLabel = (a) => (a.kind === 'guest' ? t('web_gr_guest_name', a.name) : a.name);

/**
 * The acta's referee line (R.refereeCredits): «Árbitro: Javier Ortega · 1ª parte: Luis (invitado) · 2ª parte: Pepe QA
 * (invitado) · Arbitra ahora: Pepe QA (invitado)»; '' when there is nobody to name.
 */
export function refereeCreditsText(c) {
  return [
    c.assigned ? t('report_referee', c.assigned) : '',
    c.refereed.length ? t('report_refereed_by', namesText(c.refereed.map(authorLabel))) : '',
    ...c.parts.map((x) => (c.quarters ? `${t(`live_phase_quarter_${x.part}`)}: ${namesText(x.authors.map(authorLabel))}`
      : t('report_referee_part', x.part, namesText(x.authors.map(authorLabel))))),
    c.now ? t('report_refereeing_now', authorLabel(c.now)) : '',
  ].filter(Boolean).join(' · ');
}

/** The whole report screen for [a] = { fixture, report, events, roster, mvp, failed, stale }. */
export function actaBody(a, now = Date.now()) {
  const { fixture: f, report: r } = a;
  const ab = R.abilities(a, now);
  const [hg, ag] = ab.goals();
  const p = r.periods ?? R.DEFAULT_PERIODS;
  const caption = [f.leagueName, fixtureHead(f)].filter(Boolean).join(' · ');
  const head = (s) => `<div class="b-side">${sideCrest(s, 40)}<b>${esc(sideName(s))}</b></div>`;
  const board = `<section class="board" aria-label="${attr(t('report_title'))}">
      <div class="b-sides">${head(f.home)}<b class="b-score" aria-live="polite">${ab.started ? `${hg} - ${ag}` : '–'}</b>${head(f.away)}</div>
      ${ab.futsal && ab.started ? `<div class="b-futsal" id="acta-futsal">${futsalStatus(a, ab, now)}</div>` : ''}
      <div class="b-clock"><span class="phase-chip">${esc(stepLabel(r))}</span>${ab.started ? `<b class="clock" id="acta-clock" role="timer">${clockNow(r, now)}</b>` : ''}
        <small>${esc(t('report_periods', t('periods_short', p.count, p.minutes)))}</small></div>
    </section>`;
  const note = !ab.sidesKnown ? t('report_sides_unknown') : ab.assistant ? t('report_assistant_note') : ab.validated ? t('report_locked')
    : !ab.started && ab.editing ? t('report_not_started_note') : ab.started ? t('report_official_note') : '';
  const credits = refereeCreditsText(R.refereeCredits(a, a.me));
  const status = `<div class="r-status">${ab.started ? statusTag(r.phase, r.status) : ''}${credits ? `<small class="r-credits">${esc(credits)}</small>` : ''}</div>
    ${note ? `<p class="note">${esc(note)}</p>` : ''}${ab.futsal && ab.editing ? `<p class="note">${esc(t('futsal_report_note'))}</p>` : ''}`;
  const offline = a.failed ? `<div class="offline" role="alert"><p>${esc(t('web_ref_offline'))}</p>
      <button type="button" class="btn small" data-act="acta-retry">${esc(t('web_retry'))}</button></div>` : '';
  const stale = !a.failed && a.stale ? `<p class="banner soft" role="status">${esc(t('web_ref_stale'))}</p>` : '';
  const whistle = ab.next ? `<button type="button" class="btn primary block whistle" data-act="acta-next">${WHISTLE}<span>${esc(nextLabel(ab.next, p))}</span></button>` : '';
  const controls = ab.canWriteLines ? `<section class="card controls"><div class="ctl-cols">${[f.home, f.away].map((s) => `<div class="ctl-col">
      <div class="ctl-team">${sideCrest(s, 24)}<b>${esc(sideName(s))}</b></div>
      <button type="button" class="act goal" data-act="acta-ev" data-kind="goal" data-side="${attr(s.id)}" aria-label="${attr(t('cd_report_goal', s.name))}">${BALL}<span>${esc(t('report_act_goal'))}</span></button>
      <div class="ctl-cards">
        <button type="button" class="act" data-act="acta-ev" data-kind="yellow" data-side="${attr(s.id)}" aria-label="${attr(t('cd_report_yellow', s.name))}">${card(YELLOW)}<span>${esc(t('report_act_yellow'))}</span></button>
        <button type="button" class="act" data-act="acta-ev" data-kind="red" data-side="${attr(s.id)}" aria-label="${attr(t('cd_report_red', s.name))}">${card(RED)}<span>${esc(t('report_act_red'))}</span></button></div>
      ${ab.futsal ? `<button type="button" class="act thin" data-act="acta-ev" data-kind="foul" data-side="${attr(s.id)}" aria-label="${attr(t('cd_report_foul', s.name))}"><span>${esc(t('futsal_add_foul'))}</span></button>
        <button type="button" class="act thin" data-act="acta-timeout" data-side="${attr(s.id)}" aria-label="${attr(t('cd_report_timeout', s.name))}" ${ab.canCallTimeout(s.id) ? '' : 'disabled'}><span>${esc(t('futsal_timeout'))}</span></button>` : ''}
    </div>`).join('')}</div></section>` : '';
  const mvpCard = a.mvp || r.phase === 'final' ? `<section class="card"><p class="label">${esc(t('report_mvp_title'))}</p>
      <p><b>${esc(a.mvp ? (a.mvp.name ? personText(a.mvp) : a.mvp.number != null ? t('report_mvp_hidden', a.mvp.number) : t('report_mvp_hidden_no_number')) : t('report_mvp_not_picked'))}</b></p>
      <p class="note">${esc(t('report_mvp_note'))}</p>
      ${ab.editing && r.phase === 'final' ? `<button type="button" class="btn ${a.mvp ? '' : 'primary'} block" data-act="acta-mvp">${esc(t(a.mvp ? 'report_mvp_change' : 'report_mvp_pick'))}</button>` : ''}</section>` : '';
  const sideById = (id) => (id === f.away.id ? f.away : f.home);
  const lines = R.ordered(a.events).map((e) => {
    const min = R.formatMinute(e.minute, e.added);
    const dbl = e.kind === 'foul' && ab.foulNumber(e) > R.WARNING_FOULS ? `<span class="tl-double">${esc(t('futsal_double_penalty'))}</span>` : '';
    const inner = `<span class="tl-min">${min ? `${esc(min)}′` : ''}</span>${marker(e.kind)}<span class="tl-text"><span>${esc(eventText(e))}</span>${dbl}<small>${esc([sideName(sideById(e.side)), e.guestName ? t('web_gr_guest_name', e.guestName) : ''].filter(Boolean).join(' · '))}</small></span>`;
    return `<li>${ab.canWriteLines ? `<button type="button" class="tl-row" data-act="acta-edit" data-id="${attr(e.id)}">${inner}${ICON.chevron}</button>` : `<div class="tl-row">${inner}</div>`}</li>`;
  }).join('');
  const timeline = `<section class="card"><p class="label">${esc(t('live_events'))}</p>
      ${a.events.length ? (ab.canWriteLines ? `<p class="note">${esc(t('report_edit_hint'))}</p>` : '') : `<p class="muted">${esc(t('live_no_events'))}</p>`}
      ${lines ? `<ul class="tl">${lines}</ul>` : ''}</section>`;
  return `${caption ? `<p class="caption">${f.leagueName ? leagueLogo(f.logoPath, 16) : ''}${esc(caption)}</p>` : ''}${board}${status}${offline}${stale}${whistle}${penaltiesCard(a, ab)}${controls}${ab.sidesKnown ? sanctionedCard(a) : ''}${mvpCard}${timeline}${guestsCard(a, ab)}`;
}

/**
 * «Invitados» (Android's GuestsCard): each side's guests («Invitados 1/2»), «Quitar» on each and «Añadir invitado»
 * while the report can be written. A league without guests says so; a side at the maximum keeps the button off and says why.
 */
export function guestsCard(a, ab) {
  const f = a.fixture, max = a.report.maxGuests ?? 0;
  if (!ab.sidesKnown) return '';
  const any = [f.home, f.away].some((s) => R.guestsOf(a.roster, s.id).length);
  if (max <= 0 && !any) return ab.editing ? `<p class="note">${esc(t('report_guests_none_allowed'))}</p>` : '';
  if (!any && !ab.editing) return '';
  const side = (s) => {
    const list = R.guestsOf(a.roster, s.id);
    const block = ab.guestBlock(s.id);
    const rows = list.map((g) => `<li class="g-row"><b class="num">${g.number ?? ''}</b><span class="g-name">${esc(g.name)}</span>
        ${ab.editing ? `<button type="button" class="btn small danger-text" data-act="acta-guest-del" data-id="${attr(g.id)}" aria-label="${attr(t('web_ref_guest_remove_cd', g.name))}">${esc(t('league_helper_remove'))}</button>` : ''}</li>`).join('');
    const why = block === 'limit' ? `<p class="note" id="g-why-${attr(s.id)}">${esc(t('league_error_guest_limit'))}</p>` : '';
    const add = ab.editing && max > 0 ? `<button type="button" class="btn small block" data-act="acta-guest" data-side="${attr(s.id)}"
        ${block ? `disabled aria-describedby="g-why-${attr(s.id)}"` : ''}>${PLUS}<span>${esc(t('report_guest_add'))}</span></button>${why}` : '';
    return `<div class="g-side"><div class="g-head">${sideCrest(s, 24)}<b>${esc(sideName(s))}</b>
        <span class="g-count">${esc(max > 0 ? t('web_ref_guests_count', list.length, max) : String(list.length))}</span></div>
      ${rows ? `<ul class="g-list">${rows}</ul>` : ''}${add}</div>`;
  };
  return `<section class="card guests" aria-label="${attr(t('report_guests'))}"><p class="label">${esc(t('report_guests'))}</p>
    ${max > 0 ? `<p class="note">${esc(tp('report_guests_max', max))}</p>` : ''}${side(f.home)}${side(f.away)}</section>`;
}

// ---------- Dialogs ----------

const KIND_LABEL = { goal: 'report_kind_goal', own_goal: 'report_kind_own_goal', yellow: 'report_kind_yellow', second_yellow: 'report_kind_second_yellow', red: 'report_kind_red', foul: 'report_kind_foul', timeout: 'report_kind_timeout' };
const key = (p) => (p ? `${p.kind}:${p.id}` : '');

/** [banned] = C.sanctionedKeys(a.sanctioned): those players carry a «Sancionado» chip (a warning, still pickable). */
function options(name, list, picked, none, banned = new Map()) {
  const row = (value, label, extra = '') => `<label class="opt"><input type="radio" name="${name}" value="${attr(value)}" ${picked === value ? 'checked' : ''}><span>${label}</span>${extra}</label>`;
  return (none ? row('', esc(none)) : '') + list.map((p) => row(key(p), `${p.number != null ? `<b class="num">${p.number}</b>` : '<b class="num"></b>'}${esc(p.name)}`,
    (p.kind === 'guest' ? `<span class="tag small">${esc(t('report_guest_tag'))}</span>` : '') + (banned.has(key(p)) ? sanctionedChip() : ''))).join('');
}

/**
 * «Sancionados» of this match (fixture_sanctioned, read once per acta load): who, his side and the matches left.
 * Only a warning: the referee can still write any line for them.
 */
export function sanctionedCard(a) {
  const banned = C.sanctionedKeys(a.sanctioned);
  const f = a.fixture;
  const people = a.roster.filter((p) => banned.has(key(p)));
  if (!people.length) return '';
  const side = (id) => (id === f.away.id ? f.away : f.home);
  return `<section class="card sanctioned-card" aria-label="${attr(t('cards_sanctioned_title'))}"><p class="label">${esc(t('cards_sanctioned_title'))}</p>
    <ul class="g-list">${people.map((p) => `<li class="g-row"><b class="num">${p.number ?? ''}</b><span class="g-name">${esc(p.name)}<small>${esc(sideName(side(p.side)))}</small></span>
      ${sanctionedChip()}</li>`).join('')}</ul></section>`;
}

/** The line dialog (new or [d.editing]): kind, side, minute, player and assist; Android's ReportEventDialog. */
export function eventForm(a, d) {
  const futsal = a.report.gameFormat === '5';
  const people = a.roster.filter((p) => p.side === d.side);
  const banned = C.sanctionedKeys(a.sanctioned);
  const picked = people.find((p) => key(p) === d.person) ?? null;
  const second = d.kind === 'yellow' && R.cardKind('yellow', picked, a.events, d.editing?.id) === 'second_yellow';
  const ok = !d.busy && !(R.needsPerson(d.kind) && !picked);
  const kinds = R.KINDS.filter((k) => !R.futsalOnly(k) || futsal);
  const pill = (attrs, on, label) => `<button type="button" class="chip ${on ? 'on' : ''}" ${attrs} aria-pressed="${on}">${esc(label)}</button>`;
  return `<form method="dialog" novalidate>
    <h2 class="h">${esc(t(d.editing ? 'report_edit_title' : 'report_event_title'))}</h2>
    <div class="chips" role="group">${kinds.map((k) => pill(`data-kind="${k}"`, k === d.kind, t(KIND_LABEL[k]))).join('')}</div>
    <div class="chips" role="group">${[a.fixture.home, a.fixture.away].map((s) => pill(`data-side="${attr(s.id)}"`, s.id === d.side, s.name)).join('')}</div>
    <label class="field"><span>${esc(t('report_minute'))}</span><input name="minute" inputmode="tel" autocomplete="off" maxlength="6" value="${attr(d.minute)}" placeholder="${attr(t('report_minute_hint'))}"></label>
    ${d.badMinute ? `<p class="error" role="alert">${esc(t('report_minute_bad'))}</p>` : ''}
    ${second ? `<p class="error">${esc(t('report_second_yellow_note'))}</p>` : ''}
    ${d.kind !== 'timeout' ? `<fieldset class="pick"><legend class="label">${R.needsPerson(d.kind) ? requiredLabel(t('report_player')) : esc(t('report_player'))}</legend>
      ${options('person', people, d.person, R.isGoal(d.kind) ? t('report_unknown_scorer') : d.kind === 'foul' ? t('report_no_player') : null, banned)}
      ${people.length ? '' : `<p class="note">${esc(t('report_no_players'))}</p>`}</fieldset>` : ''}
    ${d.kind === 'goal' ? `<fieldset class="pick"><legend class="label">${esc(t('report_assist'))}</legend>
      ${options('assist', people.filter((p) => key(p) !== d.person), d.assist, t('report_no_assist'), banned)}</fieldset>` : ''}
    ${R.needsPerson(d.kind) ? requiredNote() : ''}
    ${d.error ? `<p class="error" role="alert">${esc(d.error)}</p>` : ''}
    <div class="row end sheet-actions">
      ${d.editing ? `<button type="button" class="btn danger-text" data-remove>${esc(t('report_edit_remove'))}</button>` : ''}
      <button type="button" class="btn" data-close>${esc(t('dialog_cancel'))}</button>
      <button class="btn primary" ${ok ? '' : 'disabled'}>${esc(d.busy ? t('web_loading') : t(d.editing ? 'dialog_save' : 'report_add'))}</button></div>
  </form>`;
}

/** «Elige el MVP del partido»: both rosters (guests too), «Sin MVP»; «Ahora no» skips it. */
export function mvpForm(a, d) {
  const banned = C.sanctionedKeys(a.sanctioned);
  const group = (s) => `<p class="label">${esc(s.name)}</p>${options('mvp', a.roster.filter((p) => p.side === s.id), d.picked, null, banned)}`;
  return `<form method="dialog" novalidate>
    <h2 class="h">${esc(t('report_mvp_pick_title'))}</h2><p class="note">${esc(t('report_mvp_pick_hint'))}</p>
    <fieldset class="pick">${options('mvp', [], d.picked, t('report_mvp_none'))}${group(a.fixture.home)}${group(a.fixture.away)}</fieldset>
    ${d.error ? `<p class="error" role="alert">${esc(d.error)}</p>` : ''}
    <div class="row end sheet-actions"><button type="button" class="btn" data-close>${esc(t('report_mvp_later'))}</button>
      <button class="btn primary" ${d.busy ? 'disabled' : ''}>${esc(t('dialog_save'))}</button></div>
  </form>`;
}

/** «Añadir invitado» for [d.side]: Nombre (2–60) and an optional Dorsal (0–99); Android's GuestDialog. */
export function guestForm(a, d) {
  const s = d.side === a.fixture.away.id ? a.fixture.away : a.fixture.home;
  const ok = !d.busy && d.name.trim().length > 0;
  return `<form method="dialog" novalidate>
    <h2 class="h">${esc(t('report_guest_add'))}</h2>
    <div class="ctl-team">${sideCrest(s, 24)}<b>${esc(s.name)}</b></div>
    <label class="field"><span>${requiredLabel(t('report_guest_name'))}</span><input name="gname" autocomplete="off" maxlength="${R.GUEST_NAME_MAX}" required aria-required="true" value="${attr(d.name)}"></label>
    <label class="field"><span>${esc(t('report_guest_number'))} <small>${esc(t('web_optional'))}</small></span><input name="number" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" value="${attr(d.number)}"></label>
    <p class="note">${esc(t('league_guests_hint'))}</p>
    ${requiredNote()}
    ${d.error ? `<p class="error" role="alert">${esc(d.error)}</p>` : ''}
    <div class="row end sheet-actions"><button type="button" class="btn" data-close>${esc(t('dialog_cancel'))}</button>
      <button class="btn primary" data-save ${ok ? '' : 'disabled'}>${esc(d.busy ? t('web_loading') : t(d.offline ? 'web_retry' : 'report_add'))}</button></div>
  </form>`;
}

/**
 * «Penaltis» (Android's PenaltiesCard): at full time of a level knockout, «Apuntar penaltis»; once written the
 * shoot-out and «Cambiar penaltis» while the report can be written. Nothing when the report has no tie ([a.tie]).
 */
export function penaltiesCard(a, ab) {
  const step = R.penaltiesStep(a.report.phase, a.tie);
  if (step === 'none') return '';
  const done = step === 'done';
  return `<section class="card"><p class="label">${esc(t('penalties_title'))}</p>
    ${done ? `<p><b>${esc(t('penalties_score', `${a.tie.penaltiesHome}–${a.tie.penaltiesAway}`))}</b></p>` : `<p>${esc(t('penalties_report_ask'))}</p>`}
    ${ab.editing ? `<button type="button" class="btn ${done ? '' : 'primary'} block" data-act="acta-pens">${esc(t(done ? 'penalties_change' : 'penalties_add'))}</button>` : ''}</section>`;
}

/** «Tanda de penaltis»: one number per side (0–99, different). */
export function penaltiesForm(a, d) {
  const f = a.fixture;
  const row = (s, name, value) => `<label class="field pens-row"><span class="ctl-team">${sideCrest(s, 24)}<b>${requiredLabel(s.name)}</b></span>
      <input name="${name}" inputmode="numeric" pattern="[0-9]*" maxlength="2" autocomplete="off" required aria-required="true" value="${attr(value)}"></label>`;
  return `<form method="dialog" novalidate>
    <h2 class="h">${esc(t('penalties_dialog_title'))}</h2>
    ${row(f.home, 'home', d.home)}${row(f.away, 'away', d.away)}
    ${requiredNote()}
    ${d.error ? `<p class="error" role="alert">${esc(d.error)}</p>` : ''}
    <div class="row end sheet-actions"><button type="button" class="btn" data-close>${esc(t('dialog_cancel'))}</button>
      <button class="btn primary" ${d.busy ? 'disabled' : ''}>${esc(d.busy ? t('web_loading') : t('dialog_save'))}</button></div>
  </form>`;
}

export const rosterKey = key;
