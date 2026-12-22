// The live backend: the same Supabase project, tables and RPCs as the Android app
// (android/app/src/main/java/com/clubapp/data/supabase/*). Every rule stays on the server (RLS, RPCs);
// this file only mirrors the calls. supabase-js is pinned and loaded as an ES module from jsDelivr.
import * as map from './logic/mapping.js';
import { myAccount } from './logic/money.js';
import { normaliseCode } from './logic/code.js';
import { linkableTeamIds } from './logic/join.js';
import { zoned } from './logic/time.js';
import * as ref from './logic/referee.js';
import * as votesLogic from './logic/votes.js';
import * as cards from './logic/cards.js';
import { BUCKET, SIGN_CHUNK } from './logic/crests.js';
import { openMatch, pachangaRefusal } from './logic/pachanga.js';
import { manageCalls } from './data-supabase-manage.js';
import { moneyCalls } from './data-supabase-money.js';
import * as manageDays from './logic/manage-days.js';

export const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};

/** A failed call, classified like BackendFailures.classify: network, not_signed_in, not_allowed or unknown. */
export class BackendError extends Error {
  constructor(kind, cause) {
    super(kind);
    this.kind = kind;
    this.code = cause?.code ?? null;
    this.detail = cause?.message ?? '';
  }
}

/** A refused redeem, by the RPCs' messages: an unknown / spent code, a used / expired / revoked handover, else as classify. */
export function redeemError(e) {
  if (e?.kind === 'network' || e?.kind === 'not_signed_in') return e;
  const text = `${e?.detail ?? ''}`.toLowerCase();
  for (const k of ['handover_used', 'handover_expired', 'handover_revoked']) if (text.includes(k)) return new BackendError(k, e);
  if (e?.code === 'P0002' || /invalid .*code/.test(text)) return new BackendError('unknown_code', e);
  return e;
}

/** A refused pachanga call: open_match_not_found / _closed / _is_organizer from the RPC's message, else as classify. */
export function pachangaError(e) {
  if (e?.kind === 'network' || e?.kind === 'not_signed_in') return e;
  const k = pachangaRefusal(e?.detail);
  return k ? new BackendError(k, e) : e;
}

export function classify(error) {
  const msg = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase();
  if (error instanceof TypeError || /failed to fetch|networkerror|load failed|network request failed/.test(msg)) return 'network';
  if (error?.status === 401 || error?.code === '28000' || /jwt|not authenticated/.test(msg)) return 'not_signed_in';
  if (error?.status === 403 || error?.code === '42501' || /permission denied|row-level security/.test(msg)) return 'not_allowed';
  return 'unknown';
}

const TEAM_COLS = 'id,name,club_colour,league,timezone,currency,invite_code,reminder_weekday,ground,ground_address,ground_url,club_id,category,crest_path';
const DAY_COLS = 'id,team_id,season_id,kind,date,starts_at,meet_at,place,place_address,place_url,kit_id,status,status_reason,notes,reply_by,home_away,rival_id,rival_name,matchday,goals_for,goals_against,callup_confirmed';
const PLAYER_COLS = 'id,team_id,name,nickname,shirt_number,position,line,injured,is_active,is_captain,is_staff';
const RIVAL_COLS = 'id,team_id,name,ground,ground_address,ground_url,crest_path';
const MEMBER_COLS = 'id,team_id,user_id,player_id,status';

export async function createSupabaseAdapter(config, { importer = (u) => import(u) } = {}) {
  const { createClient } = await importer(SUPABASE_JS);
  const sb = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  /** Runs a query builder / rpc and returns data, or throws a classified BackendError. */
  async function q(builder) {
    let res;
    try { res = await builder; } catch (e) { throw new BackendError(classify(e), e); }
    if (res.error) throw new BackendError(classify(res.error), res.error);
    return res.data;
  }
  // A row of league_report_line_authors (0069) or league_report_guest_authors (0067) as the fields ref.event reads.
  const authorFields = (x) => (!x ? {} : 'author' in x ? { author: x.author, author_name: x.name } : { guest_name: x.guest_name });
  /** Same, but an older project without the table / function gives [fallback] (Android's runCatching). */
  const soft = async (builder, fallback) => { try { return await q(builder); } catch (e) { if (e.kind === 'network') throw e; return fallback; } };

  const userOf = (u) => (u ? { id: u.id, name: u.user_metadata?.full_name || u.user_metadata?.name || u.email || '', email: u.email ?? '' } : null);

  // ---- Session ----

  async function frozenTeams() {
    const a = await soft(sb.rpc('my_frozen_spaces'), []);
    const b = await soft(sb.rpc('my_frozen_club_spaces'), []);
    const out = new Map();
    for (const r of [...(a ?? []), ...(b ?? [])]) if (r.entity_kind === 'team') out.set(r.entity_id, r.mode);
    return out;
  }

  const memberships = async (userId) => q(sb.from('team_members').select(MEMBER_COLS).eq('user_id', userId));

  function rememberPending(t) { store.set(`pending_team_${t.id}`, JSON.stringify({ name: t.name, colour: t.colour })); }
  function pendingTeam(teamId) {
    let saved = null;
    try { saved = JSON.parse(store.get(`pending_team_${teamId}`) ?? 'null'); } catch { /* ignore */ }
    return map.team({ id: teamId, name: saved?.name ?? '', club_colour: saved?.colour });
  }

  return {
    demo: false,
    // «Gestión» on the web (Miembros, Plantilla, Invitar): data-supabase-manage.js.
    ...manageCalls({ sb, q, soft }),
    // «Gestión» › Multas and Tesorería: data-supabase-money.js.
    ...moneyCalls({ sb, q, soft }),

    /**
     * Signed URLs of crests and league logos in the private `team-media` bucket (Storage policies decide who reads
     * each one, as Android's downloadAuthenticated). Returns [{ path, signedUrl }]; a path it may not read comes back
     * without a URL. Throws on a network failure (the cache asks again later).
     */
    async crestUrls(paths, seconds) {
      const out = [];
      for (let i = 0; i < paths.length; i += SIGN_CHUNK) {
        const chunk = paths.slice(i, i + SIGN_CHUNK);
        let res;
        try { res = await sb.storage.from(BUCKET).createSignedUrls(chunk, seconds); } catch (e) { throw new BackendError(classify(e), e); }
        if (res.error) {
          // Offline: ask again later. Anything else (not allowed, …): no image for these, initials meanwhile.
          if (classify(res.error) === 'network') throw new BackendError('network', res.error);
          for (const path of chunk) out.push({ path, signedUrl: null });
          continue;
        }
        for (const r of res.data ?? []) out.push({ path: r.path, signedUrl: r.error ? null : r.signedUrl ?? null });
      }
      return out;
    },

    async user() {
      const { data } = await sb.auth.getSession();
      return userOf(data?.session?.user);
    },
    onAuth(cb) { sb.auth.onAuthStateChange((_event, session) => cb(userOf(session?.user))); },

    async signIn(redirectTo) {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
      if (error) throw new BackendError('sign_in', error);
    },
    async signOut() {
      try { await sb.auth.signOut(); } catch { /* offline: the local session is cleared anyway */ }
    },

    /** minimum_age_confirmed() (0041), remembered on this device once true; a failed check lets the person in, like Android. */
    async ageConfirmed(userId) {
      if (store.get(`age_confirmed_${userId}`) === '1') return true;
      try {
        const ok = await q(sb.rpc('minimum_age_confirmed'));
        if (ok === true) store.set(`age_confirmed_${userId}`, '1');
        return ok !== false;
      } catch { return true; }
    },
    async confirmAge(userId) {
      await q(sb.rpc('confirm_minimum_age'));
      store.set(`age_confirmed_${userId}`, '1');
    },

    /** «Tus espacios»: my teams (active and pending), my referee leagues (the web's «Arbitraje») and whether I also have clubs or leagues (Android only). */
    async spaces(userId) {
      const frozen = await frozenTeams();
      const rows = (await memberships(userId)).filter((r) => map.memberStatus(r.status) && frozen.get(r.team_id) !== 'blocked');
      const activeIds = rows.filter((r) => r.status === 'active').map((r) => r.team_id);
      const teamRows = activeIds.length ? await q(sb.from('teams').select(TEAM_COLS).in('id', activeIds)) : [];
      const byId = new Map(teamRows.map((r) => [r.id, map.team(r)]));
      const teams = rows.map((r) => (r.status === 'active'
        ? (byId.get(r.team_id) && { team: byId.get(r.team_id), status: 'active', playerId: r.player_id, frozen: frozen.get(r.team_id) ?? null })
        : { team: pendingTeam(r.team_id), status: 'pending', playerId: null, frozen: null })).filter(Boolean);
      const [clubs, leagues, referee] = await Promise.all([
        soft(sb.rpc('my_clubs'), []), soft(sb.rpc('my_leagues'), []), soft(sb.rpc('my_referee_leagues'), []),
      ]);
      const otherSpaces = (clubs ?? []).length > 0 || (leagues ?? []).some((l) => l.manages);
      return { teams, otherSpaces, refereeLeagues: (referee ?? []).map(ref.league) };
    },

    /**
     * «Tengo un código», in Android's order (JoinTeamViewModel.setInput): team (team_by_invite), league team, helper,
     * referee, club coach, club staff, handover. Codes of different kinds never clash (gen_invite_code).
     */
    async lookupCode(raw) {
      const code = normaliseCode(raw);
      if (!code) return { kind: 'bad_format' };
      const first = async (fn) => { const rows = await soft(sb.rpc(fn, { p_code: code }), []); return Array.isArray(rows) ? rows[0] : rows; };
      const r = await first('team_by_invite');
      if (r) return { kind: 'team', code, team: { ...map.team({ id: r.id, name: r.name, club_colour: r.club_colour, league: r.league }), seasonName: r.season ?? '' } };
      const lt = await first('league_team_by_code');
      if (lt) return { kind: 'league_team', code, name: lt.name ?? '', leagueName: lt.league_name ?? '', season: lt.season ?? '', linked: lt.linked === true, colour: lt.club_colour };
      const h = await first('league_helper_by_code');
      if (h) return { kind: 'helper', code, leagueName: h.league_name ?? '', season: h.season ?? '' };
      const rf = await first('league_referee_by_code');
      if (rf) return { kind: 'referee', code, leagueName: rf.league_name ?? '', season: rf.season ?? '' };
      const co = await first('club_coach_by_code');
      if (co) return { kind: 'coach', code, teamId: co.team_id, clubName: co.club_name ?? '', category: co.category ?? '', colour: co.club_colour };
      const cl = await first('club_by_code');
      if (cl) return { kind: 'club', code, name: cl.name ?? '', colour: cl.club_colour };
      const ho = await first('handover_by_code');
      if (ho && (ho.kind === 'club_president' || ho.kind === 'league_organiser')) {
        return { kind: 'handover', code, role: ho.kind, name: ho.name ?? '', season: ho.season ?? '', colour: ho.colour, status: ho.status ?? 'revoked' };
      }
      return { kind: 'none', code };
    },

    /** The code redeemed with Android's RPC for its kind; [extra] is the league team claim form. */
    async redeem(found, extra = {}) {
      const call = async (fn, args = { p_code: found.code }) => {
        try { return await q(sb.rpc(fn, args)); } catch (e) { throw redeemError(e); }
      };
      switch (found.kind) {
        case 'coach': return { teamId: await call('join_club_coach') };
        case 'club': await call('join_club'); return {};
        case 'helper': await call('join_league_helper'); return {};
        case 'referee': await call('join_league_referee'); return {};
        case 'handover': { const rows = await call('claim_handover'); const row = Array.isArray(rows) ? rows[0] : rows; if (!row) throw new BackendError('unknown_code'); return { entityId: row.entity_id }; }
        case 'league_team': return {
          teamId: await call('claim_league_team', {
            p_code: found.code, p_contact_name: extra.contactName.trim(), p_contact_phone: extra.phone,
            p_team: extra.linkTeamId ?? null, p_new_team_name: extra.newTeamName?.trim() || null,
          }),
        };
        default: throw new BackendError('unknown');
      }
    },

    /**
     * Teams claim_league_team lets me link (is_full_admin: main admin, active, not blocked), with whether they have
     * days (0052 asks first). Never offers a team the RPC would refuse.
     */
    async myAdminTeams(userId) {
      const roles = await soft(sb.from('member_roles').select('team_id,role').eq('user_id', userId).eq('role', 'admin'), []);
      if (!(roles ?? []).length) return [];
      const active = linkableTeamIds({ roles: roles ?? [], memberships: await memberships(userId), frozen: await frozenTeams() });
      if (!active.length) return [];
      const rows = await q(sb.from('teams').select('id,name,club_colour').in('id', active));
      const out = [];
      for (const r of rows) {
        const days = await soft(sb.from('days').select('id').eq('team_id', r.id).limit(1), []);
        out.push({ id: r.id, name: r.name ?? '', colour: r.club_colour ?? null, hasDays: (days ?? []).length > 0 });
      }
      return out.sort((a, b) => a.name.localeCompare(b.name));
    },

    /** join_team(p_code, p_name, p_shirt_number): a pending request an admin approves. */
    async joinTeam(found, name, shirtNumber) {
      const args = { p_code: found.code };
      if (name.trim()) args.p_name = name.trim();
      if (shirtNumber != null) args.p_shirt_number = shirtNumber;
      try {
        await q(sb.rpc('join_team', args));
      } catch (e) {
        if (e.code === 'P0002' || /invalid invite code/i.test(e.detail)) throw new BackendError('unknown_code', e);
        throw e;
      }
      rememberPending(found.team);
    },

    /** Cancel a pending request: leave_team(p_team) only while the membership is still pending. */
    async cancelRequest(userId, teamId) {
      const mine = (await memberships(userId)).find((r) => r.team_id === teamId);
      if (!mine || mine.status !== 'pending') return;
      await q(sb.rpc('leave_team', { p_team: teamId }));
      store.del(`pending_team_${teamId}`);
    },

    // ---- One team ----

    /** The team as the session snapshot loads it: team, active season, my player, kits and whether it is paused. */
    async teamContext(userId, teamId) {
      const frozen = await frozenTeams();
      const mine = (await q(sb.from('team_members').select(MEMBER_COLS).eq('user_id', userId).eq('team_id', teamId)))[0];
      if (!mine || mine.status !== 'active' || frozen.get(teamId) === 'blocked') return null;
      const [teamRow] = await q(sb.from('teams').select(TEAM_COLS).eq('id', teamId));
      if (!teamRow) return null;
      const seasons = await q(sb.from('seasons').select('id,team_id,name,is_active').eq('team_id', teamId));
      const kits = await q(sb.from('kits').select('id,team_id,name').eq('team_id', teamId));
      const season = map.activeSeason(seasons);
      // On leave (0070): he keeps his account and history, but nothing to come asks him anything.
      const me = mine.player_id ? (await q(sb.from('players').select('id,is_active').eq('id', mine.player_id)))[0] : null;
      return {
        team: map.team(teamRow, season?.name ?? ''),
        seasonId: season?.id ?? null,
        playerId: mine.player_id ?? null,
        onLeave: me?.is_active === false,
        frozen: frozen.get(teamId) ?? null,
        kits: new Map(kits.map((k) => [k.id, k.name])),
      };
    },

    /** The season's days with my replies and my call-ups (SupabaseClubData.days + playerReplies + playerCallups). */
    async days(ctx) {
      const teamId = ctx.team.id;
      const rows = await q(sb.from('days').select(DAY_COLS).eq('team_id', teamId).order('date', { ascending: true }));
      const rivals = await q(sb.from('rivals').select(RIVAL_COLS).eq('team_id', teamId));
      const days = map.days(rows, rivals, ctx.seasonId, ctx.team.timezone);
      let replies = {}, calledUp = new Set();
      if (ctx.playerId) {
        replies = map.playerReplies(await q(sb.from('day_replies').select('team_id,day_id,player_id,reply,arrival_time,reason,on_time').eq('player_id', ctx.playerId)), ctx.playerId);
        calledUp = new Set((await q(sb.from('callups').select('team_id,day_id,player_id').eq('player_id', ctx.playerId))).map((c) => c.day_id));
      }
      return { days, replies, calledUp };
    },

    /** One day with its call-up, everybody's replies and the squad (observeDay + observeCallup). */
    async dayDetail(ctx, dayId) {
      const [row] = await q(sb.from('days').select(DAY_COLS).eq('id', dayId));
      if (!row) return null;
      const rivals = row.rival_id ? await q(sb.from('rivals').select(RIVAL_COLS).eq('id', row.rival_id)) : [];
      const day = map.day(row, new Map(rivals.map((r) => [r.id, r])), ctx.team.timezone);
      const callups = await q(sb.from('callups').select('day_id,player_id').eq('day_id', dayId));
      const replies = await q(sb.from('day_replies').select('day_id,player_id,reply,arrival_time,reason,on_time').eq('day_id', dayId));
      const players = (await q(sb.from('players').select(PLAYER_COLS).eq('team_id', ctx.team.id))).map(map.player);
      return { day, callupIds: callups.map((c) => c.player_id), replies: map.dayReplies(replies), players };
    },

    /** Upsert into day_replies with the day's own team; the day_replies_stamp trigger sets replied_at and on_time. */
    async reply(teamId, dayId, playerId, row) {
      await q(sb.from('day_replies').upsert({ team_id: teamId, day_id: dayId, player_id: playerId, ...row }, { onConflict: 'day_id,player_id' }));
    },

    async players(ctx) {
      return (await q(sb.from('players').select(PLAYER_COLS).eq('team_id', ctx.team.id))).map(map.player);
    },

    async standings(ctx) {
      return map.standings(await q(sb.from('standings').select('*').eq('team_id', ctx.team.id)), ctx.seasonId);
    },

    /** «Mis pagos»: account_items of my player in this team, plus player_credit (0025). */
    async myAccount(ctx) {
      if (!ctx.playerId) return myAccount([], null, ctx.seasonId);
      const rows = await q(sb.from('account_items').select('*').eq('team_id', ctx.team.id).eq('player_id', ctx.playerId));
      const credit = await soft(sb.from('player_credit').select('player_id,credit').eq('player_id', ctx.playerId), []);
      return myAccount(rows, ctx.playerId, ctx.seasonId, credit?.[0]?.credit ?? 0);
    },

    // ---- Across my teams (SupabasePersonal) ----

    async agenda(userId) {
      const frozen = await frozenTeams();
      const mine = (await memberships(userId)).filter((m) => m.status === 'active' && frozen.get(m.team_id) !== 'blocked');
      if (!mine.length) return [];
      const ids = mine.map((m) => m.team_id);
      const teams = new Map((await q(sb.from('teams').select(TEAM_COLS).in('id', ids))).map((r) => [r.id, map.team(r)]));
      const from = zoned(new Date(Date.now() - 86400000), 'UTC').date; // a day back; each team's own today below
      const rows = await q(sb.from('days').select(DAY_COLS).in('team_id', ids).gte('date', from));
      const rivals = await q(sb.from('rivals').select(RIVAL_COLS).in('team_id', ids));
      // On leave (0070): that team has nothing for me to answer.
      const linked = mine.map((m) => m.player_id).filter(Boolean);
      const away = new Set(linked.length ? (await q(sb.from('players').select('id').in('id', linked).eq('is_active', false))).map((p) => p.id) : []);
      const players = linked.filter((id) => !away.has(id));
      const dayIds = rows.map((d) => d.id);
      const callups = players.length && dayIds.length ? await q(sb.from('callups').select('team_id,day_id,player_id').in('player_id', players).in('day_id', dayIds)) : [];
      const replies = players.length && dayIds.length ? await q(sb.from('day_replies').select('team_id,day_id,player_id,reply,arrival_time,reason,on_time').in('player_id', players).in('day_id', dayIds)) : [];
      return mine.filter((m) => teams.has(m.team_id)).map((m) => {
        const team = teams.get(m.team_id);
        const today = zoned(new Date(), team.timezone).date;
        return {
          team,
          playerId: away.has(m.player_id) ? null : m.player_id ?? null,
          frozen: frozen.get(m.team_id) ?? null,
          days: map.days(rows.filter((d) => d.team_id === m.team_id), rivals.filter((r) => r.team_id === m.team_id), null, team.timezone).filter((d) => d.date >= today),
          calledUp: new Set(callups.filter((c) => c.team_id === m.team_id && c.player_id === m.player_id).map((c) => c.day_id)),
          replies: m.player_id ? map.playerReplies(replies.filter((r) => r.team_id === m.team_id), m.player_id) : {},
        };
      });
    },

    async myNumbers(userId) {
      const mine = (await memberships(userId)).filter((m) => m.status === 'active' && m.player_id);
      if (!mine.length) return [];
      const ids = mine.map((m) => m.team_id), players = mine.map((m) => m.player_id);
      const teams = new Map((await q(sb.from('teams').select(TEAM_COLS).in('id', ids))).map((r) => [r.id, map.team(r)]));
      const seasons = await q(sb.from('seasons').select('id,team_id,name,is_active').in('team_id', ids));
      const stats = await q(sb.from('player_stats').select('*').in('team_id', ids).in('player_id', players));
      const keepers = await q(sb.from('keeper_stats').select('*').in('team_id', ids).in('player_id', players));
      return mine.filter((m) => teams.has(m.team_id)).map((m) => {
        const season = map.activeSeason(seasons.filter((s) => s.team_id === m.team_id))?.id ?? null;
        return { team: teams.get(m.team_id), playerId: m.player_id, seasonId: season, totals: map.myTeamNumbers(stats.filter((s) => s.team_id === m.team_id), keepers.filter((k) => k.team_id === m.team_id), m.player_id, season) };
      });
    },

    // ---- Refereeing (SupabaseLeagueReferees, 0043–0056): every write is an RPC with its own checks ----

    // League logos come from my_league_brands (0049), best effort as SupabaseLeagueReferees does.
    async refereeLeagues() {
      const [rows, brands] = await Promise.all([q(sb.rpc('my_referee_leagues')), soft(sb.rpc('my_league_brands'), [])]);
      return ref.withLogos(rows.map(ref.league), brands);
    },
    async refereeFixtures() {
      const [rows, brands] = await Promise.all([q(sb.rpc('my_referee_fixtures')), soft(sb.rpc('my_league_brands'), [])]);
      return ref.withLogos(rows.map(ref.fixture), brands);
    },

    /** One fixture's report: head (+ periods 0048 and rules 0056, best effort), lines, both rosters and the official MVP. */
    async report(fixtureId) {
      const p = { p_fixture: fixtureId };
      const [head, periods, rules, events, roster, mvps, authors] = await Promise.all([
        q(sb.rpc('league_report', p)), soft(sb.rpc('league_report_periods', p), []), soft(sb.rpc('league_report_rules', p), []),
        q(sb.rpc('league_report_events_list', p)), q(sb.rpc('referee_fixture_roster', p)), soft(sb.rpc('league_report_mvps', p), []),
        // 0069: who wrote each line (guest, referee, organiser); a server without it falls back to 0067's guest authors.
        soft(sb.rpc('league_report_line_authors', p), null).then((rows) => rows ?? soft(sb.rpc('league_report_guest_authors', p), [])),
      ]);
      if (!head?.[0]) return null;
      const byId = new Map((authors ?? []).filter((x) => x?.event_id).map((x) => [x.event_id, x]));
      return {
        report: ref.report(head[0], periods?.[0] ?? null, rules?.[0] ?? null),
        events: (events ?? []).map((row) => ref.event({ ...row, ...authorFields(byId.get(row.event_id)) })).filter(Boolean)
          .map((e) => (e.author?.kind === 'guest' ? { ...e, guestName: e.author.name } : e)),
        roster: (roster ?? []).map(ref.person),
        mvp: mvps?.[0] ? ref.mvp(mvps[0]) : null,
      };
    },
    async setReportPhase(fixtureId, step) { await q(sb.rpc('set_league_report_period', { p_fixture: fixtureId, p_phase: step.phase, p_period: step.period })); },
    async addReportEvent(fixtureId, draft) { return q(sb.rpc('add_league_report_event', { p_fixture: fixtureId, ...ref.eventParams(draft) })); },
    async updateReportEvent(eventId, draft) { await q(sb.rpc('update_league_report_event', { p_event: eventId, ...ref.eventParams(draft) })); },
    async deleteReportEvent(eventId) { await q(sb.rpc('delete_league_report_event', { p_event: eventId })); },
    async setReportMvp(fixtureId, person) { await q(sb.rpc('set_league_report_mvp', { p_fixture: fixtureId, p_kind: person?.kind ?? null, p_person: person?.id ?? null })); },
    /** A guest («invitado») for one side, up to the league's max_guests (refusals: «limit: guests per team», «invalid guest»). */
    async addGuest(fixtureId, side, name, number) {
      return q(sb.rpc('add_league_match_guest', { p_fixture: fixtureId, p_side: side, p_name: name, p_shirt_number: number ?? null }));
    },
    /** Removes a guest; his own lines go with him, as an assist he is just taken off (0043 cascades). */
    async deleteGuest(guestId) { await q(sb.rpc('delete_league_match_guest', { p_guest: guestId })); },

    // ---- Tarjetas y sanciones (0059): reads only on the web; every rule is in the RPCs ----

    /**
     * The team's «Tarjetas»: its shared league (my_leagues) when linked, else its own league matches of the season.
     * Before 0059 runs on the project the functions are missing: an empty board, no error (like Android).
     */
    async cardBoard({ teamId, seasonId = null }) {
      const scope = cards.cardScope(await soft(sb.rpc('my_leagues'), []), teamId, seasonId);
      const [rules, players, sanctions] = await Promise.all([
        soft(sb.rpc('card_rules_for', cards.scopeParams(scope, false)), []),
        soft(sb.rpc('card_players', cards.scopeParams(scope)), []),
        soft(sb.rpc('card_sanctions', cards.scopeParams(scope)), []),
      ]);
      return cards.board(scope, rules, players, sanctions);
    },
    /** Who is sanctioned for this fixture (the referee acta's flags); best effort: any failure flags nobody. */
    async fixtureSanctioned(fixtureId) {
      try { return ((await q(sb.rpc('fixture_sanctioned', { p_fixture: fixtureId }))) ?? []).map(cards.fixtureSanction).filter(Boolean); } catch { return []; }
    },

    // ---- Votaciones (0057): team and club votes, the league's secret votes and availability polls ----

    /** votes_for('team', id): the team's votes and its club's votes for it; a project without 0057 gives none. */
    async votes(ctx) {
      const rows = await soft(sb.rpc('votes_for', { p_kind: 'team', p_id: ctx.team.id }), []);
      return (rows ?? []).map((r) => votesLogic.vote(r, ctx.team.timezone));
    },
    /** 0-based choice, changed until it closes (refusals: «vote_closed», «not allowed: vote», «invalid vote»). */
    async castVote(voteId, choice) { await q(sb.rpc('cast_vote', { p_vote: voteId, p_choice: choice })); },
    /** Who voted what; only for whoever sees names (the creator and the directiva), the RPC refuses anybody else. */
    async voteVoters(voteId) { return q(sb.rpc('vote_voters', { p_vote: voteId })); },
    /** my_league_asks() of this app team: league votes and polls of the league teams I speak for. */
    async leagueAsks(ctx) {
      const rows = await soft(sb.rpc('my_league_asks'), []);
      return (rows ?? []).filter((r) => r.team_id === ctx.team.id).map((r) => votesLogic.ask(r, ctx.team.timezone));
    },
    /** Secret and final (refusals: «already_voted», «vote_closed»). */
    async castLeagueVote(voteId, leagueTeamId, choice) {
      await q(sb.rpc('cast_league_vote', { p_vote: voteId, p_league_team: leagueTeamId, p_choice: choice }));
    },
    /** Puede / No puede + note (≤ 140), changed while open (refusal: «poll_closed»). */
    async answerPoll(pollId, leagueTeamId, canPlay, note) {
      await q(sb.rpc('answer_league_poll', { p_poll: pollId, p_league_team: leagueTeamId, p_can_play: canPlay, p_note: note ?? '' }));
    },

    // ---- Pachangas (0060): open friendlies opened from a WhatsApp link; every rule is in the RPCs ----

    /** The match of a link, as its viewer sees it; null = not found or cancelled. */
    async openMatchByCode(code) {
      try { return openMatch(await q(sb.rpc('open_match_by_code', { p_code: code }))); } catch (e) { throw pachangaError(e); }
    },
    /** «Solicitar plaza»: a pending request; returns the match again. */
    async requestOpenMatch(code) {
      try { return openMatch(await q(sb.rpc('request_open_match', { p_code: code }))); } catch (e) { throw pachangaError(e); }
    },
    /** «Retirar solicitud» / «Ya no puedo ir»: out (an accepted player is replaced by the first reserve). */
    async leaveOpenMatch(matchId) {
      try { return openMatch(await q(sb.rpc('leave_open_match', { p_match: matchId }))); } catch (e) { throw pachangaError(e); }
    },

    // ---- Management: days, call-ups and attendance (SupabaseManagement / SupabaseClubData / SupabaseKits) ----
    // The web only hides what I can't do; RLS, days_guard, callups_limit and entity_frozen have the last word.

    /** my_permissions(p_team) (0013): the role presets plus my member_permissions rows, as the server computes them. */
    async myPermissions(teamId) { return (await q(sb.rpc('my_permissions', { p_team: teamId }))) ?? []; },

    /** What the management screens need of the team besides teamContext: the call-up maximum and its language. */
    async manageTeam(teamId) {
      const [row] = await q(sb.from('teams').select('id,max_called_up,default_locale').eq('id', teamId));
      return { maxCalledUp: row?.max_called_up ?? 18, locale: row?.default_locale ?? 'es' };
    },
    /** The team's rivals by name (RowMapping.rivals). */
    async rivals(ctx) {
      const rows = await q(sb.from('rivals').select(RIVAL_COLS).eq('team_id', ctx.team.id));
      return rows.map((r) => ({ id: r.id, name: r.name ?? '', ground: r.ground ?? '', address: r.ground_address ?? '', url: r.ground_url ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
    },
    /** Every kit with its colours (RowMapping.fullKit), for the match kit and the call-up message. */
    async teamKits(ctx) {
      return (await q(sb.from('kits').select('id,team_id,name,shirt_colour,shorts_colour,socks_colour,player_id,keepers').eq('team_id', ctx.team.id))).map(manageDays.kit);
    },
    /** One day as the form edits it: the mapped day plus its rival id and its shared league fixture (0039). */
    async manageDay(ctx, dayId) {
      const [row] = await q(sb.from('days').select(`${DAY_COLS},league_fixture_id`).eq('id', dayId));
      if (!row) return null;
      const rivals = row.rival_id ? await q(sb.from('rivals').select(RIVAL_COLS).eq('id', row.rival_id)) : [];
      return { ...map.day(row, new Map(rivals.map((r) => [r.id, r])), ctx.team.timezone), rivalId: row.rival_id ?? null, leagueFixtureId: row.league_fixture_id ?? null };
    },
    /**
     * DayAdmin.saveDay: an update (never the status, score, call-up or kit) or an insert; a new match starts with the
     * default call-up (CallupDefaults.defaultSquad of the active squad, up to max_called_up). Returns the day id.
     */
    async saveDay(ctx, form, maxCalledUp) {
      const zone = ctx.team.timezone;
      if (form.id) {
        const rows = await q(sb.from('days').update(manageDays.dayWrite(form, zone)).eq('id', form.id).select('id'));
        if (!rows?.length) throw new BackendError('not_allowed');
        return form.id;
      }
      const [created] = await q(sb.from('days').insert(manageDays.dayInsert(form, ctx.team.id, zone)).select('id'));
      if (!created) throw new BackendError('not_allowed');
      if (form.kind !== 'training') {
        const squad = (await q(sb.from('players').select(PLAYER_COLS).eq('team_id', ctx.team.id).eq('is_active', true))).map(map.player);
        const ids = manageDays.defaultSquad(squad, maxCalledUp);
        if (ids.length) await q(sb.from('callups').insert(ids.map((p) => ({ team_id: ctx.team.id, day_id: created.id, player_id: p }))));
      }
      return created.id;
    },
    async deleteDay(dayId) {
      const rows = await q(sb.from('days').delete().eq('id', dayId).select('id'));
      if (!rows?.length) throw new BackendError('not_allowed');
    },
    /** clear_day_replies (0020): checks 'calendar' and sends no «Baja» push; returns how many went. */
    async clearDayReplies(dayId) { return q(sb.rpc('clear_day_replies', { p_day: dayId })); },
    /** setCallup / confirmCallup: who leaves first, then who comes in; [confirm] closes it (days.callup_confirmed). */
    async setCallup(ctx, dayId, ids, confirm) {
      const current = (await q(sb.from('callups').select('day_id,player_id').eq('day_id', dayId))).map((c) => c.player_id);
      const { removed, added } = manageDays.callupChange(current, ids);
      if (removed.length) await q(sb.from('callups').delete().eq('day_id', dayId).in('player_id', removed));
      if (added.length) await q(sb.from('callups').insert(added.map((p) => ({ team_id: ctx.team.id, day_id: dayId, player_id: p }))));
      if (confirm) {
        const rows = await q(sb.from('days').update({ callup_confirmed: true }).eq('id', dayId).select('id'));
        if (!rows?.length) throw new BackendError('not_allowed');
      }
    },
    /** days.kit_id ('callups' or 'calendar', days_guard). */
    async setDayKit(dayId, kitId) {
      const rows = await q(sb.from('days').update({ kit_id: kitId }).eq('id', dayId).select('id'));
      if (!rows?.length) throw new BackendError('not_allowed');
    },
    /** The day's marks { playerId: { mark, wrongKit } }. */
    async attendance(dayId) {
      const rows = await q(sb.from('attendance').select('day_id,player_id,status,justified,wrong_kit').eq('day_id', dayId));
      return Object.fromEntries(rows.filter((r) => manageDays.markOf(r)).map((r) => [r.player_id, { mark: manageDays.markOf(r), wrongKit: !!r.wrong_kit }]));
    },
    /** One mark (null = cleared), as SupabaseManagement.setAttendance. */
    async setAttendance(ctx, dayId, playerId, mark) {
      const row = manageDays.attendanceRow(ctx.team.id, dayId, playerId, mark);
      if (!row) await q(sb.from('attendance').delete().eq('day_id', dayId).eq('player_id', playerId));
      else await q(sb.from('attendance').upsert(row, { onConflict: 'day_id,player_id' }));
    },
    /** Several marks at once («Marcar al resto presentes», «Pasar lista según avisos»). */
    async setAttendanceMany(ctx, dayId, marks) {
      const rows = Object.entries(marks).map(([playerId, mark]) => manageDays.attendanceRow(ctx.team.id, dayId, playerId, mark)).filter(Boolean);
      const came = rows.filter((r) => r.status !== 'absent'), absent = rows.filter((r) => r.status === 'absent');
      if (came.length) await q(sb.from('attendance').upsert(came, { onConflict: 'day_id,player_id' }));
      if (absent.length) await q(sb.from('attendance').upsert(absent, { onConflict: 'day_id,player_id' }));
    },
    /** «Sin equipación» of someone who came (never an absence). */
    async setWrongKit(dayId, playerId, wrongKit) {
      const rows = await q(sb.from('attendance').update({ wrong_kit: wrongKit }).eq('day_id', dayId).eq('player_id', playerId).neq('status', 'absent').select('player_id'));
      if (!rows?.length) throw new BackendError('not_allowed');
    },
    /** What apply_day_fines itself checks: can_do(team, {fines_manage}, 'fines'). */
    async canApplyFines(teamId) { return (await soft(sb.rpc('can_do', { p_team: teamId, p_perms: ['fines_manage'], p_feature: 'fines' }), false)) === true; },
    /** apply_day_fines(p_day): late without warning and wrong kit, never twice; how many it put. */
    async applyDayFines(dayId) { return (await q(sb.rpc('apply_day_fines', { p_day: dayId }))) ?? 0; },

    // ---- Account ----

    /**
     * «Borrar mi cuenta» (SupabaseAccount.deleteMyAccount): the Edge Function delete-account first (it also removes the
     * Storage files); 409 = last admin; anything else → delete_my_account() directly, which applies the same rules.
     * In a browser a function without CORS headers fails before sending: that is treated as "not deployed" too.
     */
    async deleteAccount(userId) {
      const { data } = await sb.auth.getSession();
      const token = data?.session?.access_token;
      if (!token) throw new BackendError('failed');
      let answer = { kind: 'try_rpc' };
      try {
        const res = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/functions/v1/delete-account`, {
          method: 'POST',
          headers: { apikey: config.supabaseAnonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: '{}',
        });
        answer = map.deletionAnswer(res.status, await res.text());
      } catch { /* CORS or not reachable: try the RPC */ }
      if (answer.kind === 'last_admin') throw Object.assign(new BackendError('last_admin'), { teams: answer.teams });
      if (answer.kind === 'try_rpc') {
        const { error } = await sb.rpc('delete_my_account');
        if (error) {
          const refusal = map.deletionRefusal(`${error.message} ${error.details ?? ''}`);
          throw Object.assign(new BackendError(refusal.kind), { teams: refusal.teams ?? '' });
        }
      }
      store.del(`age_confirmed_${userId}`);
      await sb.auth.signOut().catch(() => {});
    },
  };
}

/**
 * The public league page (`?liga=<CODE>`): `public_league(p_code)` with the anon key and no session. The raw jsonb or
 * null (unknown / turned off link); a failure throws a classified BackendError.
 */
export const fetchPublicLeague = (config, code, fetcher) => rpcAnon(config, 'public_league', { p_code: code }, fetcher);

/**
 * The guest referee's page (`?arbitro=<CODE>`, 0067), anon key and no session: the preview, the entry with the code
 * and the report through the guest_referee_* wrappers (the same rules and errors as the main referee's functions).
 * Raw jsonb out (mapped in logic/guest-referee.js); the session token goes with every call.
 */
export function createGuestRefereeApi(config, fetcher) {
  const call = (fn, body) => rpcAnon(config, fn, body, fetcher);
  const tk = (token) => ({ p_token: token });
  return {
    demo: false,
    preview: (code) => call('guest_referee_preview', { p_link: code }),
    enter: (code, pin, name) => call('guest_referee_enter', { p_link: code, p_pin: pin, p_name: name }),
    sheet: (token) => call('guest_referee_sheet', tk(token)),
    setPeriod: (token, step) => call('guest_referee_set_period', { ...tk(token), p_phase: step.phase, p_period: step.period ?? null }),
    addEvent: (token, draft) => call('guest_referee_add_event', { ...tk(token), ...ref.eventParams(draft) }),
    updateEvent: (token, eventId, draft) => call('guest_referee_update_event', { ...tk(token), p_event: eventId, ...ref.eventParams(draft) }),
    deleteEvent: (token, eventId) => call('guest_referee_delete_event', { ...tk(token), p_event: eventId }),
    addGuest: (token, side, name, number) => call('guest_referee_add_guest', { ...tk(token), p_side: side, p_name: name, p_shirt_number: number ?? null }),
    deleteGuest: (token, guestId) => call('guest_referee_delete_guest', { ...tk(token), p_guest: guestId }),
    setMvp: (token, person) => call('guest_referee_set_mvp', { ...tk(token), p_kind: person?.kind ?? null, p_person: person?.id ?? null }),
    setPenalties: (token, home, away) => call('guest_referee_set_penalties', { ...tk(token), p_home: home, p_away: away }),
  };
}

/**
 * One RPC with the anon key and no session, as a plain PostgREST call (no supabase-js, no auth: pages opened from
 * WhatsApp open fast, signed in or not). The raw JSON or null (an empty answer, a void function); a failure throws a
 * classified BackendError whose detail is the RPC's message.
 */
export async function rpcAnon(config, fn, body, fetcher = (...a) => fetch(...a)) {
  let res;
  try {
    res = await fetcher(`${String(config.supabaseUrl).replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: config.supabaseAnonKey, Authorization: `Bearer ${config.supabaseAnonKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch (e) { throw new BackendError('network', e); }
  if (!res.ok) {
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    throw new BackendError(classify({ status: res.status, ...(body ?? {}) }), body);
  }
  const text = await res.text();
  if (!text.trim()) return null;
  try { return JSON.parse(text); } catch (e) { throw new BackendError('unknown', e); }
}
