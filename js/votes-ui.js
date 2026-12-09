// HTML of «Votaciones» on the web: the team's and club's votes and, for whoever speaks for the team in a league, the
// league's secret votes and availability polls (0057). Pure builders: a state object in, markup out (data via esc()).
// Players and delegates see and answer here; creating, closing and deleting stay in the Android app.
import { t, tp, lang } from './i18n.js';
import { esc, attr, ICON, shortDate, requiredLabel, requiredNote } from './ui.js';
import { shortTime } from './logic/time.js';
import * as V from './logic/votes.js';

const svg = (paths, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const BALLOT = svg('<path d="M4 13h16v7H4z"/><path d="M7 13V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v8"/><path d="M9.5 8.5l2 2 3.5-4"/>');
const CHECK = svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 'ico tick');
const LOCK = svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 'ico small');

/** «mié 11 dic · 20:00» from a local 'YYYY-MM-DDTHH:MM:SS'. */
export const when = (stamp) => (stamp ? `${shortDate(stamp.slice(0, 10))} · ${shortTime(stamp.slice(11))}` : '');

const votesHref = (teamId) => `#/t/${attr(teamId)}/votes`;

// ---------- Inicio ----------

/** The Inicio card of what is still to answer, each line with «Votar» / «Responder»; '' when nothing is. [summary] = V.pending(). */
export function homeTodo(teamId, summary) {
  const line = (text, btn) => `<li><span>${esc(text)}</span><a class="btn small primary" href="${votesHref(teamId)}">${esc(t(btn))}</a></li>`;
  const lines = [
    summary.votes ? line(tp('panel_votes_open', summary.votes), 'panel_do_vote') : '',
    ...summary.leagueVotes.map((a) => line(t('panel_league_vote_open', a.question), 'panel_do_vote')),
    ...summary.polls.map((a) => line(t('panel_poll_unanswered', a.question), 'panel_do_answer')),
  ].filter(Boolean);
  return lines.length ? `<ul class="vote-todo" aria-label="${attr(t('votes_title'))}">${lines.join('')}</ul>` : '';
}

/** The permanent way into the list: «Votaciones · N abiertas» (or «Vota y mira los resultados»). */
export function votesRow(teamId, summary) {
  return `<a class="space votes-row" href="${votesHref(teamId)}"><span class="whistle-badge">${BALLOT}</span>
    <span class="info"><b>${esc(t('votes_title'))}</b><small class="${summary.open ? 'strong' : ''}">${esc(summary.open ? tp('votes_row_open', summary.open) : t('votes_row_hint'))}</small></span>${ICON.chevron}</a>`;
}

// ---------- The list ----------

/** The page body: open votes, closed votes, then «De la liga» (only when the team has league asks). */
export function votesBody({ votes, asks, editing = new Set(), busy = false }) {
  const open = votes.filter((v) => v.isOpen), closed = votes.filter((v) => !v.isOpen);
  const parts = [`<h2 class="h page-title">${esc(t('votes_title'))}</h2>`];
  if (!votes.length && !asks.length) parts.push(`<p class="empty">${esc(t('votes_empty'))}</p>`);
  if (open.length) parts.push(`<h2 class="label">${esc(t('votes_open_section'))}</h2>${open.map((v) => voteCard(v, busy)).join('')}`);
  if (asks.length) parts.push(`<h2 class="label">${esc(t('votes_league_section'))}</h2>${asks.map((a) => (a.kind === 'vote' ? leagueVoteCard(a, busy) : pollCard(a, editing.has(a.id), busy))).join('')}`);
  if (closed.length) parts.push(`<h2 class="label">${esc(t('votes_closed_section'))}</h2>${closed.map((v) => voteCard(v, busy)).join('')}`);
  return parts.join('');
}

/** One team or club vote. Options are buttons while I can vote (mine pressed); results as bars when the server sends them. */
export function voteCard(v, busy = false) {
  const aud = V.audienceLabel(v);
  const rows = V.results(v);
  const shown = V.showsResults(v);
  const option = (r) => {
    const inner = `<span class="opt-fill" style="width:${shown ? r.pct : 0}%"></span>
      <span class="opt-label">${r.mine ? CHECK : ''}<span>${esc(r.label)}</span></span>
      ${shown ? `<span class="opt-count"><b>${r.count}</b><small>${esc(V.percent(r.pct, lang()))}</small></span>` : ''}`;
    const cls = `vote-opt${r.mine ? ' mine' : ''}${shown && r.leader && !v.isOpen ? ' leader' : ''}`;
    return v.canVote
      ? `<button type="button" class="${cls}" data-act="vote-cast" data-vote="${attr(v.id)}" data-choice="${r.index}" aria-pressed="${r.mine}" ${busy ? 'disabled' : ''}>${inner}</button>`
      : `<div class="${cls}">${inner}</div>`;
  };
  const min = V.minState(v);
  const notes = [];
  if (v.canVote && v.myChoice != null) notes.push(t('vote_change_hint'));
  if (!shown) notes.push(t('vote_results_after'));
  else if (!v.seesNames) notes.push(t('vote_counts_only'));
  if (v.seesNames) notes.push(t('vote_names_hint'));
  return `<article class="card vote-card${v.isOpen ? '' : ' closed'}" id="vote-${attr(v.id)}">
    <p class="vote-meta"><span class="tag small">${esc(t('vote_for_audience', t(aud.key, ...aud.args)))}</span>
      ${v.creatorName ? `<small>${esc(t('vote_by', v.creatorName))}</small>` : ''}</p>
    <h3 class="vote-q">${esc(v.question)}</h3>
    <p class="vote-when">${ICON.clock}<span>${esc(v.isOpen ? t('vote_closes', when(v.closesAt)) : t('vote_closed_on', when(v.closesAt)))}</span></p>
    <div class="vote-opts" role="group" aria-label="${attr(v.question)}">${rows.map(option).join('')}</div>
    ${!v.isOpen && v.myChoice != null ? `<p class="vote-mine">${esc(t('vote_your_choice', v.options[v.myChoice] ?? ''))}</p>` : ''}
    <p class="vote-turnout"><b>${esc(t('vote_turnout', v.voted, v.electorate))}</b>
      ${min ? `<span class="min ${min}">${esc(t(V.MIN_KEYS[min], V.percent(v.minParticipation, lang())))}</span>` : ''}</p>
    ${notes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}
    ${v.seesNames ? `<button type="button" class="btn small block" data-act="vote-voters" data-vote="${attr(v.id)}">${esc(t('vote_see_voters'))}</button>` : ''}
  </article>`;
}

/** A secret league vote for the team I speak for: one final vote (confirmed first), totals only once closed. */
export function leagueVoteCard(a, busy = false) {
  const totals = V.leagueTotals(a);
  let body;
  if (a.isOpen && !a.answered) {
    body = `<p class="vote-for">${esc(t('league_vote_for_team', a.leagueTeamName))}</p>
      <div class="league-btns n${V.leagueChoices(a).length}">${V.leagueChoices(a).map((c) => `<button type="button" class="btn lv-${c}" data-act="league-vote"
        data-vote="${attr(a.id)}" data-lt="${attr(a.leagueTeamId)}" data-choice="${c}" data-team="${attr(a.leagueTeamName)}" ${busy ? 'disabled' : ''}>${esc(t(V.LEAGUE_CHOICE_KEYS[c]))}</button>`).join('')}</div>`;
  } else {
    body = a.answered ? `<p class="done">${CHECK}<span>${esc(t('league_vote_done', a.leagueTeamName))}</span></p>` : '';
  }
  return `<article class="card vote-card league${a.isOpen ? '' : ' closed'}" id="ask-${attr(a.id)}">
    <p class="vote-meta"><span class="tag small">${esc(t('league_vote_from', a.leagueName))}</span></p>
    <h3 class="vote-q">${esc(a.question)}</h3>
    <p class="vote-when">${ICON.clock}<span>${esc(a.isOpen ? t('league_vote_open_until', when(a.closesAt)) : t('vote_closed_on', when(a.closesAt)))}</span></p>
    ${body}
    ${totals ? `<p class="league-total"><b>${esc(t(totals.key, ...totals.args))}</b><small>${esc(t('league_vote_turnout', totals.voted, totals.teamCount))}</small></p>`
      : a.isOpen ? `<p class="note">${esc(t('league_vote_results_on_close'))}</p>` : ''}
    <p class="secret">${LOCK}<span>${esc(t('league_vote_secret'))}</span></p>
  </article>`;
}

/** «Consulta de disponibilidad»: Puede / No puede + an optional note, changed while it is open. */
export function pollCard(a, editing = false, busy = false) {
  const dates = [t('poll_dates', shortDate(a.dateFrom), shortDate(a.dateTo)), a.matchday ? t('match_matchday', a.matchday) : ''].filter(Boolean).join(' · ');
  const answer = a.canPlay == null ? '' : t(a.canPlay ? 'poll_can' : 'poll_cant');
  const form = `<form class="poll-form" data-poll="${attr(a.id)}" data-lt="${attr(a.leagueTeamId)}" novalidate>
      <div class="segs" role="radiogroup" aria-label="${attr(t('poll_title'))}">
        <label class="seg can"><input type="radio" name="can" value="1" ${a.canPlay === true ? 'checked' : ''}><span>${esc(t('poll_can'))}</span></label>
        <label class="seg cant"><input type="radio" name="can" value="0" ${a.canPlay === false ? 'checked' : ''}><span>${esc(t('poll_cant'))}</span></label></div>
      <label class="field"><span>${esc(t('poll_note'))}</span><input name="note" maxlength="${V.NOTE_MAX}" value="${attr(a.note)}" placeholder="${attr(t('poll_note_hint'))}" autocomplete="off"></label>
      ${requiredNote()}
      <p class="error" role="alert" hidden></p>
      <button class="btn primary block" ${busy ? 'disabled' : ''}>${esc(t('poll_send'))}</button></form>`;
  const answered = `<div class="poll-answer"><p><b class="${a.canPlay ? 'can' : 'cant'}">${esc(t('poll_your_answer', answer))}</b>
      ${a.note ? `<small>${esc(a.note)}</small>` : ''}</p>
      ${a.isOpen ? `<button type="button" class="btn small" data-act="poll-change" data-poll="${attr(a.id)}">${esc(t('poll_change'))}</button>` : ''}</div>`;
  const asking = !(a.answered && !editing) && a.isOpen;
  return `<article class="card vote-card poll" id="ask-${attr(a.id)}">
    <p class="vote-meta"><span class="tag small">${esc(t('poll_title'))}</span><small>${esc(t('league_vote_from', a.leagueName))}</small></p>
    <h3 class="vote-q">${asking ? requiredLabel(a.question) : esc(a.question)}</h3>
    <p class="vote-when">${ICON.calendar}<span>${esc(dates)}</span></p>
    ${a.answered && !editing ? answered : a.isOpen ? form : ''}
  </article>`;
}

/** «Quién ha votado» (only for whoever sees names): grouped by option, then «Sin votar». */
export function votersSheet(v, rows) {
  const { groups, notVoted } = V.groupVoters(v.options, rows);
  const block = (title, names, cls = '') => `<section class="voters ${cls}"><p class="label">${esc(title)} · ${names.length}</p>
    ${names.length ? `<ul>${names.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p class="note">—</p>'}</section>`;
  return `<div class="sheet-body"><h2 class="h">${esc(t('vote_voters_title'))}</h2><p class="muted">${esc(v.question)}</p>
    ${groups.map((g) => block(g.label, g.names)).join('')}${block(t('vote_not_voted'), notVoted, 'none')}
    <div class="row end sheet-actions"><button type="button" class="btn" data-close>${esc(t('web_close'))}</button></div></div>`;
}
