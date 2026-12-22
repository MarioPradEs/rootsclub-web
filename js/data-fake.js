// Demo backend: the same methods as data-supabase.js, over in-memory rows shaped like the Supabase tables and
// mapped with the same functions. Only loaded with ?demo=1 on a local host (or a config built with --allow-demo);
// nothing is sent anywhere and nothing is saved.
import * as map from './logic/mapping.js';
import { myAccount } from './logic/money.js';
import { normaliseCode } from './logic/code.js';
import { addDays, zoned } from './logic/time.js';
import * as ref from './logic/referee.js';
import * as votesLogic from './logic/votes.js';
import * as cards from './logic/cards.js';
import { openMatch, normalisePachanga } from './logic/pachanga.js';
import { demoManage } from './data-fake-manage.js';

const ZONE = 'Europe/Madrid';

/**
 * Builds the demo world around [now]; options: signedOut, ageCheck, empty, admins, offline (every write fails as with no
 * connection) and clock (what «now» is for the report's writes; the device's by default).
 */
export function createFakeAdapter({ now = new Date(), signedOut = false, ageCheck = false, empty = false, offline = false, admins = null, clock = () => Date.now(), role = null } = {}) {
  const today = zoned(now, ZONE).date;
  const d = (n) => addDays(today, n);
  const ME = { id: 'u-me', name: 'Sam Carter', email: 'demo@example.com' };
  let user = signedOut ? null : ME;
  let ageOk = !ageCheck;
  const listeners = [];
  const referee = demoReferee({ now, zone: ZONE, clock, offline });

  const teams = [
    { id: 't1', name: 'CD Roots', club_colour: '#C62828', league: 'Liga Local', timezone: ZONE, currency: 'EUR', reminder_weekday: 1, ground: 'Campo Municipal Roots', ground_address: 'Calle del Deporte 12, Madrid', ground_url: null },
    { id: 't2', name: 'Veteranos Roots', club_colour: '#1565C0', league: 'Fútbol 7 Veteranos', timezone: ZONE, currency: 'EUR', reminder_weekday: 1, ground: 'Polideportivo Sur', ground_address: '', ground_url: null },
  ];
  const seasons = [{ id: 's1', team_id: 't1', name: '2026-27', is_active: true }, { id: 's2', team_id: 't2', name: '2026-27', is_active: true }];
  let members = empty ? [] : [
    { team_id: 't1', user_id: 'u-me', player_id: 'p1', status: 'active' },
    { team_id: 't2', user_id: 'u-me', player_id: 'q1', status: 'active' },
    { team_id: 't9', user_id: 'u-me', player_id: null, status: 'pending' },
  ];
  const pendingNames = { t9: { name: 'Atlético Valle', colour: '#2E7D32' } };
  const rivals = [
    { id: 'r1', team_id: 't1', name: 'UD Norte', ground: 'Campo Norte', ground_address: 'Av. del Norte 3, Madrid', ground_url: null },
    { id: 'r2', team_id: 't1', name: 'Atlético Valle', ground: 'Ciudad Deportiva Valle', ground_address: 'Valle 1', ground_url: null },
    { id: 'r3', team_id: 't2', name: 'Peña Sur', ground: '', ground_address: '', ground_url: null },
  ];
  const kits = [{ id: 'k1', team_id: 't1', name: 'Roja' }, { id: 'k2', team_id: 't1', name: 'Blanca' }];
  const day = (o) => ({ season_id: o.team_id === 't1' ? 's1' : 's2', starts_at: null, meet_at: null, place: '', place_address: '', place_url: null, kit_id: null, status: 'scheduled', status_reason: '', notes: '', reply_by: null, home_away: null, rival_id: null, rival_name: null, matchday: null, goals_for: null, goals_against: null, callup_confirmed: false, ...o });
  const days = [
    day({ id: 'd0', team_id: 't1', kind: 'league_match', date: d(-6), starts_at: '11:00:00', home_away: 'home', rival_id: 'r2', matchday: 9, goals_for: 2, goals_against: 1, status: 'played', callup_confirmed: true }),
    day({ id: 'd1', team_id: 't1', kind: 'training', date: d(1), starts_at: '20:30:00' }),
    day({ id: 'd2', team_id: 't1', kind: 'league_match', date: d(3), starts_at: '11:00:00', meet_at: '10:15:00', home_away: 'home', rival_id: 'r1', matchday: 10, kit_id: 'k1', callup_confirmed: true, reply_by: `${d(2)}T20:00:00+01:00`, notes: 'Traed las espinilleras.' }),
    day({ id: 'd3', team_id: 't1', kind: 'training', date: d(5), starts_at: '20:30:00' }),
    day({ id: 'd4', team_id: 't1', kind: 'friendly', date: d(8), starts_at: '18:00:00', home_away: 'away', rival_id: 'r2' }),
    day({ id: 'd5', team_id: 't1', kind: 'league_match', date: d(12), starts_at: '12:00:00', home_away: 'away', rival_id: 'r1', status: 'postponed', status_reason: 'Campo cerrado' }),
    day({ id: 'e1', team_id: 't2', kind: 'league_match', date: d(2), starts_at: '19:00:00', meet_at: '18:30:00', home_away: 'neutral', rival_id: 'r3', place: 'Polideportivo Sur', place_address: 'Calle Sur 4', place_url: 'https://maps.app.goo.gl/demo' }),
  ];
  const names = ['Sam Carter', 'Álex Ruiz', 'Dani Gómez', 'Hugo Martín', 'Iván Sanz', 'Jorge León', 'Luis Mora', 'Pablo Gil', 'Raúl Vega', 'Sergio Cano', 'Toni Ríos', 'Víctor Paz', 'Adrián Sol', 'Nico Prieto'];
  const lines = ['midfielder', 'goalkeeper', 'defender', 'defender', 'defender', 'defender', 'midfielder', 'midfielder', 'midfielder', 'forward', 'forward', 'forward', 'goalkeeper', 'defender'];
  const players = names.map((n, i) => ({ id: `p${i + 1}`, team_id: 't1', name: n, nickname: i === 0 ? 'Mario' : '', shirt_number: [8, 1, 2, 3, 4, 5, 6, 10, 14, 9, 11, 7, 13, 15][i], line: lines[i], injured: i === 13, is_active: true, is_captain: i === 7, is_staff: false }));
  players.push({ id: 'p99', team_id: 't1', name: 'Míster Roots', nickname: '', shirt_number: null, line: null, injured: false, is_active: true, is_captain: false, is_staff: true });
  players.push({ id: 'q1', team_id: 't2', name: 'Sam Carter', nickname: '', shirt_number: 8, line: 'midfielder', injured: false, is_active: true, is_captain: false, is_staff: false });
  const polls = demoVotes({ now, zone: ZONE, clock, offline, players });
  const cardRows = demoCards({ today, days });
  const callups = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11', 'p12'].map((p) => ({ team_id: 't1', day_id: 'd2', player_id: p }));
  let replies = [
    { team_id: 't1', day_id: 'd1', player_id: 'p1', reply: 'going', arrival_time: null, reason: '' },
    ...['p2', 'p3', 'p4', 'p7', 'p8', 'p10'].map((p) => ({ team_id: 't1', day_id: 'd2', player_id: p, reply: 'going', arrival_time: null, reason: '' })),
    { team_id: 't1', day_id: 'd2', player_id: 'p9', reply: 'late', arrival_time: '10:40:00', reason: '' },
    { team_id: 't1', day_id: 'd2', player_id: 'p11', reply: 'cant_go', arrival_time: null, reason: 'Trabajo' },
    { team_id: 't2', day_id: 'e1', player_id: 'q1', reply: 'late', arrival_time: '18:50:00', reason: '' },
  ];
  const standings = [
    ['UD Norte', 'r1', 9, 6, 2, 1, 18, 8], [null, null, 9, 6, 1, 2, 20, 10], ['Atlético Valle', 'r2', 9, 4, 3, 2, 14, 11],
    ['Peña Oeste', 'r4', 9, 3, 2, 4, 10, 13], ['CD Ribera', 'r5', 9, 2, 2, 5, 9, 16], ['Real Sierra', 'r6', 9, 1, 2, 6, 6, 19],
  ].map(([name, rival, played, won, drawn, lost, gf, ga]) => ({ team_id: 't1', season_id: 's1', rival_id: rival, name: name ?? 'CD Roots', played, won, drawn, lost, goals_for: gf, goals_against: ga }));
  const stats = [
    { team_id: 't1', season_id: 's1', scope: 'league', player_id: 'p1', called_up: 8, goals: 3, assists: 5 },
    { team_id: 't1', season_id: 's1', scope: 'other', player_id: 'p1', called_up: 2, goals: 1, assists: 0 },
    { team_id: 't2', season_id: 's2', scope: 'league', player_id: 'q1', called_up: 5, goals: 2, assists: 1 },
  ];

  // «Tengo un código» on the web (join links): one demo code per kind besides the team codes.
  const codes = {
    'LIG-1111': { kind: 'league_team', name: 'Atlético Sur', leagueName: 'Liga Local', season: '2026-27', linked: false, colour: '#2E7D32' },
    'CLB-2222': { kind: 'club', name: 'CD Riverside', colour: '#00695C' },
    'COA-3333': { kind: 'coach', teamId: 't2', clubName: 'CD Riverside', category: 'Veteranos', colour: '#1565C0' },
    'HEL-4444': { kind: 'helper', leagueName: 'Liga Local', season: '2026-27' },
    'ARB-5555': { kind: 'referee', leagueName: 'Liga Local', season: '2026-27' },
    'PRE-6666': { kind: 'handover', role: 'club_president', name: 'CD Riverside', season: '', status: 'pending' },
    'ORG-7777': { kind: 'handover', role: 'league_organiser', name: 'Liga Norte', season: '2026-27', status: 'expired' },
  };
  const redeemed = [];
  const later = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 60));
  const kitsOf = (teamId) => new Map(kits.filter((k) => k.team_id === teamId).map((k) => [k.id, k.name]));
  const teamOf = (id) => { const r = teams.find((x) => x.id === id); return r ? map.team(r, seasons.find((s) => s.team_id === id && s.is_active)?.name ?? '') : null; };
  const emit = () => listeners.forEach((cb) => cb(user));
  // «Gestión» (members, roster, invite, days, call-ups, attendance): data-fake-manage.js; ?role=… tries another role in CD Roots.
  const manage = demoManage({ teams, me: ME.id, role, days, callups, players, rivals, kits, offline, d, later, dayRow: day, getReplies: () => replies, setReplies: (v) => { replies = v; }, playerLeft: (id) => polls.dropBallots(id), clock });

  return {
    demo: true,
    async user() { return user; },
    onAuth(cb) { listeners.push(cb); },
    async signIn() { user = ME; emit(); },
    async signOut() { user = null; emit(); },
    async ageConfirmed() { return ageOk; },
    async confirmAge() { ageOk = true; },

    async spaces(userId) {
      const mine = members.filter((m) => m.user_id === userId);
      return later({
        teams: mine.map((m) => (m.status === 'active'
          ? { team: teamOf(m.team_id), status: 'active', playerId: m.player_id, frozen: null }
          : { team: map.team({ id: m.team_id, name: pendingNames[m.team_id]?.name ?? '', club_colour: pendingNames[m.team_id]?.colour }), status: 'pending', playerId: null, frozen: null })),
        otherSpaces: !empty,
        refereeLeagues: empty ? [] : referee.leagues(),
      });
    },

    async lookupCode(raw) {
      const code = normaliseCode(raw);
      if (!code) return { kind: 'bad_format' };
      if (code === 'ROO-1234') return later({ kind: 'team', code, team: teamOf('t1') });
      if (code === 'NOR-4821') return later({ kind: 'team', code, team: { ...map.team({ id: 't8', name: 'UD Norte', club_colour: '#6A1B9A', league: 'Liga Local' }), seasonName: '2026-27' } });
      const other = codes[code];
      if (other && !other.spent) return later({ ...other, code });
      return later({ kind: 'none', code });
    },
    /** Same refusals and results as the RPCs (join_club_coach, join_club, join_league_helper / _referee, claim_handover, claim_league_team). */
    async redeem(found, extra = {}) {
      if (offline) throw refuse('TypeError: Failed to fetch', 'network');
      const c = codes[found.code];
      if (!c || c.spent) throw refuse('invalid code', 'unknown_code');
      if (c.kind === 'handover' && c.status !== 'pending') throw refuse(`handover_${c.status}`, `handover_${c.status}`);
      redeemed.push({ kind: c.kind, code: found.code, extra });
      if (c.kind === 'coach') {
        if (!members.some((m) => m.team_id === c.teamId && m.status === 'active')) members.push({ team_id: c.teamId, user_id: user.id, player_id: null, status: 'active' });
        return later({ teamId: c.teamId });
      }
      if (c.kind === 'helper' || c.kind === 'referee' || c.kind === 'handover') c.spent = true;
      if (c.kind === 'handover') c.status = 'used';
      if (c.kind === 'league_team') {
        c.linked = true;
        const teamId = extra.linkTeamId ?? 't-new';
        if (!extra.linkTeamId) {
          teams.push({ id: teamId, name: extra.newTeamName?.trim() || c.name, club_colour: '#2E7D32', league: c.leagueName, timezone: ZONE, currency: 'EUR', reminder_weekday: 1, ground: '', ground_address: '', ground_url: null });
          members.push({ team_id: teamId, user_id: user.id, player_id: null, status: 'active' });
        }
        return later({ teamId });
      }
      return later(c.kind === 'handover' ? { entityId: 'c-demo' } : {});
    },
    /** [admins]: 'none' / 'many' (demo ?admins=…) to see the claim form for 0 / several teams; default CD Roots only. */
    async myAdminTeams() {
      const roots = { id: 't1', name: 'CD Roots', colour: '#C62828', hasDays: true };
      if (empty || admins === 'none') return later([]);
      if (admins === 'many') return later([{ id: 't3', name: 'Atlético Sur', colour: '#2E7D32', hasDays: false }, roots, { id: 't2', name: 'CD Riverside', colour: '#1565C0', hasDays: true }]);
      return later([roots]);
    },
    /** What the demo redeemed (tests). */
    redeemed() { return structuredClone(redeemed); },
    async joinTeam(found) {
      if (!members.some((m) => m.team_id === found.team.id)) members.push({ team_id: found.team.id, user_id: user.id, player_id: null, status: 'pending' });
      pendingNames[found.team.id] = { name: found.team.name, colour: found.team.colour };
      return later(null);
    },
    async cancelRequest(userId, teamId) { members = members.filter((m) => !(m.team_id === teamId && m.status === 'pending')); return later(null); },

    async teamContext(userId, teamId) {
      const m = members.find((x) => x.team_id === teamId && x.user_id === userId && x.status === 'active');
      if (!m) return null;
      const onLeave = players.some((p) => p.id === m.player_id && p.is_active === false);
      return { team: teamOf(teamId), seasonId: seasons.find((s) => s.team_id === teamId && s.is_active)?.id ?? null, playerId: m.player_id, onLeave, frozen: null, kits: kitsOf(teamId) };
    },
    async days(ctx) {
      const list = map.days(days.filter((x) => x.team_id === ctx.team.id), rivals, ctx.seasonId, ctx.team.timezone);
      return { days: list, replies: map.playerReplies(replies, ctx.playerId), calledUp: new Set(callups.filter((c) => c.player_id === ctx.playerId).map((c) => c.day_id)) };
    },
    async dayDetail(ctx, dayId) {
      const row = days.find((x) => x.id === dayId);
      if (!row) return null;
      return later({
        day: map.day(row, new Map(rivals.map((r) => [r.id, r])), ctx.team.timezone),
        callupIds: callups.filter((c) => c.day_id === dayId).map((c) => c.player_id),
        replies: map.dayReplies(replies.filter((r) => r.day_id === dayId)),
        players: players.filter((p) => p.team_id === ctx.team.id).map(map.player),
      });
    },
    async reply(teamId, dayId, playerId, row) {
      replies = replies.filter((r) => !(r.day_id === dayId && r.player_id === playerId));
      replies.push({ team_id: teamId, day_id: dayId, player_id: playerId, ...row });
      return later(null);
    },
    async players(ctx) { return later(players.filter((p) => p.team_id === ctx.team.id).map(map.player)); },
    async standings(ctx) { return later(map.standings(standings.filter((s) => s.team_id === ctx.team.id), ctx.seasonId)); },
    // «Mis pagos» reads the same money rows the managers see in «Gestión» (data-fake-money.js).
    async myAccount(ctx) { return later(myAccount(manage.accountRows(ctx.team.id), ctx.playerId, ctx.seasonId, ctx.playerId ? manage.creditOf(ctx.playerId) : 0)); },

    async agenda(userId) {
      const mine = members.filter((m) => m.user_id === userId && m.status === 'active');
      return mine.map((m) => {
        const team = teamOf(m.team_id);
        // On leave (0070): nothing to answer in that team.
        const playerId = players.some((p) => p.id === m.player_id && p.is_active === false) ? null : m.player_id;
        return {
          team, playerId, frozen: null,
          days: map.days(days.filter((x) => x.team_id === m.team_id), rivals, null, ZONE).filter((x) => x.date >= today),
          calledUp: new Set(callups.filter((c) => c.player_id === m.player_id).map((c) => c.day_id)),
          replies: map.playerReplies(replies, m.player_id),
        };
      });
    },
    async myNumbers(userId) {
      const mine = members.filter((m) => m.user_id === userId && m.status === 'active' && m.player_id);
      return later(mine.map((m) => ({ team: teamOf(m.team_id), playerId: m.player_id, seasonId: seasons.find((s) => s.team_id === m.team_id)?.id ?? null, totals: map.myTeamNumbers(stats.filter((s) => s.team_id === m.team_id), [], m.player_id, seasons.find((s) => s.team_id === m.team_id)?.id) })));
    },
    async deleteAccount() { user = null; emit(); return later(null); },

    ...demoPachangas({ now, offline, me: ME }),

    // ---- Refereeing ----
    async refereeLeagues() { return later(empty ? [] : referee.leagues()); },
    async refereeFixtures() { return later(empty ? [] : referee.fixtures()); },
    async report(fixtureId) { return later(referee.report(fixtureId)); },
    async setReportPhase(fixtureId, step) { referee.write(); referee.setPhase(fixtureId, step); return later(null); },
    async addReportEvent(fixtureId, draft) { referee.write(); return later(referee.add(fixtureId, draft)); },
    async updateReportEvent(eventId, draft) { referee.write(); referee.update(eventId, draft); return later(null); },
    async deleteReportEvent(eventId) { referee.write(); referee.remove(eventId); return later(null); },
    async setReportMvp(fixtureId, person) { referee.write(); referee.setMvp(fixtureId, person); return later(null); },
    async addGuest(fixtureId, side, name, number) { referee.write(); return later(referee.addGuest(fixtureId, side, name, number)); },
    async deleteGuest(guestId) { referee.write(); referee.deleteGuest(guestId); return later(null); },

    // ---- Tarjetas y sanciones (0059) ----
    /** CD Roots plays «Liga Local» (league scope, as my_leagues says); Veteranos Roots its own league (nothing yet). */
    async cardBoard({ teamId, seasonId = null }) {
      const leagues = empty ? [] : [{ league_id: 'LL', name: 'Liga Local', season: '2026-27', manages: false, team_id: 't1', league_team_id: 'lt1' }];
      const scope = cards.cardScope(leagues, teamId, seasonId);
      if (scope.kind !== 'league') return later(cards.EMPTY_BOARD(scope));
      return later(cards.board(scope, cardRows.rules, cardRows.players, cardRows.sanctions));
    },
    async fixtureSanctioned(fixtureId) { return later(empty ? [] : cardRows.fixture(fixtureId).map(cards.fixtureSanction)); },

    // ----- Public league page (?liga=) -----
    async publicLeague(code) {
      if (offline) throw Object.assign(new Error('network'), { kind: 'network' });
      return later(demoPublicLeague(code, { now }));
    },

    // ---- Votaciones (0057) ----
    async votes(ctx) { return later(empty ? [] : polls.votesFor(ctx.team.id).map((r) => votesLogic.vote(r, ctx.team.timezone))); },
    async castVote(voteId, choice) { polls.write(); polls.cast(voteId, choice); return later(null); },
    async voteVoters(voteId) { return later(polls.voters(voteId)); },
    async leagueAsks(ctx) { return later(empty ? [] : polls.asks().filter((r) => r.team_id === ctx.team.id).map((r) => votesLogic.ask(r, ctx.team.timezone))); },
    async castLeagueVote(voteId, leagueTeamId, choice) { polls.write(); polls.castLeague(voteId, leagueTeamId, choice); return later(null); },
    async answerPoll(pollId, leagueTeamId, canPlay, note) { polls.write(); polls.answer(pollId, leagueTeamId, canPlay, note); return later(null); },

    ...manage,
  };
}

/**
 * The demo «Tarjetas» of «Liga Local» (rows as card_rules_for / card_players / card_sanctions return them), mirroring
 * Android's demo: Hugo Martín's red at J9 changed by the directiva to 2 matches («Comité: entrada peligrosa»), 1 served,
 * 1 left; Bruno León (UD Norte) with 3 yellows at J9, 1 left; Sam Carter (me) with 2 yellows (2 de 3); a Real Sierra
 * player hidden from me (#4) whose double yellow is already served. The referee's live F7 match (fx1) flags CD Ribera's #6.
 */
function demoCards({ today, days }) {
  const j9 = days.find((d) => d.id === 'd0');
  const base = { origin_date: j9?.date ?? today, origin_matchday: 9, note: '', manual: false, served: 0, served_ids: [], next_id: null, next_date: null, next_matchday: null, next_rival: null };
  const sanctions = [
    { ...base, sanction_key: 'red:d0:p4', reason: 'red', league_team_id: 'lt1', team_id: 't1', team_name: 'CD Roots', player_id: 'p4', league_player_id: null,
      player_name: 'Hugo Martín', shirt_number: 3, origin_id: 'd0', origin_rival: 'Atlético Valle', rule_matches: 1, matches: 2,
      note: 'Comité: entrada peligrosa', served: 1, served_ids: ['fxL8'] },
    { ...base, sanction_key: 'yellows:fxL9b:lpn7', reason: 'yellows', league_team_id: 'ltn', team_id: null, team_name: 'UD Norte', player_id: null,
      league_player_id: 'lpn7', player_name: 'Bruno León', shirt_number: 7, origin_id: 'fxL9b', origin_rival: 'Peña Oeste', rule_matches: 1, matches: 1 },
    { ...base, sanction_key: 'double_yellow:fxL8c:lps4', reason: 'double_yellow', league_team_id: 'lts', team_id: null, team_name: 'Real Sierra', player_id: null,
      league_player_id: 'lps4', player_name: null, shirt_number: 4, origin_id: 'fxL8c', origin_date: addDays(today, -13), origin_matchday: 8, origin_rival: 'CD Ribera',
      rule_matches: 1, matches: 1, served: 1, served_ids: ['fxL9c'] },
  ];
  const p = (o) => ({ league_team_id: null, team_id: null, team_name: '', player_id: null, league_player_id: null, player_name: null, shirt_number: null,
    yellows: 0, reds: 0, accumulated: 0, yellow_limit: 3, pending: 0, ...o });
  const players = [
    p({ league_team_id: 'ltn', team_name: 'UD Norte', league_player_id: 'lpn7', player_name: 'Bruno León', shirt_number: 7, yellows: 3, pending: 1 }),
    p({ league_team_id: 'ltv', team_name: 'Atlético Valle', league_player_id: 'lpv5', player_name: 'Iker Ríos', shirt_number: 5, yellows: 2, accumulated: 2 }),
    p({ league_team_id: 'lt1', team_id: 't1', team_name: 'CD Roots', player_id: 'p1', player_name: 'Sam Carter', shirt_number: 8, yellows: 2, accumulated: 2 }),
    p({ league_team_id: 'lt1', team_id: 't1', team_name: 'CD Roots', player_id: 'p4', player_name: 'Hugo Martín', shirt_number: 3, yellows: 1, reds: 1, accumulated: 1, pending: 1 }),
    p({ league_team_id: 'lts', team_name: 'Real Sierra', league_player_id: 'lps4', player_name: null, shirt_number: 4, yellows: 1, reds: 1 }),
    p({ league_team_id: 'lt1', team_id: 't1', team_name: 'CD Roots', player_id: 'p8', player_name: 'Pablo Gil', shirt_number: 10, yellows: 1, accumulated: 1 }),
  ];
  return {
    rules: [{ yellow_limit: 3, red_matches: 1, double_yellow_matches: 1 }],
    players, sanctions,
    fixture: (id) => (id === 'fx1' ? [{ player_id: null, league_player_id: 'h1-p5', league_team_id: 'h1', reason: 'red', matches_left: 1 }] : []),
  };
}

/** A refusal shaped like data-supabase's BackendError (the message the RPC would raise). */
const refuse = (detail, kind = 'unknown') => Object.assign(new Error(kind), { kind, detail });

/**
 * Demo pachangas (open friendlies, 0060), one per state of the web page: ?demo=1&pachanga=<code>.
 * 7ACFD59B to ask · PEND2026 pending · DENT2026 in (peto) · RESV2026 reserve n.º 2 · NOPE2026 declined ·
 * ORGA2026 mine · JUGA2026 played with goals · BORR2026 cancelled. Same visibility and refusals as open_match_json.
 */
function demoPachangas({ now, offline, me }) {
  const at = (days, hh, mm) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hh, mm, 0, 0); return d.toISOString(); };
  const names = ['Álex Ruiz', 'Dani Gómez', 'Hugo Martín', 'Iván Sanz', 'Jorge León', 'Luis Mora', 'Pablo Gil', 'Raúl Vega', 'Sergio Cano', 'Toni Ríos', 'Víctor Paz', 'Adrián Sol'];
  let seq = 0;
  const row = (name, status, side = null, o = {}) => ({ id: `op${++seq}`, name, status, side, guest: false, user: null, ...o });
  const full = (mine, extra = []) => [
    ...names.slice(0, 5).map((n) => row(n, 'in', 'peto')), ...names.slice(5, 10).map((n) => row(n, 'in', 'sin')),
    ...(mine ? [mine] : []), ...extra,
  ];
  const match = (code, o) => ({
    id: `om-${code}`, code, title: 'Pachanga de los jueves', starts_at: at(3, 20, 30), place: 'Polideportivo Sur, pista 2', spots: 14,
    price_note: '4 € por cabeza', notes: 'Traed camiseta clara y otra oscura.', status: 'open', organizer: 'u-org', organizer_name: 'Marta Ibáñez', rows: [], goals: [], ...o,
  });
  const mineRow = (status, side = null) => row(me.name, status, side, { user: me.id });
  const matches = [
    match('7ACFD59B', { title: '', rows: full(null, [row('Invitado de Toni', 'in', null, { guest: true })]) }),
    match('PEND2026', { rows: full(mineRow('pending')) }),
    match('DENT2026', { rows: full(mineRow('in', 'peto'), [row(names[10], 'in'), row(names[11], 'reserve'), row('Nico Prieto', 'reserve')]) }),
    match('RESV2026', { rows: full(null, [row(names[10], 'in', 'sin'), row(names[11], 'in', 'peto'), row('Nico Prieto', 'in', 'peto'), row('Carlos Díaz', 'in', 'sin'),
      row('Rubén Gil', 'reserve'), mineRow('reserve'), row('Óscar Mena', 'reserve')]) }),
    match('NOPE2026', { rows: full(mineRow('declined')) }),
    match('ORGA2026', { organizer: me.id, organizer_name: me.name, rows: full(null, [row('Nico Prieto', 'pending')]) }),
    match('JUGA2026', { starts_at: at(-2, 20, 30), status: 'played', rows: full(mineRow('in', 'sin')) }),
    match('BORR2026', { status: 'cancelled' }),
  ];
  const played = matches.find((m) => m.code === 'JUGA2026');
  const r = (i) => played.rows[i].id;
  played.goals = [[r(0), r(1)], [r(5), null], [r(10), r(6)], [r(2), null], [r(7), r(10)]].map(([scorer, assist], i) => ({ id: `og${i}`, scorer, assist }));

  const json = (m) => {
    const mine = m.rows.find((x) => x.user === me.id);
    const org = m.organizer === me.id;
    const sees = org || ['in', 'reserve'].includes(mine?.status);
    const order = { in: 0, reserve: 1, pending: 2 };
    return openMatch({
      id: m.id, code: m.code, title: m.title, starts_at: m.starts_at, place: m.place, spots: m.spots, price_note: m.price_note, notes: m.notes,
      status: m.status, organizer_name: m.organizer_name, is_organizer: org,
      taken: m.rows.filter((x) => x.status === 'in').length, reserves: m.rows.filter((x) => x.status === 'reserve').length,
      my_row: mine?.id ?? null, my_status: mine?.status ?? null, my_side: mine?.side ?? null,
      players: sees ? m.rows.filter((x) => org || ['in', 'reserve'].includes(x.status))
        .map((x, i) => ({ ...x, i })).sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3) || a.i - b.i)
        .map((x) => ({ id: x.id, name: x.name, status: x.status, side: x.side, guest: x.guest, me: x.user === me.id })) : [],
      goals: sees ? m.goals.map((g) => ({ ...g, side: m.rows.find((x) => x.id === g.scorer)?.side ?? null, at: m.starts_at })) : [],
    });
  };
  const find = (code) => matches.find((m) => m.code === normalisePachanga(code));
  const later = (v) => new Promise((ok) => setTimeout(() => ok(v), 60));
  return {
    async openMatchByCode(code) { const m = find(code); return later(m && m.status !== 'cancelled' ? json(m) : null); },
    async requestOpenMatch(code) {
      if (offline) throw refuse('TypeError: Failed to fetch', 'network');
      const m = find(code);
      if (!m || m.status === 'cancelled') throw refuse('open_match_not_found', 'open_match_not_found');
      if (m.status !== 'open') throw refuse('open_match_closed', 'open_match_closed');
      if (m.organizer === me.id) throw refuse('open_match_is_organizer', 'open_match_is_organizer');
      const mine = m.rows.find((x) => x.user === me.id);
      if (!mine) m.rows.push(mineRow('pending'));
      else if (mine.status === 'out') Object.assign(mine, { status: 'pending', side: null });
      return later(json(m));
    },
    async leaveOpenMatch(matchId) {
      if (offline) throw refuse('TypeError: Failed to fetch', 'network');
      const m = matches.find((x) => x.id === matchId);
      const mine = m?.rows.find((x) => x.user === me.id);
      if (!mine) throw refuse('not allowed', 'not_allowed');
      if (m.status !== 'open') throw refuse('open_match_closed', 'open_match_closed');
      const was = { ...mine };
      Object.assign(mine, { status: 'out', side: null });
      // An accepted player is replaced by the first reserve, on his side (open_match_promote).
      if (was.status === 'in') { const next = m.rows.find((x) => x.status === 'reserve'); if (next) Object.assign(next, { status: 'in', side: was.side }); }
      return later(json(m));
    },
  };
}

/**
 * The demo referee (the signed-in person): two leagues, a fútbol 7 one (2 × 25′) and a fútbol sala one (2 × 20′,
 * one timeout per half); a F7 match being played, a futsal match in its second half with 6 fouls, a timeout used and a
 * player sent off 40 s ago, matches to come and a validated one. The F7 league allows 2 guests per team and match
 * (Atlético Sierra already has one in the live match); the futsal one none. Writes follow the RPCs' checks.
 */
function demoReferee({ now, zone, clock, offline }) {
  const t0 = now.getTime();
  const min = 60_000;
  const today = zoned(now, zone).date;
  const day = (n) => addDays(today, n);
  const at = (ms) => zoned(new Date(ms), zone).time.slice(0, 5) + ':00';
  const leagues = [
    { id: 'L1', name: 'Liga F7 Norte', season: '2026-27', format: '7', periods: { minutes: 25, count: 2 }, timeouts: 'half', maxGuests: 2 },
    { id: 'L2', name: 'Liga Sala Ciudad', season: '2026-27', format: '5', periods: { minutes: 20, count: 2 }, timeouts: 'half', maxGuests: 0 },
  ];
  const teams = {
    h1: ['CD Ribera', '#1565C0'], a1: ['Atlético Sierra', '#2E7D32'], h3: ['Real Valle', '#6A1B9A'], a3: ['UD Este', '#EF6C00'],
    h2: ['Sala Centro', '#C62828'], a2: ['Futsal Rías', '#00838F'], h5: ['Pabellón Sur', '#455A64'], a5: ['Distrito Oeste', '#AD1457'],
  };
  const first = ['Álex', 'Bruno', 'Carlos', 'Dani', 'Edu', 'Fran', 'Guille', 'Héctor', 'Iker', 'Javi'];
  const last = ['Ruiz', 'Soto', 'Pardo', 'Gil', 'Mora', 'Vidal', 'León', 'Sanz', 'Ríos', 'Cano'];
  const roster = Object.keys(teams).flatMap((side, t) => first.slice(0, side.endsWith('2') || side.endsWith('5') ? 8 : 10).map((f, i) => ({
    id: `${side}-p${i + 1}`, kind: 'league_player', side, name: `${f} ${last[(i + t * 3) % last.length]}`, number: [1, 2, 4, 5, 6, 7, 8, 9, 10, 11][i],
  })));
  // Guests («invitados») belong to one fixture: { id, fixtureId, kind: 'guest', side, name, number }.
  let guests = [{ id: 'g1', fixtureId: 'fx1', kind: 'guest', side: 'a1', name: 'Rubén Prieto', number: 14 }];
  let guestSeq = 1;
  const everyone = () => [...roster, ...guests];
  const pl = (side, n) => roster.find((p) => p.side === side && p.number === n);
  const refOf = (p) => (p ? { id: p.id, kind: p.kind, name: p.name, number: p.number } : null);
  let seq = 0;
  const ev = (fixtureId, side, kind, minute, createdAt, person = null, assist = null, added = 0) =>
    ({ id: `ev${++seq}`, fixtureId, side, kind, minute, added, person: refOf(person), assist: refOf(assist), createdAt });

  // fx1: F7 first half, 18′ played.
  const k1 = t0 - 18 * min;
  // fx2: futsal second half, 28′ on the clock (kick-off 35′ ago, half time 14′ ago, second half 8′ ago).
  const k2 = t0 - 35 * min, ht2 = t0 - 14 * min, sh2 = t0 - 8 * min;
  const report = (o) => ({ phase: 'ready', firstHalfAt: null, halfTimeAt: null, secondHalfAt: null, finalAt: null, period: null, periodAt: null, breakAt: null, periods: null, status: 'pending', validatedAt: null, mvp: null, ...o });
  const fixtures = [
    { id: 'fx1', league: 'L1', matchday: 6, date: today, kickOff: at(k1), home: 'h1', away: 'a1', ground: ['Campo Ribera', 'Av. del Río 4, Madrid'], role: 'main',
      report: report({ phase: 'first_half', firstHalfAt: k1, period: 1, periodAt: k1, periods: leagues[0].periods }) },
    { id: 'fx2', league: 'L2', matchday: 4, date: today, kickOff: at(k2), home: 'h2', away: 'a2', ground: ['Pabellón Centro', 'Calle Mayor 20, Madrid'], role: 'main',
      report: report({ phase: 'second_half', firstHalfAt: k2, halfTimeAt: ht2, secondHalfAt: sh2, period: 2, periodAt: sh2, breakAt: null, periods: leagues[1].periods }) },
    { id: 'fx3', league: 'L1', matchday: 7, date: day(3), kickOff: '18:30:00', home: 'h3', away: 'a3', ground: ['Polideportivo Valle', 'Calle Valle 9, Madrid'], role: 'main', report: report({}) },
    { id: 'fx5', league: 'L2', matchday: 5, date: day(1), kickOff: '21:00:00', home: 'h5', away: 'a5', ground: ['Pabellón Sur', ''], role: 'main', report: report({}) },
    { id: 'fx4', league: 'L1', matchday: 5, date: day(-7), kickOff: '11:00:00', home: 'a3', away: 'h1', ground: ['Campo UD Este', 'Calle Este 1, Madrid'], role: 'main',
      report: report({ phase: 'final', firstHalfAt: t0 - 7 * 1440 * min, halfTimeAt: t0 - 7 * 1440 * min + 26 * min, secondHalfAt: t0 - 7 * 1440 * min + 33 * min,
        finalAt: t0 - 7 * 1440 * min + 60 * min, period: 2, periods: leagues[0].periods, status: 'validated', validatedAt: t0 - 6 * 1440 * min }) },
  ];
  const fx4k = fixtures[4].report.firstHalfAt;
  let events = [
    ev('fx1', 'h1', 'goal', 4, k1 + 4 * min, pl('h1', 9), pl('h1', 7)),
    ev('fx1', 'a1', 'yellow', 9, k1 + 9 * min, pl('a1', 5)),
    ev('fx1', 'a1', 'goal', 13, k1 + 13 * min, pl('a1', 10)),
    ev('fx1', 'h1', 'goal', 16, k1 + 16 * min, pl('h1', 11)),
    // First half of fx2: fouls 3 / 2, a goal, a2's timeout.
    ev('fx2', 'h2', 'foul', 3, k2 + 3 * min, pl('h2', 4)), ev('fx2', 'a2', 'foul', 6, k2 + 6 * min),
    ev('fx2', 'h2', 'foul', 9, k2 + 9 * min), ev('fx2', 'h2', 'goal', 12, k2 + 12 * min, pl('h2', 9), pl('h2', 10)),
    ev('fx2', 'a2', 'timeout', 15, k2 + 15 * min), ev('fx2', 'a2', 'foul', 17, k2 + 17 * min, pl('a2', 6)), ev('fx2', 'h2', 'foul', 19, k2 + 19 * min),
    // Second half: h2 reaches 6 fouls (the 6th is a «doble penalti»), calls its timeout; a2 scores; h2's 5 is sent off 40 s ago.
    ...[21, 22, 23, 24, 26, 27].map((m, i) => ev('fx2', 'h2', 'foul', m, sh2 + (m - 20) * min - 20_000, i % 2 ? null : pl('h2', [4, 5, 6][i / 2]))),
    ev('fx2', 'h2', 'timeout', 23, sh2 + 3 * min), ev('fx2', 'a2', 'foul', 24, sh2 + 4 * min),
    ev('fx2', 'a2', 'goal', 25, sh2 + 5 * min, pl('a2', 7)),
    ev('fx2', 'h2', 'red', 27, t0 - 40_000, pl('h2', 5)),
    // fx4 (validated): 3-2.
    ev('fx4', 'a3', 'goal', 8, fx4k + 8 * min, pl('a3', 9)), ev('fx4', 'h1', 'goal', 15, fx4k + 15 * min, pl('h1', 9), pl('h1', 8)),
    ev('fx4', 'a3', 'goal', 31, fx4k + 34 * min, pl('a3', 11), pl('a3', 10)), ev('fx4', 'h1', 'yellow', 40, fx4k + 41 * min, pl('h1', 4)),
    ev('fx4', 'h1', 'goal', 44, fx4k + 45 * min, null), ev('fx4', 'a3', 'goal', 50, fx4k + 52 * min, pl('a3', 9)),
  ];
  fixtures[4].report.mvp = refOf(pl('a3', 9));

  const leagueOf = (f) => leagues.find((l) => l.id === f.league);
  const fixtureOf = (id) => fixtures.find((f) => f.id === id);
  const eventsOf = (id) => events.filter((e) => e.fixtureId === id);
  const rosterOf = (f) => [...roster.filter((p) => p.side === f.home || p.side === f.away),
    ...guests.filter((g) => g.fixtureId === f.id).map(({ fixtureId, ...g }) => g)];
  const scoreOf = (f) => (f.report.phase === 'ready' ? [null, null] : ref.score(eventsOf(f.id), f.home, f.away));
  const canEdit = (f) => f.role === 'main' && f.report.status !== 'validated';
  const writable = (f) => { if (!f || !canEdit(f)) throw refuse('not allowed: league report', 'not_allowed'); };

  function fixtureRow(f) {
    const l = leagueOf(f), [hg, ag] = scoreOf(f);
    return {
      fixture_id: f.id, league_id: l.id, league_name: l.name, season: l.season, referee_id: `r-${l.id}`, role: f.role, matchday: f.matchday,
      date: f.date, kick_off: f.kickOff, ground: f.ground[0], ground_address: f.ground[1], ground_url: null,
      home_team_id: f.home, home_name: teams[f.home][0], home_colour: teams[f.home][1], away_team_id: f.away, away_name: teams[f.away][0], away_colour: teams[f.away][1],
      home_goals: hg, away_goals: ag, phase: f.report.phase, status: f.report.status, max_guests: l.maxGuests,
    };
  }

  return {
    write() { if (offline) throw refuse('TypeError: Failed to fetch', 'network'); },
    leagues: () => leagues.map((l) => ref.league({ referee_id: `r-${l.id}`, league_id: l.id, league_name: l.name, season: l.season, name: 'Sam Carter',
      to_play: fixtures.filter((f) => f.league === l.id && f.report.phase !== 'final').length })),
    fixtures: () => fixtures.map((f) => ref.fixture(fixtureRow(f))),
    report(id) {
      const f = fixtureOf(id);
      if (!f) return null;
      const l = leagueOf(f), r = f.report, [hg, ag] = scoreOf(f);
      return {
        report: { fixtureId: id, ...r, mvp: undefined, refereeName: 'Sam Carter', homeGoals: hg, awayGoals: ag, maxGuests: l.maxGuests, canEdit: canEdit(f),
          periods: r.periods ?? l.periods, gameFormat: l.format, timeouts: l.timeouts },
        events: ref.ordered(eventsOf(id)).map(({ fixtureId, ...e }) => e),
        roster: rosterOf(f).map((p) => ({ ...p })),
        mvp: r.mvp ? { side: everyone().find((p) => p.id === r.mvp.id)?.side, kind: r.mvp.kind, id: r.mvp.id, name: r.mvp.name, number: r.mvp.number, hidden: false } : null,
      };
    },
    setPhase(id, step) {
      const f = fixtureOf(id);
      writable(f);
      const l = leagueOf(f), setup = f.report.phase === 'ready' || !f.report.periods ? l.periods : f.report.periods;
      const ph = perStep(step, setup);
      if (!ph) throw refuse('invalid report phase');
      f.report = { ...ref.withStep({ ...f.report, periods: f.report.periods ?? null }, ph, clock(), l.periods), mvp: f.report.mvp, status: f.report.status };
      if (f.report.phase === 'ready') f.report.periods = null;
    },
    add(id, draft) {
      const f = fixtureOf(id);
      writable(f);
      check(f, draft, null);
      const e = { id: `ev${++seq}`, fixtureId: id, side: draft.side, kind: draft.kind, minute: draft.minute, added: draft.added ?? 0,
        person: refOf(draft.person && everyone().find((p) => p.id === draft.person.id)), assist: refOf(draft.assist && everyone().find((p) => p.id === draft.assist.id)), createdAt: clock() };
      events.push(e);
      return e.id;
    },
    update(eventId, draft) {
      const old = events.find((e) => e.id === eventId);
      const f = old && fixtureOf(old.fixtureId);
      writable(f);
      check(f, draft, eventId);
      events = events.map((e) => (e.id === eventId ? { ...e, side: draft.side, kind: draft.kind, minute: draft.minute, added: draft.added ?? 0,
        person: refOf(draft.person && everyone().find((p) => p.id === draft.person.id)), assist: refOf(draft.assist && everyone().find((p) => p.id === draft.assist.id)) } : e));
    },
    remove(eventId) {
      const old = events.find((e) => e.id === eventId);
      writable(old && fixtureOf(old.fixtureId));
      events = events.filter((e) => e.id !== eventId);
    },
    setMvp(id, person) {
      const f = fixtureOf(id);
      writable(f);
      if (person && !rosterOf(f).some((p) => p.id === person.id && p.kind === person.kind)) throw refuse('invalid report mvp');
      f.report.mvp = person ? refOf(everyone().find((p) => p.id === person.id)) : null;
    },
    /** add_league_match_guest: a writable report, one of its sides, name 2–60, dorsal 0–99, under the league's max. */
    addGuest(id, side, name, number) {
      const f = fixtureOf(id);
      writable(f);
      const ok = ref.checkGuest(name, number == null ? '' : String(number));
      if ((side !== f.home && side !== f.away) || !ok || (number != null && !(Number.isInteger(number) && number >= 0 && number <= 99))) throw refuse('invalid guest');
      if (guests.filter((g) => g.fixtureId === id && g.side === side).length >= leagueOf(f).maxGuests) throw refuse('limit: guests per team');
      const g = { id: `g${++guestSeq}`, fixtureId: id, kind: 'guest', side, name: ok.name, number };
      guests.push(g);
      return g.id;
    },
    /** delete_league_match_guest: his lines go with him; as an assist or the MVP he is just taken off. */
    deleteGuest(guestId) {
      const g = guests.find((x) => x.id === guestId);
      const f = g && fixtureOf(g.fixtureId);
      writable(f);
      const his = (p) => p?.kind === 'guest' && p.id === guestId;
      guests = guests.filter((x) => x.id !== guestId);
      events = events.filter((e) => !his(e.person)).map((e) => (his(e.assist) ? { ...e, assist: null } : e));
      if (his(f.report.mvp)) f.report.mvp = null;
    },
  };

  /** add_league_report_event's checks plus 0056's league_report_timeout_guard. */
  function check(f, draft, editingId) {
    if (f.report.phase === 'ready') throw refuse('report_not_started');
    const l = leagueOf(f);
    if (ref.checkEvent(draft, f.home, f.away, rosterOf(f), l.format === '5')) throw refuse('invalid report event');
    if (draft.kind === 'timeout') {
      const len = ref.halfLength(f.report.periods ?? l.periods);
      const half = (m) => (m ?? 0) <= len;
      if (eventsOf(f.id).some((e) => e.kind === 'timeout' && e.side === draft.side && e.id !== editingId && (l.timeouts === 'match' || half(e.minute) === half(draft.minute)))) {
        throw refuse('timeouts_used_up');
      }
    }
  }
}

/**
 * The demo «Votaciones» of CD Roots (t1), where Sam Carter (u-me) is a player, the team's directiva and the delegate
 * who speaks for it in «Liga Local»: an open vote he has not voted, one he voted (counts shown), a closed one with
 * results and a minimum turnout, a club vote, a directiva vote he sees names of; and league asks: an open secret vote,
 * a closed one with totals, an open poll to answer and an answered one. The writes apply 0057's checks.
 */
function demoVotes({ now, zone, clock, offline, players: rows }) {
  const hour = 3_600_000, dayMs = 24 * hour;
  const t0 = Math.floor(now.getTime() / hour) * hour;
  const at = (ms) => new Date(ms).toISOString();
  const today = zoned(now, zone).date;
  const ME = 'u-me';
  // The electorate: player users of t1 (u-me is p1), plus its staff (u-me is also the directiva).
  // On leave when the vote closed, or now while it is open (0071 player_leaves): not among the players.
  const away = (p, closesAt) => (p.leaves ?? []).some((l) => l.left < closesAt && (l.back == null || l.back >= closesAt));
  const playerUsers = (closesAt = Infinity) => rows.filter((p) => p.team_id === 't1' && !p.is_staff)
    .map((p, i) => ({ id: i === 0 ? ME : `u-${p.id}`, name: p.name, away: away(p, closesAt) })).filter((u) => !u.away);
  const staffUsers = () => [{ id: ME, name: 'Sam Carter' }, { id: 'u-coach', name: 'Míster Roots' }, { id: 'u-treas', name: 'Ana Ruiz' }, { id: 'u-board', name: 'Elena Prieto' }];
  const electorateOf = (v) => (v.audience === 'staff' ? staffUsers() : v.audience === 'players' ? playerUsers(v.closes_at)
    : [...playerUsers(v.closes_at).filter((u) => u.id !== ME), ...staffUsers()]);
  // ballots: user id → 0-based choice, as vote_ballots.
  const ballots = (pairs) => new Map(pairs);
  const someone = (n, choices) => playerUsers().slice(1, n + 1).map((u, i) => [u.id, choices[i % choices.length]]);
  const votes = [
    { id: 'v1', club_id: null, team_id: 't1', audience: 'players', question: '¿Cambiamos la equipación de la próxima temporada a rayas?',
      options: ['Sí', 'No', 'Abstención'], closes_at: t0 + 3 * dayMs, min_participation: 60, created_by: 'u-coach', creator_name: 'Míster Roots',
      created_at: t0 - 2 * dayMs, manages: false, ballots: ballots(someone(6, [0, 0, 1, 0, 2, 1])) },
    { id: 'v2', club_id: null, team_id: 't1', audience: 'team', question: '¿Qué día hacemos la cena de Navidad?',
      options: ['Viernes 19', 'Sábado 20', 'Domingo 21'], closes_at: t0 + 5 * dayMs, min_participation: null, created_by: 'u-p8', creator_name: 'Pablo Gil',
      created_at: t0 - dayMs, manages: false, ballots: ballots([[ME, 1], ...someone(9, [1, 0, 1, 1, 2, 0, 1, 1, 0])]) },
    { id: 'v3', club_id: 'c1', team_id: null, audience: 'players', question: '¿Organizamos un torneo de verano del club en julio?',
      options: ['Sí, en julio', 'Mejor en junio', 'No'], closes_at: t0 + 9 * dayMs, min_participation: null, created_by: 'u-pres', creator_name: 'Presidencia Roots',
      created_at: t0 - dayMs, manages: false, ballots: ballots(someone(4, [0, 1, 0, 2])) },
    { id: 'v4', club_id: null, team_id: 't1', audience: 'staff', question: '¿Fichamos un entrenador de porteros?',
      options: ['Sí', 'No'], closes_at: t0 + 2 * dayMs, min_participation: 75, created_by: 'u-coach', creator_name: 'Míster Roots',
      created_at: t0 - 3 * dayMs, manages: true, ballots: ballots([[ME, 0], ['u-coach', 0], ['u-treas', 1]]) },
    { id: 'v5', club_id: null, team_id: 't1', audience: 'players', question: '¿Entrenamos también los jueves?',
      options: ['Sí', 'No'], closes_at: t0 - 4 * dayMs, min_participation: 60, created_by: 'u-coach', creator_name: 'Míster Roots',
      created_at: t0 - 11 * dayMs, manages: false, ballots: ballots([[ME, 0], ...someone(8, [0, 1, 0, 0, 1, 0, 0, 1])]) },
    { id: 'v6', club_id: null, team_id: 't1', audience: 'players', question: '¿Cambiamos el entreno del martes a las 21:00?',
      options: ['Sí', 'No'], closes_at: t0 - 9 * dayMs, min_participation: 75, created_by: 'u-coach', creator_name: 'Míster Roots',
      created_at: t0 - 16 * dayMs, manages: false, ballots: ballots(someone(5, [1, 0, 1, 1, 0])) },
  ];
  const teamName = { t1: 'CD Roots' };
  const voteOf = (id) => votes.find((v) => v.id === id);
  const isOpen = (v) => v.closes_at > clock();
  // players_leave_votes (0071): leaving and coming back take his ballots out of the open votes the leave keeps him out of.
  const dropBallots = (playerId) => {
    const user = rows.findIndex((p) => p.id === playerId) === 0 ? ME : `u-${playerId}`;
    for (const v of votes) if (isOpen(v) && !electorateOf(v).some((u) => u.id === user)) v.ballots.delete(user);
  };
  const counted = (v) => { const ids = new Set(electorateOf(v).map((u) => u.id)); return [...v.ballots].filter(([u]) => ids.has(u)); };

  // League asks of «Liga Local» (league team lt1 = CD Roots, linked to t1; 14 teams).
  const lt = { id: 'lt1', name: 'CD Roots', team_id: 't1', league_id: 'LL', league_name: 'Liga Local', team_count: 14 };
  const day = (n) => addDays(today, n);
  const leagueVotes = [
    { id: 'lv1', question: '¿Adelantamos el inicio de la segunda vuelta al 10 de enero?', abstention: true, closes_at: t0 + 4 * dayMs, cast: false, tally: [4, 2, 1] },
    { id: 'lv2', question: '¿Jugamos la copa de liga entre semana?', abstention: false, closes_at: t0 - 3 * dayMs, cast: true, tally: [9, 3, 0] },
  ];
  const leaguePolls = [
    { id: 'lp1', question: '¿Podéis jugar el fin de semana del 20 de diciembre?', date_from: day(11), date_to: day(12), matchday: 12, answer: null },
    { id: 'lp2', question: '¿Podéis jugar el puente de enero?', date_from: day(25), date_to: day(27), matchday: null, answer: { can_play: false, note: 'Torneo del club' } },
  ];

  return {
    write() { if (offline) throw refuse('TypeError: Failed to fetch', 'network'); },
    dropBallots,
    /** votes_for('team', t1): counts only after voting, once closed, or for whoever manages it. */
    votesFor(teamId) {
      if (teamId !== 't1') return [];
      const rows = votes.map((v) => {
        const elect = electorateOf(v), inAudience = elect.some((u) => u.id === ME), cast = counted(v);
        const mine = v.ballots.has(ME) && inAudience ? v.ballots.get(ME) : null;
        const open = isOpen(v);
        return {
          id: v.id, club_id: v.club_id, team_id: v.team_id, team_name: v.team_id ? teamName[v.team_id] ?? '' : null, audience: v.audience,
          question: v.question, options: v.options, closes_at: at(v.closes_at), is_open: open, min_participation: v.min_participation,
          created_by: v.created_by, creator_name: v.creator_name, created_at: at(v.created_at), can_vote: inAudience && open, my_choice: mine,
          voted: cast.length, electorate: elect.length,
          counts: v.manages || !open || mine != null ? v.options.map((_, i) => cast.filter(([, c]) => c === i).length) : null,
          sees_names: v.manages,
        };
      });
      // Open first (closing soonest first), then closed (latest first), as the RPC orders them.
      return rows.sort((a, b) => (a.is_open !== b.is_open ? (a.is_open ? -1 : 1) : a.is_open ? a.closes_at.localeCompare(b.closes_at) : b.closes_at.localeCompare(a.closes_at)));
    },
    /** cast_vote: only the audience, only while open, a valid option; changed until it closes. */
    cast(voteId, choice) {
      const v = voteOf(voteId);
      if (!v || !electorateOf(v).some((u) => u.id === ME)) throw refuse('not allowed: vote', 'not_allowed');
      if (!isOpen(v)) throw refuse('vote_closed');
      if (!Number.isInteger(choice) || choice < 0 || choice >= v.options.length) throw refuse('invalid vote');
      v.ballots.set(ME, choice);
    },
    /** vote_voters: the creator and the directiva only; everybody of the electorate, voted or not. */
    voters(voteId) {
      const v = voteOf(voteId);
      if (!v || !v.manages) throw refuse('not allowed: vote', 'not_allowed');
      return electorateOf(v).map((u) => ({ user_id: u.id, name: u.name, choice: v.ballots.has(u.id) ? v.ballots.get(u.id) : null, voted_at: null }))
        .sort((a, b) => (a.choice ?? 99) - (b.choice ?? 99) || a.name.localeCompare(b.name));
    },
    /** my_league_asks(): totals only once a vote closed; the ballot never says which team cast it. */
    asks() {
      const base = { league_id: lt.league_id, league_name: lt.league_name, league_team_id: lt.id, league_team_name: lt.name, team_id: lt.team_id, team_count: lt.team_count };
      return [
        ...leagueVotes.map((v) => ({ ...base, kind: 'vote', id: v.id, question: v.question, abstention: v.abstention, closes_at: at(v.closes_at),
          date_from: null, date_to: null, matchday: null, is_open: v.closes_at > clock(), answered: v.cast, can_play: null, note: '',
          counts: v.closes_at > clock() ? null : [...v.tally] })),
        ...leaguePolls.map((p) => ({ ...base, kind: 'poll', id: p.id, question: p.question, abstention: null, closes_at: null,
          date_from: p.date_from, date_to: p.date_to, matchday: p.matchday, is_open: true, answered: !!p.answer,
          can_play: p.answer?.can_play ?? null, note: p.answer?.note ?? '', counts: null })),
      ];
    },
    /** cast_league_vote: whoever speaks for the team, while open, a valid choice, once (final). */
    castLeague(voteId, leagueTeamId, choice) {
      const v = leagueVotes.find((x) => x.id === voteId);
      if (!v || leagueTeamId !== lt.id) throw refuse('not allowed: league vote', 'not_allowed');
      if (v.closes_at <= clock()) throw refuse('vote_closed');
      if (!Number.isInteger(choice) || choice < 0 || choice > (v.abstention ? 2 : 1)) throw refuse('invalid vote');
      if (v.cast) throw refuse('already_voted');
      v.cast = true;
      v.tally[choice] += 1;
    },
    /** answer_league_poll: while open, Puede / No puede and a note of at most 140; changed until it closes. */
    answer(pollId, leagueTeamId, canPlay, note) {
      const p = leaguePolls.find((x) => x.id === pollId);
      if (!p || leagueTeamId !== lt.id) throw refuse('not allowed: league poll', 'not_allowed');
      if (p.date_to < zoned(new Date(clock()), zone).date) throw refuse('poll_closed');
      if (typeof canPlay !== 'boolean' || !votesLogic.noteOk(note)) throw refuse('invalid poll');
      p.answer = { can_play: canPlay, note: String(note ?? '').trim() };
    },
  };
}

/** set_league_report_period's check of a step against the match's periods; null when out of turn. */
export function perStep(step, setup) {
  const n = setup.count, half = n / 2;
  const p = step.phase === 'ready' ? 1 : step.phase === 'final' ? n : step.period;
  const ok = p >= 1 && p <= n && !(step.phase === 'first_half' && p > half) && !(step.phase === 'second_half' && p <= half) && !(step.phase === 'half_time' && p >= n);
  return ok ? { phase: step.phase, period: p } : null;
}

/**
 * The public league page's demo (`?demo=1&liga=DEMO`): the raw jsonb `public_league` returns. A 7-a-side spring cup:
 * two groups of four (all played), semifinals today (one won on penalties, the other live in the 2nd half), the
 * third-place match tomorrow and the final next week with a side still to be decided; scorers with one hidden player
 * («#9») and two suspensions. Any other code = null (the «not available» screen).
 */
export function demoPublicLeague(code, { now = new Date() } = {}) {
  if (String(code ?? '').toUpperCase() !== 'DEMO') return null;
  const today = zoned(now, ZONE).date;
  const d = (n) => addDays(today, n);
  const team = (id, name, colour, colour2) => ({ id, name, colour, colour2 });
  const teams = [
    team('a1', 'CD Roots', '#C62828', '#FFFFFF'), team('a2', 'UD Norte', '#1565C0', '#FFFFFF'),
    team('a3', 'Atlético Valle', '#2E7D32', '#FFFFFF'), team('a4', 'Peña Sur', '#F5C400', '#111317'),
    team('b1', 'CD Ribera', '#6A1B9A', '#FFFFFF'), team('b2', 'Racing Este', '#EF6C00', '#111317'),
    team('b3', 'Club Deportivo Los Almendros de San Martín', '#00838F', '#FFFFFF'), team('b4', 'Sporting Oeste', '#37474F', '#FFC107'),
  ];
  const phases = [
    { id: 'ph1', name: 'Fase de grupos', kind: 'groups', ordinal: 1, groups: [{ id: 'gA', name: 'Grupo A', ordinal: 1 }, { id: 'gB', name: 'Grupo B', ordinal: 2 }] },
    { id: 'ph2', name: 'Eliminatorias', kind: 'knockout', ordinal: 2, groups: [] },
  ];
  const ground = { ground: 'Campo Municipal Roots', ground_address: 'Calle del Deporte 12, Madrid', ground_url: 'https://maps.app.goo.gl/demo' };
  const fx = (o) => ({ phase_id: 'ph1', group_id: null, round: null, leg: null, matchday: null, date: null, kick_off: null, ground: '', ground_address: '', ground_url: null,
    home_goals: null, away_goals: null, pen_home: null, pen_away: null, live: null, ...o });
  // Group results: [matchday, home, away, home goals, away goals].
  const results = {
    gA: [[1, 'a1', 'a2', 3, 1], [1, 'a3', 'a4', 0, 0], [2, 'a3', 'a1', 1, 2], [2, 'a2', 'a4', 2, 2], [3, 'a1', 'a4', 4, 0], [3, 'a2', 'a3', 1, 0]],
    gB: [[1, 'b1', 'b2', 1, 1], [1, 'b3', 'b4', 2, 0], [2, 'b3', 'b1', 0, 1], [2, 'b2', 'b4', 3, 1], [3, 'b1', 'b4', 2, 2], [3, 'b2', 'b3', 0, 2]],
  };
  const fixtures = [];
  for (const [g, rows] of Object.entries(results)) {
    rows.forEach(([md, home, away, hg, ag], i) => fixtures.push(fx({
      id: `${g}-${i}`, group_id: g, matchday: md, round: md, date: d(-7 * (4 - md)), kick_off: g === 'gA' ? '10:00:00' : '11:30:00',
      home, away, home_goals: hg, away_goals: ag, ...(home === 'a1' ? ground : { ground: `Campo de ${teams.find((t) => t.id === home).name}` }),
    })));
  }
  const startedAt = new Date(now.getTime() - 12 * 60_000 - 20_000).toISOString();
  fixtures.push(
    fx({ id: 'sf1', phase_id: 'ph2', round: 1, date: today, kick_off: '10:00:00', home: 'a1', away: 'b1', home_goals: 2, away_goals: 2, pen_home: 4, pen_away: 3, ...ground }),
    fx({ id: 'sf2', phase_id: 'ph2', round: 1, date: today, kick_off: '12:00:00', home: 'b3', away: 'a2', ...ground,
      live: { period: 2, started_at: startedAt, home: 1, away: 1, status: 'playing' } }),
    fx({ id: 'tp', phase_id: 'ph2', round: 2, round_label: 'third_place', date: d(1), kick_off: '18:30:00', home: 'b1', away: null, ...ground }),
    fx({ id: 'fin', phase_id: 'ph2', round: 2, round_label: 'final', date: d(7), kick_off: '12:00:00', home: 'a1', away: null, ground: 'Estadio Municipal', ground_address: 'Av. del Estadio 1' }),
  );
  // Standings from the group results (3 points a win), places by points, goal difference, goals for.
  const standings = [];
  for (const [g, rows] of Object.entries(results)) {
    const table = new Map();
    const row = (id) => table.get(id) ?? table.set(id, { team: id, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0 }).get(id);
    for (const [, h, a, hg, ag] of rows) {
      const H = row(h), A = row(a);
      H.played++; A.played++; H.gf += hg; H.ga += ag; A.gf += ag; A.ga += hg;
      if (hg > ag) { H.won++; A.lost++; } else if (hg < ag) { A.won++; H.lost++; } else { H.drawn++; A.drawn++; }
    }
    [...table.values()].map((r) => ({ ...r, gd: r.gf - r.ga, pts: r.won * 3 + r.drawn }))
      .sort((x, y) => y.pts - x.pts || y.gd - x.gd || y.gf - x.gf)
      .forEach((r, i) => standings.push({ phase_id: 'ph1', group_id: g, place: i + 1, ...r }));
  }
  const s = (team, name, shirt, goals, assists) => ({ team, name, shirt, goals, assists });
  return {
    league: { name: 'Copa Primavera', season: '2026-27', colour: '#1565C0', game_format: '7', format: 'groups_knockout' },
    teams, phases, fixtures, standings,
    scorers: [
      s('a1', 'Hugo M.', 9, 5, 2), s('b1', 'Iván S.', 7, 4, 1), s('a1', 'Álex R.', 10, 3, 1), s('a2', 'Pablo G.', 11, 3, 0),
      s('b3', 'Raúl V.', 8, 3, 0), s('a3', null, 9, 2, 0), s('b2', 'Toni R.', 6, 2, 3), s('a4', 'Nico P.', 7, 2, 1), s('b4', 'Luis M.', 10, 1, 0),
    ],
    sanctions: [
      { team: 'a4', name: 'Jorge L.', shirt: 5, reason: 'red', remaining: 2 },
      { team: 'b3', name: null, shirt: 4, reason: 'yellows', remaining: 1 },
    ],
    updated_at: now.toISOString(),
  };
}
