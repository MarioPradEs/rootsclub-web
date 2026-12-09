// Team invite codes "ABC-1234", the same rule as InviteCode.kt and join_team() in the database:
// upper-case, keep letters and digits only, then put the dash back.
export const CODE_LENGTH = 7;

/** Letters and digits only, upper-cased: what the person has typed so far. */
export function compactCode(raw) {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** "ABC-1234", or null when the input is not three letters and four digits. */
export function normaliseCode(raw) {
  const m = /^([A-Z]{3})([0-9]{4})$/.exec(compactCode(raw));
  return m ? `${m[1]}-${m[2]}` : null;
}

/** An invite link (rootsclub://join/ABC-1234 or …/join/ABC-1234) gives its code; anything else is returned as typed. */
export function codeFromInput(raw) {
  const m = /join\/([A-Za-z0-9 -]+)\s*$/.exec(String(raw ?? '').trim());
  return m ? m[1] : String(raw ?? '');
}

/** Shirt number for a join request: empty = none, else a whole number 0..99 (join_team checks the same). */
export function parseShirtNumber(raw) {
  const s = String(raw ?? '').trim();
  if (s === '') return { ok: true, value: null };
  if (!/^\d{1,2}$/.test(s)) return { ok: false, value: null };
  return { ok: true, value: Number(s) };
}
