// Managing days from the web: the calendar form, the call-up and the attendance list. Ported from Android
// (dayedit/DayEditViewModel.kt, domain/logic/ManageRules.kt, ReplyWindow.kt CallupDefaults, CallupSelection.kt,
// WhatsAppMessages.kt, KitRules.kt, PlaceRules.kt, attendance/AttendanceViewModel.kt, AttendanceSummary.kt) and the
// owner's old app (Friendly: reply deadline 1-3 days before at 20:00, the «Cambio de fecha» WhatsApp notice).
// Pure: every value comes in, the result comes out. Dates 'YYYY-MM-DD', times 'HH:MM:SS', stamps
// 'YYYY-MM-DDTHH:MM:SS', all in the team's local time (teams.timezone).
import { addDays, isoWeekday, timeText, zoned } from './time.js';
import { isValidMapsUrl } from './mapping.js';

export const APP_NAME = 'Roots Club';
/** Kinds in the form's order (DayEditScreen). */
export const KINDS = ['training', 'league_match', 'friendly', 'tournament'];
export const isMatch = (kind) => kind !== 'training';
/** `teams.max_called_up` default (Team.DEFAULT_MAX_CALLED_UP; Friendly: up to 18). */
export const DEFAULT_MAX_CALLED_UP = 18;
export const MAX_NAME = 80;
export const MAX_ADDRESS = 200;
export const MAX_URL = 500;
export const RIVAL_NAME_MAX = 60;
export const NOTES_MAX = 300;
/** Friendly's reply deadline: none, or 1-3 days before the day at 20:00. */
export const DEADLINE_DAYS = [1, 2, 3];
export const DEADLINE_TIME = '20:00:00';

const pad = (n) => String(n).padStart(2, '0');
const minus45 = (time) => {
  const [h, m] = time.split(':').map(Number);
  const t = (h * 60 + m - 45 + 1440) % 1440;
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}:00`;
};
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

// ---------- Time zone ----------

/** The UTC offset ('+01:00') the team's zone has at the local [stamp]. */
export function offsetText(stamp, zone) {
  const [d, t = '00:00:00'] = stamp.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi, s = 0] = t.split(':').map(Number);
  const asUtc = Date.UTC(y, mo - 1, da, h, mi, s);
  let guess = asUtc;
  for (let i = 0; i < 3; i += 1) {
    const seen = zoned(new Date(guess), zone).stamp;
    const [sd, st] = seen.split('T');
    const [sy, smo, sda] = sd.split('-').map(Number);
    const [sh, smi, ss] = st.split(':').map(Number);
    guess = asUtc - (Date.UTC(sy, smo - 1, sda, sh, smi, ss) - guess);
  }
  const off = Math.round((asUtc - guess) / 60000);
  const a = Math.abs(off);
  return `${off < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** A local stamp as `timestamptz` text (RowMapping.timestampText): '2026-12-14T20:00:00+01:00'; null stays null. */
export const timestampText = (stamp, zone) => (stamp ? `${stamp}${offsetText(stamp, zone)}` : null);

// ---------- Reply deadline ----------

/** «N días antes a las 20:00» for a day on [date]. */
export const deadlineFor = (date, daysBefore) => `${addDays(date, -daysBefore)}T${DEADLINE_TIME}`;

/** Which of the form's choices [replyBy] is: 'none', 1, 2, 3, or 'other' (set by hand in Android). */
export function deadlineChoice(replyBy, date) {
  if (!replyBy) return 'none';
  return DEADLINE_DAYS.find((n) => deadlineFor(date, n) === replyBy.slice(0, 19)) ?? 'other';
}

// ---------- The day form ----------

/** A new day (DayForm.new): tomorrow, a training at 20:30. */
export function newForm(today) {
  return {
    id: null, kind: 'training', date: addDays(today, 1), startsAt: '20:30:00', meetAt: null, timeTbd: false, place: '', placeAddress: '', placeUrl: '',
    rivalId: null, rivalName: '', matchday: '', homeAway: 'home', replyBy: null, notes: '', leagueDay: false,
  };
}

/** The form of an existing day (DayForm.of); [rivalId] / [leagueFixtureId] come from the day's row. */
export function formOf(day) {
  return {
    id: day.id, kind: day.kind, date: day.date, startsAt: day.startsAt ?? '20:30:00', meetAt: day.meetAt ?? null,
    // «Hora por confirmar»: a day of the team's own with no kick-off (the league sets a league day's time).
    timeTbd: !day.leagueFixtureId && !day.startsAt,
    place: day.place ?? '', placeAddress: day.placeAddress ?? '', placeUrl: day.placeUrl ?? '',
    rivalId: day.rivalId ?? null, rivalName: day.rivalId ? '' : (day.rivalName ?? ''),
    matchday: day.matchday != null ? String(day.matchday) : '', homeAway: day.homeAway ?? 'home', replyBy: day.replyBy ?? null,
    notes: day.notes ?? '', leagueDay: !!day.leagueFixtureId,
  };
}

/** The next league matchday: one after the highest in the calendar. */
export const suggestedMatchday = (days) => Math.max(0, ...days.filter((d) => d.kind === 'league_match').map((d) => d.matchday ?? 0)) + 1;

/** DayEditViewModel.setKind: matches start at 11:00 with a meeting 45' before; trainings at 20:30 without one. */
export function setKind(f, kind, nextMatchday = 1) {
  const match = isMatch(kind), was = isMatch(f.kind);
  const startsAt = match !== was ? (match ? '11:00:00' : '20:30:00') : f.startsAt;
  return {
    ...f,
    kind,
    startsAt,
    meetAt: match ? f.meetAt ?? minus45(was ? f.startsAt : '11:00:00') : null,
    matchday: kind === 'league_match' && !f.matchday ? String(nextMatchday) : f.matchday,
    homeAway: kind === 'tournament' && f.kind !== 'tournament' ? 'neutral' : f.homeAway,
  };
}

/** DayEditViewModel.setDate: the reply deadline keeps its distance to the day. */
export function setDate(f, date) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ...f, date: '' };
  if (!f.date || !f.replyBy) return { ...f, date };
  const shift = daysBetween(f.date, date);
  return { ...f, date, replyBy: `${addDays(f.replyBy.slice(0, 10), shift)}${f.replyBy.slice(10, 19)}` };
}

/** DayEditViewModel.setTimeTbd: the day is saved with no kick-off (and no meeting time). */
export const setTimeTbd = (f, on) => ({ ...f, timeTbd: !!on });

/** DayEditViewModel.setStart: picking a time also takes the day off «Hora por confirmar». */
export const setStart = (f, hhmm) => (hhmm ? { ...f, startsAt: timeText(hhmm), timeTbd: false } : { ...f, startsAt: '' });

/** The kick-off the form saves: null while it is to be confirmed. */
export const startOf = (f) => (f.timeTbd ? null : (f.startsAt || null));

/** «Otro equipo» is for friendlies and tournaments only; a league rival comes from the list. */
export const canTypeRival = (kind) => kind === 'friendly' || kind === 'tournament';

/**
 * First problem of the form before saving (ManageRules.checkDay), as a string key; null = it can be saved.
 * The web adds the required date and time (Android's pickers always have one).
 */
export function checkDay(f) {
  if (!f.leagueDay) {
    if (!f.date) return 'web_md_error_date';
    if (!f.timeTbd && !f.startsAt) return 'web_time_error';
    const typed = f.kind !== 'league_match' && canTypeRival(f.kind) && f.rivalName.trim() !== '';
    if (isMatch(f.kind) && !f.rivalId && !typed) return 'manage_error_missing_rival';
    if (f.kind === 'league_match' && !(Number.parseInt(f.matchday, 10) >= 1)) return 'manage_error_missing_matchday';
  }
  const start = f.leagueDay ? f.startsAt : startOf(f);
  if (start && f.meetAt && isMatch(f.kind) && f.meetAt > start) return 'manage_error_meet_after_start';
  if (f.replyBy && f.replyBy.slice(0, 19) > `${f.date}T${start ?? '23:59:59.999'}`) return 'manage_error_reply_by';
  if (!f.leagueDay && f.place.trim() && f.placeUrl.trim() && !isValidMapsUrl(f.placeUrl.trim())) return 'place_error_maps';
  return null;
}

/**
 * The `days` columns the form writes (ManageRules.normalise + RowMapping.dayWrite). Never the status, the score, the
 * call-up, the kit, the truce or the match's own format / length: they keep what they had (their own screens or Android).
 * A day of the shared league (0039) only writes the team's own columns (RowMapping.leagueDayWrite).
 */
export function dayWrite(f, zone) {
  const match = isMatch(f.kind);
  if (f.leagueDay) return { meet_at: timeText(f.meetAt), notes: f.notes.trim().slice(0, NOTES_MAX), reply_by: timestampText(f.replyBy, zone) };
  const place = f.place.trim().slice(0, MAX_NAME);
  const typed = match && !f.rivalId && canTypeRival(f.kind) ? f.rivalName.trim().slice(0, RIVAL_NAME_MAX) : '';
  return {
    kind: f.kind,
    date: f.date,
    starts_at: timeText(startOf(f)),
    meet_at: match && !f.timeTbd ? timeText(f.meetAt) : null,
    place,
    // The address and link only go with a ground name of the day's own.
    place_address: place ? f.placeAddress.trim().slice(0, MAX_ADDRESS) : '',
    place_url: place ? (f.placeUrl.trim() || null) : null,
    notes: f.notes.trim().slice(0, NOTES_MAX),
    reply_by: timestampText(f.replyBy, zone),
    home_away: match ? f.homeAway : null,
    rival_id: match ? f.rivalId : null,
    rival_name: typed || null,
    matchday: f.kind === 'league_match' ? Number.parseInt(f.matchday, 10) : null,
  };
}

/** A new day's row (RowMapping.dayInsert): a training has no call-up, so it starts confirmed (DayAdmin.saveDay). */
export const dayInsert = (f, teamId, zone) => ({ ...dayWrite(f, zone), team_id: teamId, callup_confirmed: f.kind === 'training' });

/** «¿Borro las respuestas?»: a scheduled day whose date or kick-off moved (DayEditViewModel.save). */
export const moved = (original, f) => !!original && original.status === 'scheduled' && !f.leagueDay
  && (original.date !== f.date || (original.startsAt ?? null) !== startOf(f));

// ---------- Call-up ----------

const LINES = ['goalkeeper', 'defender', 'midfielder', 'forward', null];
const byNumber = (a, b) => (a.shirtNumber ?? Infinity) - (b.shirtNumber ?? Infinity) || (a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : 0);
const goingType = (r) => r?.type === 'going' || r?.type === 'late';

/**
 * CallupDefaults.defaultSquad: up to [max] active, not injured, not staff players, never who said «No puedo» nor the
 * sanctioned; who said Voy or Tarde first, then who has not answered, by shirt number in each group.
 */
export function defaultSquad(players, max, replies = {}, sanctioned = new Set()) {
  const candidates = players.filter((p) => p.active && !p.injured && !p.isStaff && !sanctioned.has(p.id))
    .filter((p) => replies[p.id]?.type !== 'cant_go').sort(byNumber);
  const going = candidates.filter((p) => goingType(replies[p.id]));
  const rest = candidates.filter((p) => !goingType(replies[p.id]));
  return [...going, ...rest].slice(0, Math.max(0, max)).map((p) => p.id);
}

/** CallupDefaults.editorStart: the saved call-up, or the default squad for a match nobody has picked yet. */
export function editorStart(saved, confirmed, players, max, replies = {}) {
  return saved.length === 0 && !confirmed ? defaultSquad(players, max, replies) : [...saved];
}

/** The editor's players: never staff; active ones, plus anybody already in the call-up. */
export const callupPlayers = (players, saved = []) => players.filter((p) => !p.isStaff && (p.active || saved.includes(p.id)));

/** CallupEditViewModel.group: by line (goalkeepers first, no line last), by shirt number in each. */
export function groupByLine(players) {
  return LINES.map((line) => ({ line, players: players.filter((p) => p.line === line).sort(byNumber) })).filter((g) => g.players.length);
}

/** CallupSelection.toggle: adding past [max] is refused and leaves the list as it was. */
export function toggle(selected, id, max) {
  if (selected.includes(id)) return { selected: selected.filter((x) => x !== id), refused: false };
  if (selected.length >= max) return { selected, refused: true };
  return { selected: [...selected, id], refused: false };
}

/** «Convocar a los que van»: who answered Voy or Tarde, in the editor's order, up to [max] (and whether some were left out). */
export function selectGoing(players, replies, max) {
  const going = groupByLine(players).flatMap((g) => g.players).filter((p) => goingType(replies[p.id])).map((p) => p.id);
  return { selected: going.slice(0, max), full: going.length > max, count: going.length };
}

/** The called-up goalkeepers who said Voy or Tarde (Friendly «Ningún portero ha dicho que va»). */
export const keepersGoing = (players, selected, replies) => players
  .filter((p) => p.line === 'goalkeeper' && selected.includes(p.id) && goingType(replies[p.id])).sort(byNumber);

/** RowMapping.callupChange: who leaves first, then who comes in (the callups_limit trigger never counts both). */
export function callupChange(current, wanted) {
  const want = [...new Set(wanted)];
  return { removed: current.filter((id) => !want.includes(id)), added: want.filter((id) => !current.includes(id)) };
}

// ---------- Kits (KitRules, ColourNames) ----------

/** A `kits` row (RowMapping.fullKit): colours missing in old rows fall back to white / the shirt. */
export function kit(row) {
  const shirt = row.shirt_colour ?? '#FFFFFF';
  return {
    id: row.id, name: row.name ?? '', shirt, shorts: row.shorts_colour ?? shirt, socks: row.socks_colour ?? shirt,
    forKeepers: !!row.keepers || row.player_id != null, keeperId: row.player_id ?? null,
  };
}
export const matchKits = (kits) => kits.filter((k) => !k.forKeepers);
/** A keeper's kits: his own when he has any, else the general goalkeeper kits. */
export function keeperKits(kits, playerId) {
  const own = kits.filter((k) => k.keeperId === playerId);
  return own.length ? own : kits.filter((k) => k.forKeepers && k.keeperId == null);
}
const isPlain = (k) => k.shirt.toLowerCase() === k.shorts.toLowerCase() && k.shorts.toLowerCase() === k.socks.toLowerCase();

const PALETTE = [
  ['#FFFFFF', 'blanca', 'blanco', 'blancas', 'white'], ['#111111', 'negra', 'negro', 'negras', 'black'],
  ['#9E9E9E', 'gris', 'gris', 'grises', 'grey'], ['#5A5A5A', 'gris oscuro', 'gris oscuro', 'gris oscuro', 'dark grey'],
  ['#C62828', 'roja', 'rojo', 'rojas', 'red'], ['#7B1E2B', 'granate', 'granate', 'granates', 'maroon'],
  ['#F57C00', 'naranja', 'naranja', 'naranjas', 'orange'], ['#FDD835', 'amarilla', 'amarillo', 'amarillas', 'yellow'],
  ['#2E7D32', 'verde', 'verde', 'verdes', 'green'], ['#8BC34A', 'verde claro', 'verde claro', 'verde claro', 'light green'],
  ['#0D2A5C', 'azul marino', 'azul marino', 'azul marino', 'navy'], ['#1E63D0', 'azul', 'azul', 'azules', 'blue'],
  ['#81D4FA', 'celeste', 'celeste', 'celestes', 'sky blue'], ['#6A1B9A', 'morada', 'morado', 'moradas', 'purple'],
  ['#EC407A', 'rosa', 'rosa', 'rosas', 'pink'], ['#795548', 'marrón', 'marrón', 'marrones', 'brown'],
  ['#C9A227', 'dorada', 'dorado', 'doradas', 'gold'], ['#00897B', 'turquesa', 'turquesa', 'turquesas', 'teal'],
];
const rgb = (hex) => {
  const clean = String(hex ?? '').trim().replace(/^#/, '');
  const v = /^[0-9a-fA-F]{6}$/.test(clean) ? Number.parseInt(clean, 16) : 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
const distance = (a, b) => {
  const r = (a[0] + b[0]) / 2, dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db);
};
function nearest(hex) {
  const c = rgb(hex);
  let best = PALETTE[0], bestD = Infinity;
  for (const p of PALETTE) { const d = distance(rgb(p[0]), c); if (d < bestD) { best = p; bestD = d; } }
  return best;
}
const FORMS = { fem: 1, masc: 2, femPl: 3 };
/** The nearest everyday colour name (ColourNames.word / english). */
export const colourWord = (hex, form, lang) => (lang === 'en' ? nearest(hex)[4] : nearest(hex)[FORMS[form]]);

/** "Primera (camiseta roja, pantalón blanco, medias rojas)" / "Home (red shirt, white shorts, red socks)". */
export function kitDescription(k, lang) {
  const parts = lang === 'en'
    ? [`${colourWord(k.shirt, 'fem', 'en')} shirt`, `${colourWord(k.shorts, 'masc', 'en')} shorts`, `${colourWord(k.socks, 'femPl', 'en')} socks`]
    : [`camiseta ${colourWord(k.shirt, 'fem')}`, `pantalón ${colourWord(k.shorts, 'masc')}`, `medias ${colourWord(k.socks, 'femPl')}`];
  return `${k.name.trim()} (${parts.join(', ')})`;
}

/** A keeper's kits in a few words, all to bring (KitRules.options). */
export function kitOptions(kits, lang) {
  if (!kits.length) return '';
  const es = lang !== 'en';
  const and = es ? ' y ' : ' and ';
  const uniq = (list) => [...new Set(list)];
  if (kits.every(isPlain)) {
    const words = uniq(kits.map((k) => colourWord(k.shirt, 'fem', lang)));
    return words.join(and) + (es ? (kits.length > 1 ? ', enteras' : ' entera') : ', all one colour');
  }
  const words = (pick, form) => uniq(kits.map((k) => colourWord(k[pick], form, lang))).join(and);
  return es
    ? [`camiseta ${words('shirt', 'fem')}`, `pantalón ${words('shorts', 'masc')}`, `medias ${words('socks', 'femPl')}`].join(', ')
    : [`${words('shirt', 'fem')} shirt`, `${words('shorts', 'fem')} shorts`, `${words('socks', 'fem')} socks`].join(', ');
}

// ---------- WhatsApp texts (WhatsAppMessages, in the TEAM's language) ----------

const TEXTS = {
  es: {
    callupTitle: '🏆 *CONVOCATORIA {team}* 🏆', match: '🆚 *Partido:* {match}', training: '🏃 *Entreno:* {team}', dayLabel: '📅 *Fecha:* {date}',
    kickOff: '⏰ *Hora partido:* {time}', meetLabel: '📣 *Convocatoria:* {time}', ground: '📍 *Campo:* {place}', maps: '🗺️ *Maps:* {url}',
    kit: '👕 *Equipación:* {kit}', keeper: '🧤 *{name}*: {kits}', keeperBoth: '🧤 *{name}* (trae las dos): {kits}', toConfirm: 'por confirmar',
    called: '📋 *CONVOCADOS ({count}/{max}):*', replyInApp: 'Responde en la app {app} si vas, llegas tarde o no puedes.',
    kinds: { league_match: 'Partido', friendly: 'Amistoso', tournament: 'Torneo', training: 'Entreno' }, at: ' a las {time}',
    weekdays: ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'],
    moved: '📅 *Cambio de fecha*', movedLine: '{label}: ahora es el {when}.', movedAgain: 'Volved a decir en la app si vais.',
    locale: 'es-ES',
  },
  en: {
    callupTitle: '🏆 *{team} CALL-UP* 🏆', match: '🆚 *Match:* {match}', training: '🏃 *Training:* {team}', dayLabel: '📅 *Date:* {date}',
    kickOff: '⏰ *Kick-off:* {time}', meetLabel: '📣 *Meet at:* {time}', ground: '📍 *Ground:* {place}', maps: '🗺️ *Maps:* {url}',
    kit: '👕 *Kit:* {kit}', keeper: '🧤 *{name}*: {kits}', keeperBoth: '🧤 *{name}* (brings both): {kits}', toConfirm: 'to be confirmed',
    called: '📋 *CALLED UP ({count}/{max}):*', replyInApp: "Reply in the {app} app: going, late or can't go.",
    kinds: { league_match: 'Match', friendly: 'Friendly', tournament: 'Tournament', training: 'Training' }, at: ' at {time}',
    weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    moved: '📅 *Date change*', movedLine: '{label}: it is now on {when}.', movedAgain: "Please say again in the app if you're coming.",
    locale: 'en-GB',
  },
};
/** `teams.default_locale` → the texts (AppLanguage.fromTag, Spanish when unknown). */
export const teamLang = (locale) => (String(locale ?? '').toLowerCase() === 'en' ? 'en' : 'es');
const fill = (s, values) => Object.entries(values).reduce((text, [k, v]) => text.split(`{${k}}`).join(v), s);
const hm = (time) => (time ? time.slice(0, 5) : null);

/** "domingo 7 de diciembre" / "Sunday 7 December" (WhatsAppMessages date pattern). */
export function longDayText(date, lang) {
  const T = TEXTS[lang];
  const [y, m, d] = date.split('-').map(Number);
  const opts = { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' };
  return new Intl.DateTimeFormat(T.locale, opts).format(new Date(Date.UTC(y, m - 1, d))).replace(/,/g, '');
}

/** "CD Roots vs UD Norte", home side first; a training is just the team (WhatsAppMessages.matchTitle). */
export function matchTitle(team, day) {
  const us = team.name;
  if (!day.rivalName) return us;
  return day.homeAway === 'away' ? `${day.rivalName} vs ${us}` : `${us} vs ${day.rivalName}`;
}

/**
 * The call-up for the team group, in Friendly's format (WhatsAppMessages.callup): match, date, kick-off, meeting time,
 * ground and its maps link, the kit and each keeper's kits, who is called up (keepers 🧤) and how to reply.
 * [ground] = where the day is played ({ ground, address, url }, PlaceRules.resolve); [called] = the players.
 */
export function callupMessage({ team, day, called, lang = 'es', ground = { ground: '', url: null }, kit = null, kits = [], max = DEFAULT_MAX_CALLED_UP, appName = APP_NAME }) {
  const T = TEXTS[lang] ?? TEXTS.es;
  const tbc = T.toConfirm;
  const club = team.name.trim();
  const lines = [fill(T.callupTitle, { team: club.toLocaleUpperCase(T.locale) }), ''];
  lines.push(isMatch(day.kind) ? fill(T.match, { match: matchTitle(team, day) }) : fill(T.training, { team: club }));
  lines.push(fill(T.dayLabel, { date: longDayText(day.date, lang) }));
  lines.push(fill(T.kickOff, { time: hm(day.startsAt) ?? tbc }));
  if (isMatch(day.kind)) lines.push(fill(T.meetLabel, { time: hm(day.meetAt) ?? tbc }));
  lines.push(fill(T.ground, { place: (ground.ground ?? '').trim() || tbc }));
  if (ground.url && isValidMapsUrl(ground.url)) lines.push(fill(T.maps, { url: ground.url }));
  if (kit) lines.push(fill(T.kit, { kit: kitDescription(kit, lang) }));
  for (const keeper of called.filter((p) => p.line === 'goalkeeper')) {
    const mine = keeperKits(kits, keeper.id);
    if (mine.length) lines.push(fill(mine.length > 1 ? T.keeperBoth : T.keeper, { name: keeper.displayName, kits: kitOptions(mine, lang) }));
  }
  lines.push('');
  lines.push(fill(T.called, { count: String(called.length), max: String(max) }));
  for (const p of [...called].sort(byNumber)) {
    const icon = p.line === 'goalkeeper' ? '🧤' : '⚽';
    lines.push(p.shirtNumber == null ? `${icon} ${p.displayName}` : `${icon} #${p.shirtNumber} ${p.displayName}`);
  }
  lines.push('');
  lines.push(fill(T.replyInApp, { app: appName }));
  return lines.join('\n');
}

/** "Partido · CD Roots vs UD Norte"; a training is just its kind (WhatsAppMessages.dayLabel). */
export const dayLabel = (team, day, lang = 'es') => (isMatch(day.kind) ? `${TEXTS[lang].kinds[day.kind]} · ${matchTitle(team, day)}` : TEXTS[lang].kinds[day.kind]);

/** "sáb 05/12" plus " a las 20:00" when the day has a time (Friendly replyLabel / WhatsAppMessages.deadlineText). */
export function shortWhen(date, time, lang = 'es') {
  const T = TEXTS[lang];
  const [, m, d] = date.split('-');
  return `${T.weekdays[isoWeekday(date) - 1]} ${d}/${m}${time ? fill(T.at, { time: hm(time) }) : ''}`;
}

/** Friendly's «Cambio de fecha» for the team group once a day moved; [cleared] = the replies were wiped. */
export function movedMessage(team, day, cleared, lang = 'es') {
  const T = TEXTS[lang] ?? TEXTS.es;
  const text = `${T.moved}\n${fill(T.movedLine, { label: dayLabel(team, day, lang), when: shortWhen(day.date, day.startsAt, lang) })}`;
  return cleared ? `${text}\n${T.movedAgain}` : text;
}

/** WhatsApp with the text typed in, the person picks the chat or group (`https://wa.me/?text=…`). */
export const whatsAppUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

// ---------- Attendance ----------

/** The four quick marks (AttendanceMark); «Justificada» is an absence with `justified`. */
export const MARKS = ['present', 'late', 'absent', 'justified'];

/** An `attendance` row's mark (AttendanceMark.of); null for an unknown status. */
export function markOf(row) {
  if (!row) return null;
  if (row.status === 'present' || row.status === 'late') return row.status;
  if (row.status === 'absent') return row.justified ? 'justified' : 'absent';
  return null;
}

/** Tapping the mark a player already has clears it (AttendanceViewModel.mark). */
export const nextMark = (current, tapped) => (current === tapped ? null : tapped);

/**
 * The `attendance` row a mark writes (SupabaseManagement.setAttendance): an absence never keeps the wrong kit; someone who
 * came leaves `wrong_kit` out so a present / late change keeps it. Null = delete the row.
 */
export function attendanceRow(teamId, dayId, playerId, mark) {
  if (!mark) return null;
  if (mark === 'absent' || mark === 'justified') return { team_id: teamId, day_id: dayId, player_id: playerId, status: 'absent', justified: mark === 'justified', wrong_kit: false };
  return { team_id: teamId, day_id: dayId, player_id: playerId, status: mark, justified: false };
}

/** ManageRules.canTakeAttendance: on the day or afterwards, never ahead, and not for a postponed or cancelled day. */
export const canTakeAttendance = (day, today) => day.date <= today && day.status !== 'cancelled' && day.status !== 'postponed';

/**
 * Who the list shows, by shirt number: a training, every active non-staff player (TrainingSquad.entries, plus who left but
 * was listed or answered); a match, its call-up.
 */
export function attendanceList(day, players, callupIds, replies = {}) {
  const ids = new Set(callupIds);
  const list = day.kind === 'training'
    ? players.filter((p) => !p.isStaff && (p.active || ids.has(p.id) || replies[p.id]))
    : players.filter((p) => ids.has(p.id));
  return list.sort(byNumber);
}

/** Friendly «pasar lista según avisos»: who has no mark yet gets the one his answer says (no answer stays). */
export function marksFromReplies(players, marks, replies) {
  const out = {};
  for (const p of players) {
    if (marks[p.id]) continue;
    const m = { going: 'present', late: 'late', cant_go: 'justified' }[replies[p.id]?.type];
    if (m) out[p.id] = m;
  }
  return out;
}

/** AttendanceSummary.of: only the listed players count. */
export function summary(ids, marks) {
  const s = { present: 0, late: 0, absent: 0, justified: 0, unmarked: 0 };
  for (const id of new Set(ids)) { const m = marks[id]; if (m) s[m] += 1; else s.unmarked += 1; }
  return s;
}

// ---------- Lists of the «Gestión» screens ----------

/** Matches still to call up: scheduled, from today on, by date. */
export const callupDays = (days, today) => days.filter((d) => isMatch(d.kind) && d.status === 'scheduled' && d.date >= today && d.goalsFor == null);

/** Days to take the list of: up to today, not postponed or cancelled, the latest first (the last [limit]). */
export const attendanceDays = (days, today, limit = 12) => days.filter((d) => canTakeAttendance(d, today)).slice(-limit).reverse();
