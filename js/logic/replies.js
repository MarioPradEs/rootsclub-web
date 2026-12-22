// Reply rules, ported from the Android app (ReplyWindow.kt, OnTimeRule.kt, CallupDefaults, ReplyCounts.kt).
// All times are the team's local time as 'YYYY-MM-DD' / 'HH:MM:SS' / 'YYYY-MM-DDTHH:MM:SS' text.
import { addDays, isoWeekday, sundayOf } from './time.js';

export const REPLY_TYPES = ['going', 'late', 'cant_go'];
export const WINDOW_DAYS = 7;
export const DEFAULT_REMINDER_WEEKDAY = 1;

const isTraining = (d) => d.kind === 'training';
export const byDateTime = (a, b) => (a.date + (a.startsAt ?? '99')).localeCompare(b.date + (b.startsAt ?? '99'));

/** When a day starts for replies (public.day_start): matches at the meeting time (else kick-off), trainings at start, else 23:59. */
export function dayStart(day) {
  const time = isTraining(day) ? day.startsAt : (day.meetAt ?? day.startsAt);
  return `${day.date}T${time ?? '23:59:00'}`;
}

/** Whether the player may still write or change his reply (ReplyWindow.replyOpen; the database checks reply_open()). */
export function replyOpen(day, now) {
  if (day.status === 'cancelled' || day.status === 'played' || day.goalsFor != null) return false;
  if (day.replyBy && now > day.replyBy) return false;
  return now < dayStart(day);
}

/** Anybody answers a training or an open call-up; only the called-up once a match call-up is confirmed. */
export function mayAnswer(day, calledUp) {
  return isTraining(day) || !day.callupConfirmed || !!calledUp;
}

/** Who answers for me in this team: my player, unless he is on leave («De baja», 0070) — then nobody. */
export const replier = (ctx) => (ctx?.onLeave ? null : ctx?.playerId ?? null);

/** What the reply buttons need: shown at all, and editable now. */
export function replyState(day, { now, playerId, calledUp, frozen }) {
  const allowed = !!playerId && !frozen && day.status === 'scheduled' && mayAnswer(day, calledUp);
  return { show: allowed, open: allowed && replyOpen(day, now) };
}

/** The coming days in order; a match already played (or with its score) is no longer coming. */
export function upcoming(days, today) {
  return days.filter((d) => d.date >= today && d.status !== 'played' && d.goalsFor == null).sort(byDateTime);
}

/** Trainings of this week once the reminder weekday has come, matches up to 7 days ahead (ReplyWindow.teamWindow). */
export function teamWindow(days, today, reminderWeekday = DEFAULT_REMINDER_WEEKDAY) {
  const sunday = sundayOf(today);
  const trainingsOpen = isoWeekday(today) >= Math.min(7, Math.max(1, reminderWeekday));
  const matchLimit = addDays(today, WINDOW_DAYS);
  return days.filter((d) => (isTraining(d) ? trainingsOpen && d.date <= sunday : d.date <= matchLimit));
}

/** What Home's «Responder» lists: in the window, on, not answered, and answerable. */
export function toAnswer(days, { replies, calledUp, today, reminderWeekday }) {
  return teamWindow(upcoming(days, today), today, reminderWeekday)
    .filter((d) => d.status === 'scheduled' && !replies[d.id] && mayAnswer(d, calledUp.has(d.id)));
}

/** Home's «Tus respuestas»: answered days of the same window that can still be changed. */
export function answeredOpen(days, { replies, calledUp, now, reminderWeekday }) {
  const today = now.slice(0, 10);
  return teamWindow(upcoming(days, today), today, reminderWeekday)
    .filter((d) => replies[d.id] && d.status === 'scheduled' && replyOpen(d, now) && mayAnswer(d, calledUp.has(d.id)));
}

/** A reply ready to write, or why it is not valid (Late needs a time, Can't go needs a reason). */
export function validateReply(type, arrivalTime, reason) {
  if (!REPLY_TYPES.includes(type)) return { ok: false, error: 'type' };
  if (type === 'late' && !arrivalTime) return { ok: false, error: 'time' };
  if (type === 'cant_go' && !String(reason ?? '').trim()) return { ok: false, error: 'reason' };
  return {
    ok: true,
    row: { reply: type, arrival_time: type === 'late' ? arrivalTime : null, reason: type === 'cant_go' ? String(reason).trim() : '' },
  };
}

/**
 * Who is expected on a day (DayAnswers, owner rule 2026-12-10): a training or a match whose call-up is not confirmed
 * yet is answered by the whole squad (TrainingSquad): everybody active, answered or not, plus whoever left but is in
 * its `callups` rows or answered ([replies], by player id). Once a match's call-up is confirmed, only the called-up.
 * Staff records never count.
 */
export function expected(day, players, callupIds, replies = {}) {
  if (wholeSquad(day)) {
    const kept = new Set(callupIds);
    return players.filter((p) => !p.isStaff && (p.active || kept.has(p.id) || replies[p.id]));
  }
  const ids = new Set(callupIds);
  return players.filter((p) => ids.has(p.id) && !p.isStaff);
}

/** Whether the whole squad answers the day: a training, or a match whose call-up is not confirmed. */
export const wholeSquad = (day) => isTraining(day) || !day.callupConfirmed;

const ORDER = ['none', 'cant_go', 'late', 'going'];

/** Counters and the list order of the match screen (ReplyCounts + sortedForCallup): who still has to answer first. */
export function replyCounts(people, replies) {
  const counts = { going: 0, late: 0, cant_go: 0, none: 0 };
  const rows = people.map((p) => ({ player: p, reply: replies[p.id] ?? null, state: replies[p.id]?.type ?? 'none' }));
  for (const r of rows) counts[r.state] += 1;
  rows.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (a.player.shirtNumber ?? 999) - (b.player.shirtNumber ?? 999)
    || a.player.displayName.localeCompare(b.player.displayName));
  return { counts, rows };
}
