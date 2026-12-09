// «Tengo un código» on the web for every kind of code (join links): what was found and its one button, or the
// league team claim form. The team code keeps its own form in app.js. Rules in logic/join.js.
import { t } from './i18n.js';
import { esc, attr, shield, requiredLabel, requiredNote } from './ui.js';
import { handoverRefusal, appLink, isAndroidAgent, claimAsk } from './logic/join.js';

const head = (label, title, sub, colour) => `<p class="label">${esc(label)}</p><div class="found">${shield({ name: title, colour: /^#[0-9a-fA-F]{6}$/.test(colour ?? '') ? colour : '#C62828' }, 44)}<div>
  <b class="h mid">${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>`;

const button = (key, busy) => `<button type="button" class="btn primary block" data-act="redeem" ${busy ? 'disabled' : ''}>${esc(busy ? t('web_join_busy') : t(key))}</button>`;
const note = (key) => `<p class="note">${esc(t(key))}</p>`;
const error = (text) => (text ? `<p class="error" role="alert">${esc(text)}</p>` : '');

/** The card for a found code that is not a team's; [c] is S.code (busy, error, league form). */
export function foundCard(r, c) {
  const busy = c.joining;
  switch (r.kind) {
    case 'helper':
      return `<section class="card">${head(t('web_found_helper'), r.leagueName, r.season)}${note('web_note_helper')}${error(c.error)}${button('web_join_helper', busy)}</section>`;
    case 'referee':
      return `<section class="card">${head(t('web_found_referee'), r.leagueName, r.season)}${note('web_note_referee')}${error(c.error)}${button('web_join_referee', busy)}</section>`;
    case 'coach':
      return `<section class="card">${head(t('web_found_coach'), r.category, r.clubName, r.colour)}${note('web_note_coach')}${error(c.error)}${button('web_join_coach', busy)}</section>`;
    case 'club':
      return `<section class="card">${head(t('web_found_club'), r.name, '', r.colour)}${note('web_note_club')}${error(c.error)}${button('web_join_club', busy)}</section>`;
    case 'handover': {
      const president = r.role === 'club_president';
      const refusal = handoverRefusal(r.status);
      const top = head(t(president ? 'web_found_president' : 'web_found_organiser'), r.name, r.season, r.colour);
      if (refusal) return `<section class="card">${top}<p class="error" role="alert">${esc(t(`web_${refusal}`))}</p></section>`;
      return `<section class="card">${top}${note('web_note_handover')}${error(c.error)}${button(president ? 'web_join_president' : 'web_join_organiser', busy)}</section>`;
    }
    case 'league_team':
      return leagueCard(r, c);
    default:
      return '';
  }
}

/** Up to this many letters the league team's name goes in the button («Unirme a la liga como Atlético Sur»). */
export const BUTTON_NAME_MAX = 22;

/**
 * claim_league_team (Android's LeagueClaimSection): the code already names the team (the league's name, not
 * editable), so only the contact and, when I run teams, whether one of them is it (claimAsk) are asked.
 */
function leagueCard(r, c) {
  const top = head(t('web_found_league_team'), r.name, [r.leagueName, r.season].filter(Boolean).join(' · '), r.colour);
  if (r.linked) return `<section class="card">${top}<p class="neutral">${esc(t('web_league_linked'))}</p></section>`;
  const f = c.league ?? {};
  const teams = f.adminTeams ?? [];
  const ask = claimAsk(teams.length);
  const radio = (value, title, hint, teamColour) => `<label class="check claim-choice"><input type="radio" name="choice" value="${attr(value)}" ${f.choice === value ? 'checked' : ''}>
    ${teamColour ? shield({ name: title, colour: teamColour }, 28) : ''}<span>${esc(title)}${hint ? `<small>${esc(hint)}</small>` : ''}</span></label>`;
  const unanswered = f.tried && !f.choice ? `<p class="error" role="alert">${esc(t('web_league_answer'))}</p>` : '';
  let question = '';
  if (ask === 'none') {
    question = `<p class="note">${esc(t('web_league_new_only', r.name))}</p>`;
  } else if (ask === 'one') {
    const mine = teams[0];
    question = `<fieldset class="claim-team"><legend>${requiredLabel(t('web_league_is_it', mine.name))}</legend>
      ${radio(`link:${mine.id}`, t('web_league_yes'), t('web_league_yes_hint'))}
      ${radio('new', t('web_league_no'), t('web_league_creates', r.name))}${unanswered}</fieldset>`;
  } else {
    question = `<fieldset class="claim-team"><legend>${requiredLabel(t('web_league_which'))}</legend>
      ${teams.map((x) => radio(`link:${x.id}`, x.name, '', /^#[0-9a-fA-F]{6}$/.test(x.colour ?? '') ? x.colour : '#C62828')).join('')}
      ${radio('new', t('web_league_none'), t('web_league_creates', r.name))}${unanswered}</fieldset>`;
  }
  const label = c.joining ? t('web_join_busy') : r.name.length <= BUTTON_NAME_MAX ? t('web_join_league_as', r.name) : t('web_join_league');
  return `<section class="card"><form id="league-form" novalidate>${top}
    <label class="field"><span>${requiredLabel(t('web_league_contact'))}</span><input name="contact" maxlength="60" autocomplete="name" aria-required="true" value="${attr(f.contactName ?? '')}"></label>
    <label class="field"><span>${requiredLabel(t('web_league_phone'))}</span><input name="phone" type="tel" maxlength="20" autocomplete="tel" aria-required="true" value="${attr(f.phone ?? '')}">
      <small>${esc(t('web_league_phone_hint'))}</small></label>
    ${question}
    ${error(c.error)}
    ${requiredNote()}
    <button class="btn primary block" ${c.joining ? 'disabled' : ''}>${esc(label)}</button></form></section>`;
}

/** Signed out with a join link waiting: the code, and on Android phones «Abrir en la app» / «Descargar la app». */
export function waitingCard(code, { ua, apkUrl }) {
  const android = isAndroidAgent(ua);
  return `<div class="join-waiting" role="note"><p>${esc(t('web_link_waiting', code))}</p>
    ${android ? `<p class="small">${esc(t('web_link_android_note'))}</p><div class="row">
      <a class="btn small" href="${attr(appLink(code))}">${esc(t('web_link_open_app'))}</a>
      ${apkUrl ? `<a class="btn small" href="${attr(apkUrl)}" download>${esc(t('web_link_get_app'))}</a>` : ''}</div>` : ''}</div>`;
}
