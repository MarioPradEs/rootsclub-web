// Spanish by default, English as the alternative. The dictionaries mirror the Android strings
// (web/tools/sync-strings.mjs); placeholders are {1}, {2}…; plurals are key.one / key.other.
export const LANGS = ['es', 'en'];
const dicts = {};
let current = 'es';

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode: memory only */ } };

/** The saved choice, else Spanish (the app's default, as on Android). */
export function detect() {
  const saved = read('lang');
  return LANGS.includes(saved) ? saved : 'es';
}

export async function load(lang) {
  const want = LANGS.includes(lang) ? lang : 'es';
  for (const l of new Set([want, 'es'])) {
    if (!dicts[l]) dicts[l] = await (await fetch(`i18n/${l}.json`)).json();
  }
  current = want;
  document.documentElement.lang = want;
}

/** For tests and the fake: give a dictionary directly. */
export function use(lang, dict) { dicts[lang] = dict; current = lang; }

export function setLang(lang) { write('lang', lang); return load(lang); }
export const lang = () => current;

export function format(raw, args) {
  return raw.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i) - 1] ?? ''));
}

export function t(key, ...args) {
  const raw = dicts[current]?.[key] ?? dicts.es?.[key] ?? key;
  return format(raw, args);
}

/** Plural: Spanish and English both use "one" for exactly 1. */
export function tp(key, n, ...args) {
  return t(`${key}.${n === 1 ? 'one' : 'other'}`, n, ...args);
}
