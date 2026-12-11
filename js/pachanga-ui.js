// HTML of a «pachanga» (open friendly, 0060) opened from its WhatsApp link: the match, my one action and, when the
// server shows them, who plays with the yellow bib, without it, and the reserves. Pure builders (data via esc());
// organizing stays in the Android app. Rules in logic/pachanga.js.
import { t, lang } from './i18n.js';
import { esc, attr, ICON, topBar } from './ui.js';
import { mapsUrl } from './logic/mapping.js';
import { isAndroidAgent } from './logic/join.js';
import * as P from './logic/pachanga.js';

const pachTitle = (m) => m?.title || t('web_pach_default_title');
const dot = (side) => `<span class="pach-dot ${side === 'peto' ? 'peto' : 'sin'}" aria-hidden="true"></span>`;

/** «Abrir en la app» (rootsclub://pachanga/<CODE>): only on Android phones, the only ones with the app. */
export function openInApp(code, ua) {
  return isAndroidAgent(ua) ? `<a class="btn block" href="${attr(P.pachangaAppLink(code))}">${esc(t('web_link_open_app'))}</a>` : '';
}

/** Signed out with a pachanga link waiting (welcome screen). */
export function waitingCard(code, ua) {
  return `<div class="join-waiting" role="note"><p>${esc(t('web_pach_waiting', code))}</p>
    ${isAndroidAgent(ua) ? `<div class="row"><a class="btn small" href="${attr(P.pachangaAppLink(code))}">${esc(t('web_link_open_app'))}</a></div>` : ''}</div>`;
}

function head(m) {
  const when = P.pachangaWhen(m.startsAt, lang());
  const maps = m.place ? mapsUrl({ ground: m.place }) : null;
  return `<section class="card pach-head">
    <h2 class="h big">${esc(pachTitle(m))}</h2>
    ${when ? `<p class="pach-line">${ICON.clock}<b>${esc(when)}</b></p>` : ''}
    ${m.place ? `<p class="pach-line">${ICON.pin}<span>${esc(m.place)}${maps ? ` · <a class="link inline" href="${attr(maps)}" target="_blank" rel="noopener">${esc(t('day_directions'))}</a>` : ''}</span></p>` : ''}
    ${m.organizerName ? `<p class="pach-line">${ICON.user}<span>${esc(t('web_pach_organizer', m.organizerName))}</span></p>` : ''}
    <p class="pach-line">${ICON.team}<span>${esc(t('web_pach_spots', m.taken, m.spots))}</span></p>
    ${m.priceNote ? `<p class="pach-line">${ICON.money}<span>${esc(m.priceNote)}</span></p>` : ''}
    ${m.notes ? `<p class="pre pach-notes">${esc(m.notes)}</p>` : ''}
  </section>`;
}

const button = (act, key, { busy, primary = false, danger = false } = {}) =>
  `<button type="button" class="btn block${primary ? ' primary' : ''}${danger ? ' danger-text' : ''}" data-act="${act}" ${busy ? 'disabled' : ''}>${esc(busy ? t('web_pach_sending') : t(key))}</button>`;

/** My state and its one action (or none). */
function action(m, busy) {
  const st = P.pachangaState(m);
  switch (st) {
    case 'ask':
      return `<section class="card pach-status">${button('pach-ask', 'web_pach_ask', { busy, primary: true })}</section>`;
    case 'pending':
      return `<section class="card pach-status"><p class="pach-say">${esc(t('web_pach_pending'))}</p>${button('pach-leave', 'web_pach_withdraw', { busy })}</section>`;
    case 'in': {
      const side = m.mySide === 'peto' ? 'web_pach_side_peto' : m.mySide === 'sin' ? 'web_pach_side_sin' : '';
      return `<section class="card pach-status ok"><p class="pach-say big">${esc(t('web_pach_in'))}</p>
        ${side ? `<p class="pach-side">${dot(m.mySide)}<span>${esc(t(side))}</span></p>` : ''}
        ${button('pach-leave', 'web_pach_cant_go', { busy, danger: true })}</section>`;
    }
    case 'reserve': {
      const n = P.reservePosition(m.players);
      return `<section class="card pach-status"><p class="pach-say">${esc(n ? t('web_pach_reserve', n) : t('web_pach_reserve_plain'))}</p>
        ${button('pach-leave', 'web_pach_cant_go', { busy, danger: true })}</section>`;
    }
    case 'declined':
      return `<section class="card pach-status"><p class="pach-say">${esc(t('web_pach_declined'))}</p></section>`;
    case 'organizer':
      return `<section class="card pach-status"><p class="pach-say">${esc(t('web_pach_organizer_note'))}</p></section>`;
    case 'played':
      return played(m);
    case 'closed':
      return `<section class="card pach-status"><p class="pach-say">${esc(t('web_pach_closed'))}</p></section>`;
    default:
      return '';
  }
}

/** «Partido jugado» and, when the goals are visible, the score by side and who scored. */
function played(m) {
  const score = P.scoreBySide(m.goals);
  const goals = P.scorers(m.goals, m.players);
  const line = (g) => `<li>${dot(g.side)}<span>${esc(g.scorer ?? t('web_pach_unknown_player'))}${g.assist ? ` <small>(${esc(t('web_pach_assist', g.assist))})</small>` : ''}</span></li>`;
  return `<section class="card pach-status"><p class="pach-say big">${esc(t('web_pach_played'))}</p>
    ${goals.length ? `<div class="pach-score" role="group" aria-label="${attr(t('web_pach_played'))}">
        <span class="pach-team">${dot('peto')}<span>${esc(t('web_pach_list_peto'))}</span></span>
        <b class="pach-goals">${score.peto} – ${score.sin}</b>
        <span class="pach-team">${dot('sin')}<span>${esc(t('web_pach_list_sin'))}</span></span></div>
      <p class="label">${esc(t('web_pach_goals'))}</p><ul class="pach-list">${goals.map(line).join('')}</ul>` : ''}
  </section>`;
}

/** The lists the server sent (only to the organizer and to whoever is in or a reserve). */
function lists(players) {
  if (!players?.length) return '';
  const s = P.sides(players);
  const who = (p) => `<span>${esc(p.name)}${p.me ? ` <b class="tag small">${esc(t('web_pach_you'))}</b>` : ''}${p.guest ? ` <small>${esc(t('web_pach_guest'))}</small>` : ''}</span>`;
  const block = (key, rows, side, numbered = false) => (rows.length ? `<section class="card">
      <h3 class="label">${side ? dot(side) : ''}<span>${esc(t(key))} · ${rows.length}</span></h3>
      <${numbered ? 'ol' : 'ul'} class="pach-list${numbered ? ' numbered' : ''}">${rows.map((p) => `<li class="${p.me ? 'me' : ''}">${who(p)}</li>`).join('')}</${numbered ? 'ol' : 'ul'}></section>` : '');
  return block('web_pach_list_peto', s.peto, 'peto') + block('web_pach_list_sin', s.sin, 'sin') + block('web_pach_list_none', s.none) + block('web_pach_list_reserves', s.reserves, null, true);
}

/** The whole page; [m] null = not found or cancelled. */
export function pachangaPage({ code, match: m, busy = false, ua = '' }) {
  const top = topBar({ title: t('web_pach_default_title'), back: '#/' });
  if (!m || P.pachangaState(m) === 'gone') {
    return `${top}<main class="page pach"><section class="card"><p class="pach-say">${esc(t('web_pach_gone'))}</p>
      <a class="btn block" href="#/">${esc(t('lobby_title'))}</a></section></main>`;
  }
  return `${top}<main class="page pach">${head(m)}<div id="pach-action" aria-live="polite">${action(m, busy)}</div>${lists(m.players)}${openInApp(code, ua)}</main>`;
}
