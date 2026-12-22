// Demo «Gestión»: the same calls as data-supabase.js / data-supabase-manage.js over in-memory rows shaped like the tables
// (team_members, member_roles, profiles, member_join_details, players, player_photo_pending, days, callups, replies,
// attendance), with the server's checks that matter to the screens (permissions, the call-up maximum, keep_one_admin).
// One source of permissions, as on the live project: my_permissions(p_team) = my roles' presets (logic/manage.js
// effective). In CD Roots Sam Carter is the main admin (?role=directiva / coach / treasurer / player tries another
// role, and Marta Fernández is then the main admin); in Veteranos Roots he only plays. Nothing is saved.
import * as map from './logic/mapping.js';
import * as MG from './logic/manage.js';
import * as MD from './logic/manage-days.js';
import { demoMoney } from './data-fake-money.js';

const refuse = (detail, kind = 'unknown') => Object.assign(new Error(kind), { kind, detail });
const ROLE_PARAMS = ['directiva', 'coach', 'treasurer', 'player', 'co_admin'];

/**
 * [w] = the demo world of createFakeAdapter: { teams, days, callups, players, rivals, kits, getReplies(), setReplies(list),
 * playerLeft(id) (his open votes), clock(),
 * offline, role (?role=…), me, d(n) (today + n days), later(value), dayRow(o) }. Adds a past training, the played match's
 * call-up, some replies and marks, three join requests and a photo waiting for review.
 */
export function demoManage(w) {
  const { teams, days, callups, players, rivals, kits, offline = false, me = 'u-me', d, later } = w;
  const myRole = ROLE_PARAMS.includes(w.role) ? w.role : 'admin';
  /** Day ids of [teamId] to come (MG.dayToCome): today and later, not played. */
  const toCome = (teamId) => new Set(days.filter((x) => x.team_id === teamId && MG.dayToCome(x, d(0))).map((x) => x.id));

  // ---- Members (team_members, member_roles, profiles, member_join_details) ----
  let rows = [
    { id: 'm1', team_id: 't1', user_id: me, player_id: 'p1', status: 'active', created_at: '2025-08-01T10:00:00Z' },
    { id: 'm2', team_id: 't1', user_id: 'u-dani', player_id: 'p3', status: 'active', created_at: '2025-08-02T10:00:00Z' },
    { id: 'm3', team_id: 't1', user_id: 'u-hugo', player_id: 'p4', status: 'active', created_at: '2025-08-03T10:00:00Z' },
    { id: 'm4', team_id: 't1', user_id: 'u-ivan', player_id: 'p5', status: 'active', created_at: '2025-08-04T10:00:00Z' },
    { id: 'm5', team_id: 't1', user_id: 'u-mister', player_id: 'p99', status: 'active', created_at: '2025-08-05T10:00:00Z' },
    { id: 'm6', team_id: 't1', user_id: 'u-boss', player_id: null, status: 'active', created_at: '2025-08-06T10:00:00Z' },
    { id: 'm7', team_id: 't1', user_id: 'u-raul', player_id: null, status: 'pending', created_at: '2026-12-10T10:00:00Z' },
    { id: 'm8', team_id: 't1', user_id: 'u-ana', player_id: null, status: 'pending', created_at: '2026-12-11T10:00:00Z' },
    { id: 'm9', team_id: 't1', user_id: 'u-leo', player_id: null, status: 'pending', created_at: '2026-12-12T10:00:00Z' },
    { id: 'n1', team_id: 't2', user_id: me, player_id: 'q1', status: 'active', created_at: '2025-08-01T10:00:00Z' },
  ];
  let roles = [
    { team_id: 't1', user_id: me, role: myRole }, { team_id: 't1', user_id: me, role: 'player' },
    { team_id: 't1', user_id: 'u-dani', role: 'directiva' }, { team_id: 't1', user_id: 'u-dani', role: 'player' },
    { team_id: 't1', user_id: 'u-hugo', role: 'player' }, { team_id: 't1', user_id: 'u-ivan', role: 'player' },
    { team_id: 't1', user_id: 'u-mister', role: 'coach' },
    // With ?role=… someone else is the main admin, so Sam meets the «admin» rules from the other side.
    { team_id: 't1', user_id: 'u-boss', role: myRole === 'admin' ? 'treasurer' : 'admin' },
    { team_id: 't2', user_id: me, role: 'player' },
  ];
  const profiles = [
    { id: me, display_name: 'Sam Carter' }, { id: 'u-dani', display_name: 'Dani Gómez' }, { id: 'u-hugo', display_name: 'Hugo Martín' },
    { id: 'u-ivan', display_name: 'Iván Sanz' }, { id: 'u-mister', display_name: 'Míster Roots' }, { id: 'u-boss', display_name: 'Marta Fernández' },
    // Pending people: RLS hides their profile until they are in (the name they asked with shows instead).
  ];
  const joins = [
    { team_id: 't1', user_id: 'u-raul', display_name: 'Raúl Vega', shirt_number: 14 },
    { team_id: 't1', user_id: 'u-ana', display_name: 'Ana López Herrero', shirt_number: 7 },
    { team_id: 't1', user_id: 'u-leo', display_name: 'Leo Ortega', shirt_number: 21 },
  ];
  const pending = { p6: 't1/players-pending/p6/1765800000.jpg' };
  const codes = { t1: 'ROO-1234', t2: 'VET-5678' };
  const teamRules = { t1: { maxCalledUp: 18, locale: 'es' }, t2: { maxCalledUp: 14, locale: 'es' } };

  // ---- Days, call-ups, replies and attendance (on top of data-fake.js's rows) ----
  // Colours of the demo kits and a goalkeeper kit (0022).
  Object.assign(kits.find((k) => k.id === 'k1') ?? {}, { shirt_colour: '#C62828', shorts_colour: '#FFFFFF', socks_colour: '#C62828', keepers: false, player_id: null });
  Object.assign(kits.find((k) => k.id === 'k2') ?? {}, { shirt_colour: '#FFFFFF', shorts_colour: '#111111', socks_colour: '#FFFFFF', keepers: false, player_id: null });
  if (!kits.some((k) => k.id === 'k3')) kits.push({ id: 'k3', team_id: 't1', name: 'Portero', shirt_colour: '#FDD835', shorts_colour: '#FDD835', socks_colour: '#FDD835', keepers: true, player_id: null });
  // Yesterday's training (to take the list) and the played match's call-up.
  if (!days.some((x) => x.id === 'd6')) days.push(w.dayRow({ id: 'd6', team_id: 't1', kind: 'training', date: d(-1), starts_at: '20:30:00', callup_confirmed: true }));
  if (!callups.some((c) => c.day_id === 'd0')) for (const p of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9', 'p10', 'p11', 'p13']) callups.push({ team_id: 't1', day_id: 'd0', player_id: p });
  w.setReplies([...w.getReplies(),
    ...['p2', 'p3', 'p5', 'p6', 'p8', 'p10'].map((p) => ({ team_id: 't1', day_id: 'd6', player_id: p, reply: 'going', arrival_time: null, reason: '' })),
    { team_id: 't1', day_id: 'd6', player_id: 'p7', reply: 'late', arrival_time: '20:50:00', reason: '' },
    { team_id: 't1', day_id: 'd6', player_id: 'p9', reply: 'cant_go', arrival_time: null, reason: 'Lesión de tobillo, vuelvo la semana que viene' },
    ...['p2', 'p4', 'p8', 'p10', 'p12'].map((p) => ({ team_id: 't1', day_id: 'd4', player_id: p, reply: 'going', arrival_time: null, reason: '' })),
    { team_id: 't1', day_id: 'd4', player_id: 'p6', reply: 'late', arrival_time: '17:45:00', reason: '' },
    { team_id: 't1', day_id: 'd4', player_id: 'p3', reply: 'cant_go', arrival_time: null, reason: 'Boda familiar' },
  ]);
  let attendance = [
    { team_id: 't1', day_id: 'd6', player_id: 'p2', status: 'present', justified: false, wrong_kit: false },
    { team_id: 't1', day_id: 'd6', player_id: 'p7', status: 'late', justified: false, wrong_kit: true },
  ];
  let seq = 0;

  // ---- The server's checks ----
  const online = () => { if (offline) throw refuse('TypeError: Failed to fetch', 'network'); };
  const myRoles = (teamId) => MG.sortRoles(roles.filter((r) => r.team_id === teamId && r.user_id === me).map((r) => r.role));
  /** my_permissions(p_team): what the server would answer (the presets of my roles; no overrides in the demo). */
  const permsOf = (teamId) => MG.effective(myRoles(teamId));
  const allowed = (teamId, perm) => { if (!permsOf(teamId).has(perm)) throw refuse('new row violates row-level security policy', 'not_allowed'); };
  const teamPlayers = (teamId) => players.filter((p) => p.team_id === teamId).map(MG.squadPlayer);
  const list = (teamId) => MG.members({ rows: rows.filter((r) => r.team_id === teamId), roles: roles.filter((r) => r.team_id === teamId), profiles, joins, me });
  const dayById = (id) => days.find((x) => x.id === id);
  const zone = 'Europe/Madrid';
  // ---- Multas and Tesorería (data-fake-money.js), over the same players, days and permissions ----
  const money = demoMoney({
    d, later, online, allowed, permsOf, me,
    playerOf: (teamId) => rows.find((r) => r.team_id === teamId && r.user_id === me && r.status === 'active')?.player_id ?? null,
    attendance: () => attendance, replies: () => w.getReplies(),
  });
  const { applyDayFines: putDayFines, ...moneyCalls } = money;

  return {
    ...moneyCalls,
    // ---- Who I am in the team ----
    async myPermissions(teamId) { return later([...permsOf(teamId)]); },
    async myRoles(ctx) { return later(myRoles(ctx.team.id)); },

    // ---- Miembros, Plantilla, Invitar ----
    async manageMembers(ctx) { return later(list(ctx.team.id)); },
    async roster(ctx) { return later(teamPlayers(ctx.team.id)); },
    async approveMember(ctx, member, plan) {
      online();
      allowed(ctx.team.id, 'access');
      let playerId = plan.playerId ?? null;
      if (plan.create) {
        if (MG.checkNewShirt(plan.create.number, teamPlayers(ctx.team.id))) throw refuse('players_active_number', 'shirt_taken');
        playerId = `pn${++seq}`;
        players.push({ id: playerId, ...MG.approvalPlayerRow(ctx.team.id, plan.create.name, plan.create.number) });
      }
      const row = rows.find((r) => r.id === member.id);
      if (!row) throw refuse('gone');
      Object.assign(row, { status: 'active', player_id: playerId });
      roles = roles.filter((r) => !(r.team_id === ctx.team.id && r.user_id === row.user_id)).concat({ team_id: ctx.team.id, user_id: row.user_id, role: 'player' });
      const asked = joins.find((j) => j.user_id === row.user_id);
      if (asked && !profiles.some((p) => p.id === row.user_id)) profiles.push({ id: row.user_id, display_name: asked.display_name });
      return later(null);
    },
    async rejectMember(member) {
      online();
      allowed(rows.find((r) => r.id === member.id)?.team_id ?? 't1', 'access');
      rows = rows.filter((r) => !(r.id === member.id && r.status === 'pending'));
      return later(null);
    },
    async removeMember(member) {
      online();
      const teamId = rows.find((r) => r.id === member.id)?.team_id ?? 't1';
      const why = MG.checkRemove(myRoles(teamId), permsOf(teamId), list(teamId), member.userId);
      if (why) throw refuse(why, why);
      rows = rows.filter((r) => r.id !== member.id);
      return later(null);
    },
    async savePlayer(ctx, playerId, form) {
      online();
      allowed(ctx.team.id, 'squad');
      const problem = MG.checkPlayer(MG.draftOf(form), playerId, teamPlayers(ctx.team.id));
      if (problem) throw refuse(problem, problem);
      if (playerId == null) {
        const row = { id: `pn${++seq}`, ...MG.newPlayerRow(ctx.team.id, form) };
        players.push(row.is_active === false ? { ...row, leaves: [{ left: w.clock(), back: null }] } : row);
      }
      else {
        const row = players.find((p) => p.id === playerId);
        const was = row.is_active !== false;
        Object.assign(row, MG.playerColumns(form));
        // On leave (0070 players_left_cleanup): out of the call-ups and replies of the days to come.
        if (MG.leaving(was, row.is_active)) {
          row.leaves = [...(row.leaves ?? []), { left: w.clock(), back: null }];   // player_leaves (0071)
          w.playerLeft(playerId);
          const coming = toCome(ctx.team.id);
          for (let i = callups.length - 1; i >= 0; i -= 1) if (callups[i].player_id === playerId && coming.has(callups[i].day_id)) callups.splice(i, 1);
          w.setReplies(w.getReplies().filter((r) => !(r.player_id === playerId && coming.has(r.day_id))));
        } else if (!was && row.is_active) {
          w.playerLeft(playerId);
          row.leaves = (row.leaves ?? []).map((l) => (l.back == null ? { ...l, back: w.clock() } : l));
        }
      }
      return later(null);
    },
    /** player_upcoming_callups (0070): how many call-ups to come he would leave. */
    async upcomingCallups(ctx, playerId) {
      allowed(ctx.team.id, 'squad');
      const coming = toCome(ctx.team.id);
      return later(callups.filter((c) => c.player_id === playerId && coming.has(c.day_id)).length);
    },
    async inviteCode(ctx) { return later(codes[ctx.team.id] ?? teams.find((x) => x.id === ctx.team.id)?.invite_code ?? ''); },
    async regenerateInviteCode(ctx) {
      online();
      allowed(ctx.team.id, 'access');
      const letters = (ctx.team.name.replace(/[^A-Za-z]/g, '').toUpperCase() + 'XXX').slice(0, 3);
      codes[ctx.team.id] = `${letters}-${String(1000 + Math.floor(Math.random() * 9000))}`;
      return later(codes[ctx.team.id]);
    },
    async pendingPhotos(ctx) {
      return later(Object.fromEntries(Object.entries(pending).filter(([id]) => players.some((p) => p.id === id && p.team_id === ctx.team.id))));
    },
    async reviewPhoto(playerId, approve) {
      online();
      if (!pending[playerId]) throw refuse('nothing_pending');
      allowed(players.find((p) => p.id === playerId)?.team_id, 'squad');
      if (approve) players.find((p) => p.id === playerId).photo_path = pending[playerId];
      delete pending[playerId];
      return later(null);
    },

    // ---- Calendario, Convocatorias, Pasar lista ----
    async manageTeam(teamId) { return later(teamRules[teamId] ?? { maxCalledUp: 18, locale: 'es' }); },
    async rivals(ctx) {
      return later(rivals.filter((r) => r.team_id === ctx.team.id).map((r) => ({ id: r.id, name: r.name, ground: r.ground ?? '', address: r.ground_address ?? '', url: r.ground_url ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })));
    },
    async teamKits(ctx) { return later(kits.filter((k) => k.team_id === ctx.team.id).map(MD.kit)); },
    async manageDay(ctx, dayId) {
      const row = dayById(dayId);
      if (!row) return later(null);
      return later({ ...map.day(row, new Map(rivals.map((r) => [r.id, r])), ctx.team.timezone), rivalId: row.rival_id ?? null, leagueFixtureId: row.league_fixture_id ?? null });
    },
    async saveDay(ctx, form, maxCalledUp) {
      online();
      allowed(ctx.team.id, 'calendar');
      if (form.id) {
        Object.assign(dayById(form.id), MD.dayWrite(form, zone));
        return later(form.id);
      }
      seq += 1;
      const id = `new${seq}`;
      days.push(w.dayRow({ id, ...MD.dayInsert(form, ctx.team.id, zone) }));
      if (form.kind !== 'training') {
        const squad = players.filter((p) => p.team_id === ctx.team.id && p.is_active).map(map.player);
        for (const p of MD.defaultSquad(squad, maxCalledUp)) callups.push({ team_id: ctx.team.id, day_id: id, player_id: p });
      }
      return later(id);
    },
    async deleteDay(dayId) {
      online();
      allowed(dayById(dayId)?.team_id, 'delete_days');
      days.splice(days.findIndex((x) => x.id === dayId), 1);
      for (let i = callups.length - 1; i >= 0; i -= 1) if (callups[i].day_id === dayId) callups.splice(i, 1);
      w.setReplies(w.getReplies().filter((r) => r.day_id !== dayId));
      attendance = attendance.filter((a) => a.day_id !== dayId);
      return later(null);
    },
    async clearDayReplies(dayId) {
      online();
      allowed(dayById(dayId)?.team_id, 'calendar');
      const before = w.getReplies().length;
      w.setReplies(w.getReplies().filter((r) => r.day_id !== dayId));
      return later(before - w.getReplies().length);
    },
    async setCallup(ctx, dayId, ids, confirm) {
      online();
      allowed(ctx.team.id, 'callups');
      const max = teamRules[ctx.team.id]?.maxCalledUp ?? 18;
      if (dayById(dayId)?.kind !== 'training' && new Set(ids).size > max) throw refuse('callup_limit_reached');
      for (let i = callups.length - 1; i >= 0; i -= 1) if (callups[i].day_id === dayId) callups.splice(i, 1);
      for (const p of new Set(ids)) callups.push({ team_id: ctx.team.id, day_id: dayId, player_id: p });
      if (confirm) dayById(dayId).callup_confirmed = true;
      return later(null);
    },
    async setDayKit(dayId, kitId) {
      online();
      const row = dayById(dayId);
      const mine = permsOf(row?.team_id);
      if (!mine.has('callups') && !mine.has('calendar')) allowed(row?.team_id, 'callups');
      row.kit_id = kitId;
      return later(null);
    },
    async attendance(dayId) {
      return later(Object.fromEntries(attendance.filter((a) => a.day_id === dayId).map((a) => [a.player_id, { mark: MD.markOf(a), wrongKit: !!a.wrong_kit }])));
    },
    async setAttendance(ctx, dayId, playerId, mark) {
      online();
      allowed(ctx.team.id, 'attendance');
      const old = attendance.find((a) => a.day_id === dayId && a.player_id === playerId);
      attendance = attendance.filter((a) => a !== old);
      const row = MD.attendanceRow(ctx.team.id, dayId, playerId, mark);
      if (row) attendance.push({ wrong_kit: old?.wrong_kit ?? false, ...row });
      return later(null);
    },
    async setAttendanceMany(ctx, dayId, marks) {
      for (const [playerId, mark] of Object.entries(marks)) await this.setAttendance(ctx, dayId, playerId, mark);
    },
    async setWrongKit(dayId, playerId, wrongKit) {
      online();
      const row = attendance.find((a) => a.day_id === dayId && a.player_id === playerId && a.status !== 'absent');
      if (!row) throw refuse('no mark', 'not_allowed');
      allowed(row.team_id, 'attendance');
      row.wrong_kit = wrongKit;
      return later(null);
    },
    async canApplyFines(teamId) { return later(permsOf(teamId).has('fines_manage')); },
    /** Late without a warned «Tarde» and wrong kit, never twice (apply_day_fines): real fines in the money rows. */
    async applyDayFines(dayId) {
      online();
      const row = dayById(dayId);
      allowed(row?.team_id, 'fines_manage');
      return later(putDayFines(row.team_id, dayId, row.date));
    },
  };
}
