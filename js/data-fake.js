// Demo backend: the same methods as data-supabase.js, over in-memory rows shaped like the Supabase tables and
// mapped with the same functions. Only loaded with ?demo=1 on a local host (or a config built with --allow-demo);
// nothing is sent anywhere and nothing is saved.
import * as map from './logic/mapping.js';
import { myAccount } from './logic/money.js';
import { normaliseCode } from './logic/code.js';
import { addDays, zoned } from './logic/time.js';

const ZONE = 'Europe/Madrid';

/** Builds the demo world around [now]; options: signedOut, ageCheck, empty. */
export function createFakeAdapter({ now = new Date(), signedOut = false, ageCheck = false, empty = false } = {}) {
  const today = zoned(now, ZONE).date;
  const d = (n) => addDays(today, n);
  const ME = { id: 'u-me', name: 'Mario Prado', email: 'demo@example.com' };
  let user = signedOut ? null : ME;
  let ageOk = !ageCheck;
  const listeners = [];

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
  const names = ['Mario Prado', 'Álex Ruiz', 'Dani Gómez', 'Hugo Martín', 'Iván Sanz', 'Jorge León', 'Luis Mora', 'Pablo Gil', 'Raúl Vega', 'Sergio Cano', 'Toni Ríos', 'Víctor Paz', 'Adrián Sol', 'Nico Prieto'];
  const lines = ['midfielder', 'goalkeeper', 'defender', 'defender', 'defender', 'defender', 'midfielder', 'midfielder', 'midfielder', 'forward', 'forward', 'forward', 'goalkeeper', 'defender'];
  const players = names.map((n, i) => ({ id: `p${i + 1}`, team_id: 't1', name: n, nickname: i === 0 ? 'Mario' : '', shirt_number: [8, 1, 2, 3, 4, 5, 6, 10, 14, 9, 11, 7, 13, 15][i], line: lines[i], injured: i === 13, is_active: true, is_captain: i === 7, is_staff: false }));
  players.push({ id: 'p99', team_id: 't1', name: 'Míster Roots', nickname: '', shirt_number: null, line: null, injured: false, is_active: true, is_captain: false, is_staff: true });
  players.push({ id: 'q1', team_id: 't2', name: 'Mario Prado', nickname: '', shirt_number: 8, line: 'midfielder', injured: false, is_active: true, is_captain: false, is_staff: false });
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
  const account = [
    { team_id: 't1', season_id: 's1', player_id: 'p1', kind: 'charge', id: 'a1', date: d(-20), due_on: d(10), concept: 'Cuota de diciembre', amount: 25, paid_amount: 0, paid: false, paid_on: null },
    { team_id: 't1', season_id: 's1', player_id: 'p1', kind: 'fine', id: 'a2', date: d(-6), due_on: null, concept: 'Tarjeta amarilla', amount: 3, paid_amount: 0, paid: false, paid_on: null },
    { team_id: 't1', season_id: 's1', player_id: 'p1', kind: 'charge', id: 'a3', date: d(-40), due_on: d(-30), concept: 'Equipación', amount: 40, paid_amount: 20, paid: false, paid_on: null },
    { team_id: 't1', season_id: 's1', player_id: 'p1', kind: 'charge', id: 'a4', date: d(-50), due_on: d(-40), concept: 'Cuota de noviembre', amount: 25, paid_amount: 25, paid: true, paid_on: d(-38) },
  ];
  const stats = [
    { team_id: 't1', season_id: 's1', scope: 'league', player_id: 'p1', called_up: 8, goals: 3, assists: 5 },
    { team_id: 't1', season_id: 's1', scope: 'other', player_id: 'p1', called_up: 2, goals: 1, assists: 0 },
    { team_id: 't2', season_id: 's2', scope: 'league', player_id: 'q1', called_up: 5, goals: 2, assists: 1 },
  ];

  const later = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 60));
  const kitsOf = (teamId) => new Map(kits.filter((k) => k.team_id === teamId).map((k) => [k.id, k.name]));
  const teamOf = (id) => { const r = teams.find((x) => x.id === id); return r ? map.team(r, seasons.find((s) => s.team_id === id && s.is_active)?.name ?? '') : null; };
  const emit = () => listeners.forEach((cb) => cb(user));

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
      });
    },

    async lookupCode(raw) {
      const code = normaliseCode(raw);
      if (!code) return { kind: 'bad_format' };
      if (code === 'ROO-1234') return later({ kind: 'team', code, team: teamOf('t1') });
      if (code === 'NOR-4821') return later({ kind: 'team', code, team: { ...map.team({ id: 't8', name: 'UD Norte', club_colour: '#6A1B9A', league: 'Liga Local' }), seasonName: '2026-27' } });
      if (code === 'LIG-1111') return later({ kind: 'other', code });
      return later({ kind: 'none', code });
    },
    async joinTeam(found) {
      if (!members.some((m) => m.team_id === found.team.id)) members.push({ team_id: found.team.id, user_id: user.id, player_id: null, status: 'pending' });
      pendingNames[found.team.id] = { name: found.team.name, colour: found.team.colour };
      return later(null);
    },
    async cancelRequest(userId, teamId) { members = members.filter((m) => !(m.team_id === teamId && m.status === 'pending')); return later(null); },

    async teamContext(userId, teamId) {
      const m = members.find((x) => x.team_id === teamId && x.user_id === userId && x.status === 'active');
      if (!m) return null;
      return { team: teamOf(teamId), seasonId: seasons.find((s) => s.team_id === teamId && s.is_active)?.id ?? null, playerId: m.player_id, frozen: null, kits: kitsOf(teamId) };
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
    async myAccount(ctx) { return later(myAccount(account.filter((a) => a.team_id === ctx.team.id), ctx.playerId, ctx.seasonId, ctx.team.id === 't1' ? 5 : 0)); },

    async agenda(userId) {
      const mine = members.filter((m) => m.user_id === userId && m.status === 'active');
      return mine.map((m) => {
        const team = teamOf(m.team_id);
        return {
          team, playerId: m.player_id, frozen: null,
          days: map.days(days.filter((x) => x.team_id === m.team_id), rivals, null, ZONE).filter((x) => x.date >= today),
          calledUp: new Set(callups.filter((c) => c.player_id === m.player_id).map((c) => c.day_id)),
          replies: map.playerReplies(replies, m.player_id),
        };
      });
    },
    async myNumbers(userId) {
      const mine = members.filter((m) => m.user_id === userId && m.status === 'active' && m.player_id);
      return later(mine.map((m) => ({ team: teamOf(m.team_id), totals: map.myTeamNumbers(stats.filter((s) => s.team_id === m.team_id), [], m.player_id, seasons.find((s) => s.team_id === m.team_id)?.id) })));
    },
    async deleteAccount() { user = null; emit(); return later(null); },
  };
}
