// HTML of «Tarjetas y sanciones» on the web (0059), read only: Equipo › Tarjetas (sancionados, the rule, the ranking),
// the «Mis números» line and the referee acta's «Sancionado» flags. Pure builders (data via esc()).
import { t, tp } from './i18n.js';
import { esc, shortDate } from './ui.js';
import * as C from './logic/cards.js';

/** «Hugo Martín», or «#4» when the server hides the name. */
export const nameText = (x) => C.shownName(x) ?? t('cards_hidden_player', C.hiddenNumber(x));

/** «J9 vs Atlético Valle» / «12 dic vs Rival»; a manual sanction without a match shows its date. */
export function originText(s) {
  const l = C.matchLabel(s.origin);
  if (l) return t(l.key, ...(l.date ? [l.args[0] ? shortDate(l.args[0]) : '—', l.args[1]] : l.args));
  return s.originDate ? shortDate(s.originDate) : '';
}

const label = (d) => t(d.key, ...d.args);

/** «Regla: 1 partido por roja, 1 partido por doble amarilla y 1 partido por cada 3 amarillas.» */
export const ruleLine = (r) => t('cards_rule_line', tp('cards_matches_n', r.redMatches), tp('cards_matches_n', r.doubleYellowMatches), r.yellowLimit);

/** «🟨 2   🟥 0». */
export const countsLine = (p) => t('cards_line', p.yellows, p.reds);

/** One pending sanction: who (+ team in a league), why, where, what is left, the note. */
export function sanctionRow(s, { rules = C.DEFAULT_RULES, league = false, myPlayerId = null } = {}) {
  const origin = originText(s);
  const facts = [label(C.reasonLabel(s, rules)), origin].filter(Boolean).join(' · ');
  return `<li class="cards-row sanction${myPlayerId && s.playerId === myPlayerId ? ' me' : ''}">
    <div class="cards-who"><b>${esc(nameText(s))}</b>${league && s.teamName ? `<small>${esc(s.teamName)}</small>` : ''}</div>
    <p class="cards-facts">${esc(facts)}</p>
    <p class="cards-left">${esc(tp('cards_left_n', s.pending))}</p>
    ${s.served > 0 ? `<p class="note">${esc(t('cards_served_of', s.served, s.matches))}</p>` : ''}
    ${C.changed(s) ? `<p class="note">${esc(t('cards_changed', tp('cards_matches_n', s.ruleMatches)))}</p>` : ''}
    ${s.note ? `<p class="cards-note">${esc(s.note)}</p>` : ''}
  </li>`;
}

/** One ranking row: name (+ team in a league), «🟨 n   🟥 n». */
export function rankingRow(p, { league = false, myPlayerId = null } = {}) {
  return `<li class="cards-row rank${myPlayerId && p.playerId === myPlayerId ? ' me' : ''}">
    <div class="cards-who"><b>${esc(nameText(p))}</b>${league && p.teamName ? `<small>${esc(p.teamName)}</small>` : ''}</div>
    <span class="cards-count">${esc(countsLine(p))}</span></li>`;
}

/** Equipo › Tarjetas: «Sancionados» first, the rule line, then the ranking «Tarjetas». */
export function cardsBody(b, { myPlayerId = null } = {}) {
  const league = b.scope?.kind === 'league';
  const opts = { rules: b.rules, league, myPlayerId };
  const pend = C.sanctioned(b.sanctions);
  return `${league && b.scope.name ? `<p class="note">${esc(b.scope.name)}</p>` : ''}
    <h2 class="label">${esc(t('cards_sanctioned_title'))}</h2>
    ${pend.length ? `<ul class="cards-list">${pend.map((s) => sanctionRow(s, opts)).join('')}</ul>` : `<p class="empty small">${esc(t('cards_sanctioned_empty'))}</p>`}
    <p class="note cards-rule">${esc(ruleLine(b.rules))}</p>
    <h2 class="label">${esc(t('cards_ranking_title'))}</h2>
    ${b.players.length ? `<ul class="cards-list">${b.players.map((p) => rankingRow(p, opts)).join('')}</ul>` : `<p class="empty small">${esc(t('cards_ranking_empty'))}</p>`}`;
}

/** «Mis números»: «Amarillas acumuladas: 2 de 3» and, with matches left, «Sancionado: 1 partido» (red). '' when nothing. */
export function myCardsLine(st) {
  if (!st) return '';
  return `<p class="my-cards"><span>${esc(t('cards_accumulated', st.accumulated, st.limit))}</span>
    ${st.pending > 0 ? `<b class="cards-banned">${esc(tp('cards_sanctioned_n', st.pending))}</b>` : ''}</p>`;
}

/** The acta's warning chip (never blocking). */
export const sanctionedChip = () => `<span class="tag small no">${esc(t('cards_status_sanctioned'))}</span>`;
