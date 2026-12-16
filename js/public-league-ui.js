// The public league / tournament page (`?liga=<CODE>`): read only, no account, the same for everybody. Header with
// the league colour, tabs Partidos / Clasificación / Goleadores / Sancionados, a footer back to the app. Pure HTML
// builders (every server value through esc(); colours and links checked in logic/public-league.js) plus the small
// controller that loads, refreshes (30 s with a live match, else 5 min; paused while the page is hidden) and ticks
// the live clocks. It never reloads the page and keeps `?liga=` in the address (the link people share).
import { t, tp, lang, setLang } from './i18n.js';
import { esc, attr, ICON } from './ui.js';
import { REASON_KEYS } from './logic/cards.js';
import * as PL from './logic/public-league.js';

const ROOTS_RED = '#C62828';

// ---------- Pieces ----------

/** The team's colour badge (no crests on the public page: the bucket is private). */
export function teamDot(team) {
  const c1 = PL.safeColour(team?.colour, '#8A919C');
  const c2 = PL.safeColour(team?.colour2, c1);
  return `<span class="pl-dot" style="--c1:${c1};--c2:${c2}" aria-hidden="true"></span>`;
}

const teamName = (team) => (team?.id == null ? t('pl_tbd_team') : team.name || '—');

const ROUND_KEYS = { final: 'pl_round_final', third_place: 'pl_round_third_place', semifinal: 'pl_round_semifinal', quarterfinal: 'pl_round_quarterfinal',
  round_of_16: 'pl_round_round_of_16', round_of_32: 'pl_round_round_of_32', round_of_64: 'pl_round_round_of_64' };

/** «Fase de grupos · Jornada 3» / «Semifinales» / «Jornada 5». */
export function stageTitle(stage) {
  let name;
  if (stage.kind === 'knockout') name = stage.label ? t(ROUND_KEYS[stage.label]) : stage.round != null ? t('pl_round_n', stage.round) : t('pl_no_matchday');
  else name = stage.matchday != null ? t('pl_matchday', stage.matchday) : t('pl_no_matchday');
  return stage.phase ? `${stage.phase} · ${name}` : name;
}

function whenText(f, ctx) {
  const w = PL.whenOf(f, { lang: lang(), today: ctx.today, leagueZone: ctx.data.league.timezone, viewerZone: ctx.viewerZone });
  if (!w) return t('league_date_tbd');
  const day = w.rel ? t(w.rel === 'today' ? 'pl_today' : 'pl_tomorrow') : w.day;
  return w.time ? `${day} · ${w.time}` : day;
}

function groupName(f, data) {
  if (!f.groupId) return '';
  for (const p of data.phases) { const g = p.groups.find((x) => x.id === f.groupId); if (g) return g.name; }
  return '';
}

function sideRow(team, goals, win) {
  return `<div class="pl-side${win ? ' win' : ''}">${teamDot(team)}<span class="pl-name">${esc(teamName(team))}</span>${goals == null ? '' : `<b class="pl-goals">${goals}</b>`}</div>`;
}

/** One match in a list: when (+ group / leg), the two sides with goals, penalties, and the ground while to play. */
export function fixtureItem(f, ctx, { played = false } = {}) {
  const team = ctx.team;
  const win = ctx.knockout(f) ? PL.winnerSide(f) : null;
  const leg = PL.legOf(f, ctx.data.fixtures);
  const meta = [whenText(f, ctx), groupName(f, ctx.data), leg ? t(leg === 1 ? 'pl_leg_1' : 'pl_leg_2') : ''].filter(Boolean);
  const pens = PL.penalties(f);
  const place = !played && f.ground ? `<p class="pl-place">${ICON.pin}<span>${esc(f.ground)}${f.groundUrl
    ? ` · <a class="link inline" href="${attr(f.groundUrl)}" target="_blank" rel="noopener noreferrer">${esc(t('day_directions'))}</a>` : ''}</span></p>` : '';
  return `<li class="pl-fx">
    <p class="pl-when">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</p>
    ${sideRow(team(f.home), played ? f.homeGoals : null, win === 'home')}
    ${sideRow(team(f.away), played ? f.awayGoals : null, win === 'away')}
    ${played && pens ? `<p class="pl-pens">${esc(t('pl_pens', pens.home, pens.away))}</p>` : ''}
    ${place}
  </li>`;
}

/** The live line text: «2ª parte · 23′», «Descanso», «En juego». */
export function liveLine(f, now) {
  const c = PL.liveClock(f.live, now);
  if (!c || c.state === 'break') return t('pl_break');
  const p = PL.periodLabel(f.live);
  const min = PL.minuteText(c);
  if (!min) return p ? `${t('pl_playing')} · ${t(p.key, ...p.args)}` : t('pl_playing');
  return p ? `${t(p.key, ...p.args)} · ${min}` : min;
}

/** A live match: highlighted, the score big, the clock computed here (ticks without a reload). */
export function liveCard(f, ctx) {
  const team = ctx.team;
  const stage = stageTitle(PL.stageOf(f, ctx.data));
  const g = groupName(f, ctx.data);
  return `<section class="pl-live" aria-label="${attr(t('pl_live'))}">
    <p class="pl-live-head"><span class="pl-live-tag"><span class="pl-pulse" aria-hidden="true"></span>${esc(t('pl_live'))}</span>
      <span class="pl-clock" data-pl-live="${attr(f.id)}">${esc(liveLine(f, ctx.now))}</span></p>
    <div class="pl-live-score">
      <div class="pl-live-team">${teamDot(team(f.home))}<span>${esc(teamName(team(f.home)))}</span></div>
      <b class="pl-live-goals">${f.live.home}<span aria-hidden="true">–</span>${f.live.away}</b>
      <div class="pl-live-team">${teamDot(team(f.away))}<span>${esc(teamName(team(f.away)))}</span></div>
    </div>
    <p class="pl-live-meta">${esc([stage, g].filter(Boolean).join(' · '))}${f.ground ? ` · ${esc(f.ground)}` : ''}</p>
  </section>`;
}

function stageCards(fixtures, ctx, opts) {
  return PL.groupByStage(fixtures, ctx.data).map((g) => `<section class="card pl-stage">
      <h3 class="label">${esc(stageTitle(g.stage))}</h3>
      <ul class="pl-fxs">${g.fixtures.map((f) => fixtureItem(f, ctx, opts)).join('')}</ul></section>`).join('');
}

export function matchesTab(ctx) {
  const parts = PL.partition(ctx.data.fixtures);
  if (!parts.live.length && !parts.upcoming.length && !parts.played.length) return `<p class="empty">${esc(t('pl_no_matches'))}</p>`;
  return `${parts.live.map((f) => liveCard(f, ctx)).join('')}
    ${parts.upcoming.length ? `<h2 class="label pl-section">${esc(t('pl_upcoming'))}</h2>${stageCards(parts.upcoming, ctx, { played: false })}` : ''}
    ${parts.played.length ? `<h2 class="label pl-section">${esc(t('pl_results'))}</h2>${stageCards(parts.played, ctx, { played: true })}` : ''}`;
}

const COL_KEYS = { played: 'table_played', won: 'table_won', drawn: 'table_drawn', lost: 'table_lost', gf: 'pl_col_gf', ga: 'pl_col_ga', gd: 'table_goal_diff', pts: 'table_points' };

export function tableTab(ctx) {
  const tables = PL.tables(ctx.data);
  if (!tables.length) return `<p class="empty">${esc(t('pl_table_empty'))}</p>`;
  const cols = PL.tableColumns(ctx.width);
  const cell = (r, c) => (c === 'pts' ? `<td><b>${r.pts}</b></td>` : c === 'gd' ? `<td>${r.gd > 0 ? '+' : ''}${r.gd}</td>` : `<td>${r[c]}</td>`);
  return tables.map((tb) => {
    const title = [tb.title.phase, tb.title.group].filter(Boolean).join(' · ');
    return `<section class="pl-table">
      ${title ? `<h3 class="label">${esc(title)}</h3>` : ''}
      <div class="table-wrap"><table class="table">
        <thead><tr><th scope="col">${esc(t('pl_col_pos'))}</th><th scope="col" class="team-col">${esc(t('pl_col_team'))}</th>
          ${cols.map((c) => `<th scope="col">${esc(t(COL_KEYS[c]))}</th>`).join('')}</tr></thead>
        <tbody>${tb.rows.map((r) => `<tr><td>${r.place ?? ''}</td>
          <th scope="row" class="team-col"><span class="team-cell">${teamDot(ctx.team(r.team))}<span>${esc(teamName(ctx.team(r.team)))}</span></span></th>
          ${cols.map((c) => cell(r, c)).join('')}</tr>`).join('')}</tbody>
      </table></div></section>`;
  }).join('');
}

export function scorersTab(ctx) {
  const rows = PL.rankScorers(ctx.data.scorers);
  if (!rows.length) return `<p class="empty">${esc(t('pl_scorers_empty'))}</p>`;
  return `<section class="card pl-scorers"><ol class="pl-rank">${rows.map((s) => {
    const tm = ctx.team(s.team);
    return `<li><span class="pl-pos">${s.rank}</span>
      <span class="pl-who"><b>${esc(PL.personLabel(s) ?? '—')}</b><small>${teamDot(tm)}<span>${esc(teamName(tm))}</span></small></span>
      <span class="pl-num"><b>${s.goals}</b><small>${esc(tp('pl_goals', s.goals))}</small>${s.assists ? `<small>${esc(tp('pl_assists', s.assists))}</small>` : ''}</span></li>`;
  }).join('')}</ol></section>`;
}

/** «Roja» / «Doble amarilla» / «Acumulación de amarillas» / «Sanción de la directiva»; an unknown reason as sent. */
export function reasonText(reason) {
  if (reason === 'yellows') return t('pl_reason_yellows');
  if (REASON_KEYS[reason]) return t(REASON_KEYS[reason]);
  return reason && reason.length <= 60 ? reason : '';
}

export function sanctionsTab(ctx) {
  const rows = PL.pendingSanctions(ctx.data.sanctions);
  if (!rows.length) return `<p class="empty">${esc(t('cards_sanctioned_empty'))}</p>`;
  return `<section class="card pl-sanctions"><ul class="pl-rank">${rows.map((s) => {
    const tm = ctx.team(s.team);
    const why = reasonText(s.reason);
    return `<li><span class="pl-who"><b>${esc(PL.personLabel(s) ?? '—')}</b><small>${teamDot(tm)}<span>${esc(teamName(tm))}</span></small>
        ${why ? `<small class="pl-why">${esc(why)}</small>` : ''}</span>
      ${s.remaining != null ? `<span class="tag no">${esc(tp('cards_left_n', s.remaining))}</span>` : ''}</li>`;
  }).join('')}</ul></section>`;
}

const TAB_KEYS = { matches: 'pl_tab_matches', table: 'pl_tab_table', scorers: 'pl_tab_scorers', sanctions: 'pl_tab_sanctions' };
const FORMAT_KEYS = { 11: 'pl_format_11', 7: 'pl_format_7', 5: 'pl_format_5' };

function footer(appHref) {
  const langs = ['es', 'en'].map((l) => `<button type="button" class="seg ${lang() === l ? 'on' : ''}" data-pl-lang="${l}" aria-pressed="${lang() === l}">${esc(t(`web_lang_${l}`))}</button>`).join('');
  return `<footer class="pl-foot">
    <p class="pl-made">${esc(t('pl_made_with'))}</p>
    <a class="link" href="${attr(appHref)}">${esc(t('pl_join'))}</a>
    <div class="segs pl-langs">${langs}</div>
  </footer>`;
}

/**
 * The whole page. [state]: { data (mapped) | null (link off) | undefined (loading), error, stale, tab, updatedAt }.
 * [env]: { now, today, viewerZone, width, appHref, demo }.
 */
export function publicPage(state, env) {
  const banner = env.demo ? `<div class="demo-banner" role="note">${esc(t('web_demo'))}</div>` : '';
  if (state.data === null) return banner + unavailable(env.appHref);
  if (state.data === undefined) {
    if (state.error) {
      return `${banner}<main class="page center pl-gone"><h1 class="h big">${esc(t('pl_default_title'))}</h1>
        <p class="error" role="alert">${esc(t('pl_error_load'))}</p>
        <button type="button" class="btn primary" data-pl-act="refresh">${esc(t('pl_retry'))}</button></main>`;
    }
    return `${banner}<div class="loading" role="status"><span class="spinner" aria-hidden="true"></span>${esc(t('web_loading'))}</div>`;
  }
  const data = state.data;
  const ctx = {
    data, now: env.now, today: env.today, viewerZone: env.viewerZone, width: env.width, team: PL.teamIndex(data.teams),
    knockout: (f) => data.phases.find((p) => p.id === f.phaseId)?.kind === 'knockout',
  };
  const tabs = PL.tabsFor(data);
  const tab = tabs.includes(state.tab) ? state.tab : 'matches';
  const sub = [data.league.season, data.league.gameFormat && FORMAT_KEYS[data.league.gameFormat] ? t(FORMAT_KEYS[data.league.gameFormat]) : ''].filter(Boolean).join(' · ');
  const body = { matches: matchesTab, table: tableTab, scorers: scorersTab, sanctions: sanctionsTab }[tab](ctx);
  const updated = state.updatedAt ? t('pl_updated', state.updatedAt) : '';
  return `${banner}<header class="hero pl-hero">
      <div class="club"><h1 class="h">${esc(data.league.name || t('pl_default_title'))}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>
      <button type="button" class="icon-btn on-club" data-pl-act="refresh" aria-label="${attr(t('web_refresh'))}">${ICON.refresh}</button>
    </header>
    <nav class="pl-tabs" data-n="${tabs.length}" role="tablist" aria-label="${attr(data.league.name)}">
      ${tabs.map((k) => `<button type="button" role="tab" class="seg ${k === tab ? 'on' : ''}" aria-selected="${k === tab}" data-pl-tab="${k}">${esc(t(TAB_KEYS[k]))}</button>`).join('')}
    </nav>
    <main class="page pl-page" role="tabpanel">
      ${state.stale ? `<p class="banner soft" role="status">${esc(t('pl_stale'))}</p>` : ''}
      ${body}
      ${updated ? `<p class="note pl-updated">${esc(updated)}</p>` : ''}
      ${footer(env.appHref)}
    </main>`;
}

/** «Este enlace no está disponible» (unknown code, or the organiser turned the link off). */
export function unavailable(appHref) {
  return `<main class="page center pl-gone">
    <img class="pl-logo" src="icons/pwa-192.png" width="72" height="72" alt="">
    <h1 class="h big">${esc(t('pl_unavailable_title'))}</h1>
    <p>${esc(t('pl_unavailable_body'))}</p>
    ${footer(appHref)}
  </main>`;
}

// ---------- Controller ----------

const viewerZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } };

/**
 * Runs the page in [root]: [code] null = a bad link (the «not available» screen without asking the server);
 * [source] = backend.createPublicSource(); [appHref] = where «Entra» goes (the app's start).
 */
export function startPublicLeague({ root, code, source, appHref }) {
  const S = { data: undefined, error: false, stale: false, tab: 'matches', updatedAt: null, timer: null, tick: null, busy: false, cols: null };
  const doc = root.ownerDocument;
  const win = doc.defaultView;

  const env = () => {
    const now = Date.now();
    const zone = viewerZone();
    return { now, today: PL.dateIn(new Date(now), zone), viewerZone: zone, width: win.innerWidth, appHref, demo: !!source?.demo };
  };

  function paint() {
    const colour = S.data?.league?.colour ?? ROOTS_RED;
    doc.documentElement.style.setProperty('--club', colour);
    doc.documentElement.style.setProperty('--on-club', PL.onColour(colour));
    if (S.data) doc.title = `${S.data.league.name || t('pl_default_title')} · Roots Club`;
    S.cols = PL.tableColumns(win.innerWidth).length;
    root.innerHTML = publicPage(S, env());
  }

  /** Only the live clocks' text, every few seconds (no re-render, no reload). */
  function tickClocks() {
    const now = Date.now();
    root.querySelectorAll('[data-pl-live]').forEach((el) => {
      const f = S.data?.fixtures.find((x) => x.id === el.dataset.plLive);
      if (f?.live) el.textContent = liveLine(f, now);
    });
  }

  function schedule() {
    clearTimeout(S.timer);
    clearInterval(S.tick);
    if (doc.visibilityState === 'hidden' || S.data === null || code == null) return;
    S.timer = setTimeout(refresh, S.data ? PL.refreshDelay(S.data) : PL.LIVE_REFRESH_MS);
    if (S.data?.fixtures.some((f) => f.live)) S.tick = setInterval(tickClocks, 10_000);
  }

  async function refresh() {
    if (code == null) { S.data = null; paint(); return; }
    if (S.busy) return;
    S.busy = true;
    clearTimeout(S.timer);
    try {
      const raw = await source.publicLeague(code);
      S.data = PL.publicLeague(raw);
      S.error = false; S.stale = false;
      const d = new Date();
      S.updatedAt = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch (e) {
      console.warn(e);
      if (S.data) S.stale = true; else S.error = true;
    }
    S.busy = false;
    paint();
    schedule();
  }

  root.addEventListener('click', async (e) => {
    const tab = e.target.closest('[data-pl-tab]');
    if (tab) { S.tab = tab.dataset.plTab; paint(); win.scrollTo(0, 0); return; }
    const l = e.target.closest('[data-pl-lang]');
    if (l) { await setLang(l.dataset.plLang); paint(); return; }
    if (e.target.closest('[data-pl-act="refresh"]')) {
      if (S.data === undefined) { S.error = false; paint(); }
      refresh();
    }
  });
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'hidden') { clearTimeout(S.timer); clearInterval(S.tick); return; }
    refresh();
  });
  let resizeTimer = null;
  win.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (S.data && PL.tableColumns(win.innerWidth).length !== S.cols) paint(); }, 150);
  });

  paint();
  if (source == null) { S.error = true; paint(); return; }
  refresh();
}
