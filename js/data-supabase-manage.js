// «Gestión» (batch A: Miembros, Plantilla, Invitar) against the live project: the same tables and RPCs as Android's
// SupabaseAdmin (members, approve_member, regenerate_invite_code) and SupabaseClubData (players, review_player_photo).
// The server decides (RLS, 0013 has_perm); a write RLS silently skipped (no row back) is a refusal, like orRefused().
import * as MG from './logic/manage.js';
import { BUCKET } from './logic/crests.js';

const MEMBER_COLS = 'id,team_id,user_id,player_id,status,created_at';
const ROSTER_COLS = 'id,team_id,name,nickname,shirt_number,position,line,injured,is_active,is_captain,is_staff,photo_path';

/** A refused write → { kind } the screens explain (WriteRefusals.manage / admin), else the classified error. */
export function manageError(e) {
  if (e?.kind === 'network' || e?.kind === 'not_signed_in') return e;
  const text = `${e?.detail ?? ''}`.toLowerCase();
  const as = (kind) => Object.assign(new Error(kind), { kind, code: e?.code ?? null, detail: e?.detail ?? '' });
  if (e?.code === '23505' && text.includes('players_active_number')) return as('shirt_taken');
  if (text.includes('last_admin') || text.includes('keep_one_admin') || text.includes('at least one admin')) return as('last_admin');
  if (e?.kind === 'not_allowed' || e?.code === '42501') return as('not_allowed');
  return e;
}

/** The «Gestión» calls, mixed into the Supabase adapter ([q] / [soft] are its query runners). */
export function manageCalls({ sb, q, soft }) {
  const write = async (builder) => { try { return await q(builder); } catch (e) { throw manageError(e); } };
  /** No row back = RLS let nothing through (Android's orRefused). */
  const refusedIfEmpty = (rows) => { if (!rows?.length) throw Object.assign(new Error('not_allowed'), { kind: 'not_allowed' }); return rows; };

  async function roster(teamId) {
    return (await q(sb.from('players').select(ROSTER_COLS).eq('team_id', teamId))).map(MG.squadPlayer);
  }

  return {
    /**
     * My roles in the team (member_roles), for the rules my_permissions does not answer: only the main admin opens or
     * removes an admin. What I may do comes from my_permissions (data-supabase.js myPermissions, logic/perms.js).
     */
    async myRoles(ctx, userId) {
      const rows = await q(sb.from('member_roles').select('role').eq('team_id', ctx.team.id).eq('user_id', userId));
      return MG.sortRoles(rows.map((r) => r.role));
    },

    /** Members as SupabaseAdmin.members: rows, roles, profiles, everybody's permissions ('access'), join details (0014). */
    async manageMembers(ctx, userId) {
      const teamId = ctx.team.id;
      const rows = await q(sb.from('team_members').select(MEMBER_COLS).eq('team_id', teamId));
      const roles = await q(sb.from('member_roles').select('team_id,user_id,role').eq('team_id', teamId));
      const ids = rows.map((r) => r.user_id);
      const profiles = ids.length ? await q(sb.from('profiles').select('id,display_name').in('id', ids)) : [];
      const perms = await soft(sb.from('member_permissions').select('team_id,user_id,perm,granted').eq('team_id', teamId), []);
      const joins = await soft(sb.from('member_join_details').select('team_id,user_id,display_name,shirt_number').eq('team_id', teamId), []);
      return MG.members({ rows, roles, profiles, perms: perms ?? [], joins: joins ?? [], me: userId });
    },

    /** Every squad record (players, staff, de baja) with the roster columns. */
    async roster(ctx) { return roster(ctx.team.id); },

    /**
     * Approves a request as «Jugador» (SupabaseAdmin.saveMember): a new record is inserted first, then
     * approve_member(member, player, '{player}'). [plan] comes from MG.checkApproval.
     */
    async approveMember(ctx, member, plan) {
      let playerId = plan.playerId ?? null;
      if (plan.create) {
        const [row] = refusedIfEmpty(await write(sb.from('players').insert(MG.approvalPlayerRow(ctx.team.id, plan.create.name, plan.create.number)).select('id')));
        playerId = row.id;
      }
      await write(sb.rpc('approve_member', { p_member_id: member.id, p_player_id: playerId, p_roles: ['player'] }));
    },

    /** Rejects a pending request: its team_members row goes (only while pending). */
    async rejectMember(member) {
      refusedIfEmpty(await write(sb.from('team_members').delete().eq('id', member.id).eq('status', 'pending').select('id')));
    },

    /** Takes a member out of the team (keep_one_admin and RLS have the last word); the player record stays. */
    async removeMember(member) {
      refusedIfEmpty(await write(sb.from('team_members').delete().eq('id', member.id).select('id')));
    },

    /** Adds ([playerId] null) or edits a squad record with the web form's columns. */
    async savePlayer(ctx, playerId, form) {
      if (playerId == null) {
        refusedIfEmpty(await write(sb.from('players').insert(MG.newPlayerRow(ctx.team.id, form)).select('id')));
      } else {
        refusedIfEmpty(await write(sb.from('players').update(MG.playerColumns(form)).eq('id', playerId).eq('team_id', ctx.team.id).select('id')));
      }
    },

    /** player_upcoming_callups (0070): 'squad' only; the server counts the days to come in the team's time. */
    async upcomingCallups(ctx, playerId) {
      return q(sb.rpc('player_upcoming_callups', { p_player: playerId }));
    },

    /** The team's invite code as stored now. */
    async inviteCode(ctx) {
      const [row] = await q(sb.from('teams').select('invite_code').eq('id', ctx.team.id));
      return row?.invite_code ?? '';
    },

    /** regenerate_invite_code(team): the old code and its links stop working. */
    async regenerateInviteCode(ctx) {
      return write(sb.rpc('regenerate_invite_code', { p_team: ctx.team.id }));
    },

    /** `player_photo_pending` (0035): RLS gives every one to 'squad'. { playerId: path }. */
    async pendingPhotos(ctx) {
      const rows = await soft(sb.from('player_photo_pending').select('player_id,path').eq('team_id', ctx.team.id), []);
      return Object.fromEntries((rows ?? []).map((r) => [r.player_id, r.path]));
    },

    /** review_player_photo: approve (goes live) or reject; the file it returns is removed quietly. */
    async reviewPhoto(playerId, approve) {
      const gone = await write(sb.rpc('review_player_photo', { p_player: playerId, p_approve: approve }));
      if (typeof gone === 'string' && gone) { try { await sb.storage.from(BUCKET).remove([gone]); } catch { /* only space */ } }
    },
  };
}
