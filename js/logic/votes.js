// «Votaciones» (team and club votes) and the league's asks (secret league votes, «Consulta de disponibilidad»), as
// supabase/migrations/0057_votes.sql returns them. Pure rules only: what to show and in which order. Every rule that
// matters (who votes, when the counts are visible, one final league vote per team) stays on the server.
import { localStamp } from './time.js';

/** votes_for() row → the vote the screens use (closesAt as the team's local 'YYYY-MM-DDTHH:MM:SS'). */
export function vote(row, timeZone) {
  return {
    id: row.id, clubId: row.club_id ?? null, teamId: row.team_id ?? null, teamName: row.team_name ?? '',
    audience: row.audience, question: row.question ?? '', options: [...(row.options ?? [])],
    closesAt: localStamp(row.closes_at, timeZone), isOpen: row.is_open === true,
    minParticipation: row.min_participation ?? null, createdBy: row.created_by ?? null, creatorName: row.creator_name ?? '',
    canVote: row.can_vote === true, myChoice: row.my_choice ?? null,
    voted: row.voted ?? 0, electorate: row.electorate ?? 0,
    counts: Array.isArray(row.counts) ? row.counts.map((n) => n ?? 0) : null, seesNames: row.sees_names === true,
  };
}

/** my_league_asks() row → a league vote ('vote') or availability poll ('poll') of one of the teams I speak for. */
export function ask(row, timeZone) {
  return {
    kind: row.kind, id: row.id, leagueId: row.league_id, leagueName: row.league_name ?? '',
    leagueTeamId: row.league_team_id, leagueTeamName: row.league_team_name ?? '', teamId: row.team_id ?? null,
    question: row.question ?? '', abstention: row.abstention === true,
    closesAt: row.closes_at ? localStamp(row.closes_at, timeZone) : null,
    dateFrom: row.date_from ?? null, dateTo: row.date_to ?? null, matchday: row.matchday ?? null,
    isOpen: row.is_open === true, answered: row.answered === true, canPlay: row.can_play ?? null, note: row.note ?? '',
    counts: Array.isArray(row.counts) ? row.counts.map((n) => n ?? 0) : null, teamCount: row.team_count ?? 0,
  };
}

/** «Votan: …»: the audience as a string key (+ its argument). A club vote for one team names it. */
export function audienceLabel(v) {
  if (!v.clubId) return { key: { players: 'vote_aud_players', team: 'vote_aud_team', staff: 'vote_aud_staff' }[v.audience] ?? 'vote_aud_team', args: [] };
  if (v.audience === 'team') return v.teamName ? { key: 'vote_aud_one_team_named', args: [v.teamName] } : { key: 'vote_aud_one_team', args: [] };
  return { key: { club: 'vote_aud_club', players: 'vote_aud_club_players', staff: 'vote_aud_board' }[v.audience] ?? 'vote_aud_club', args: [] };
}

/** The counts are shown only when the server sends them (after voting, after it closes, or to whoever sees names). */
export const showsResults = (v) => Array.isArray(v.counts);

/** One row per option: its votes and share of the ballots cast (whole percent), mine marked, the leaders marked. */
export function results(v) {
  const counts = v.counts ?? v.options.map(() => null);
  const total = (v.counts ?? []).reduce((a, b) => a + b, 0);
  const top = v.counts ? Math.max(0, ...v.counts) : 0;
  return v.options.map((label, i) => ({
    index: i, label, count: counts[i] ?? null,
    pct: v.counts && total ? Math.round((counts[i] * 100) / total) : 0,
    mine: v.myChoice === i, leader: !!v.counts && top > 0 && counts[i] === top,
  }));
}

/** Whole percent of the electorate that has voted (0 with nobody to vote). */
export const turnoutPct = (voted, electorate) => (electorate > 0 ? Math.round((voted * 100) / electorate) : 0);

/**
 * The minimum-turnout line: null without a minimum; 'pending' while open (the minimum is only judged with the
 * result); then 'reached' / 'missed' (voted / electorate ≥ minimum, compared exactly, not rounded).
 */
export function minState(v) {
  if (v.minParticipation == null) return null;
  if (v.isOpen) return 'pending';
  return v.electorate > 0 && v.voted * 100 >= v.minParticipation * v.electorate ? 'reached' : 'missed';
}
export const MIN_KEYS = { pending: 'vote_min_pending', reached: 'vote_min_reached', missed: 'vote_min_missed' };

/** «60 %» in Spanish, «60%» in English (the locale's own percent format). */
export function percent(n, lang) {
  return new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'es-ES', { style: 'percent', maximumFractionDigits: 0 }).format(n / 100);
}

/** Open first (closing soonest first), then closed (latest first), as votes_for orders them. */
export function sortVotes(list) {
  return [...list].sort((a, b) => (a.isOpen !== b.isOpen ? (a.isOpen ? -1 : 1)
    : a.isOpen ? String(a.closesAt).localeCompare(String(b.closesAt)) : String(b.closesAt).localeCompare(String(a.closesAt))));
}

/** The asks of one app team (my_league_asks returns every team I speak for): open first, then the rest. */
export function asksFor(asks, teamId) {
  const mine = asks.filter((a) => a.teamId === teamId);
  const rank = (a) => (a.isOpen ? (a.answered ? 1 : 0) : 2);
  return mine.sort((a, b) => rank(a) - rank(b) || (a.kind === b.kind ? 0 : a.kind === 'vote' ? -1 : 1)
    || String(a.closesAt ?? a.dateFrom).localeCompare(String(b.closesAt ?? b.dateFrom)));
}

/** What the home card says: open votes I have not voted yet, league votes and polls still to answer. */
export function pending(votes, asks) {
  return {
    votes: votes.filter((v) => v.isOpen && v.canVote && v.myChoice == null).length,
    open: votes.filter((v) => v.isOpen).length,
    leagueVotes: asks.filter((a) => a.kind === 'vote' && a.isOpen && !a.answered),
    polls: asks.filter((a) => a.kind === 'poll' && a.isOpen && !a.answered),
  };
}
export const hasPending = (p) => p.votes > 0 || p.leagueVotes.length > 0 || p.polls.length > 0;

/** League vote choices: 0 A favor, 1 En contra, 2 Abstención (only when the vote allows it). */
export const LEAGUE_CHOICE_KEYS = ['league_vote_favor', 'league_vote_against', 'league_vote_abstain'];
export const leagueChoices = (a) => (a.abstention ? [0, 1, 2] : [0, 1]);

/** A closed league vote's totals: the text key with its numbers, and how many teams voted of how many. */
export function leagueTotals(a) {
  if (!a.counts) return null;
  const [favor = 0, against = 0, abstain = 0] = a.counts;
  return {
    key: a.abstention ? 'league_vote_result_abst' : 'league_vote_result',
    args: a.abstention ? [favor, against, abstain] : [favor, against],
    voted: favor + against + abstain, teamCount: a.teamCount,
  };
}

export const NOTE_MAX = 140;
/** answer_league_poll's check of the note: trimmed, at most 140 characters. */
export const noteOk = (note) => String(note ?? '').trim().length <= NOTE_MAX;

/** vote_voters() rows → per option the names who chose it, plus «Sin votar». */
export function groupVoters(options, rows) {
  const groups = options.map((label, i) => ({ index: i, label, names: [] }));
  const notVoted = [];
  for (const r of rows) {
    if (r.choice == null || !groups[r.choice]) notVoted.push(r.name);
    else groups[r.choice].names.push(r.name);
  }
  return { groups, notVoted };
}

/** A refusal from cast_vote / cast_league_vote / answer_league_poll as the string key to show; null = generic. */
export function refusal(detail = '') {
  const d = String(detail).toLowerCase();
  if (d.includes('vote_closed')) return 'vote_error_closed';
  if (d.includes('poll_closed')) return 'web_poll_error_closed';
  if (d.includes('already_voted')) return 'vote_error_already';
  if (d.includes('not allowed')) return 'vote_error_not_allowed';
  return null;
}
