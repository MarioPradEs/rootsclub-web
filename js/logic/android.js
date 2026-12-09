// «Descargar para Android»: android/version.json next to the web (as Friendly / MiLiga does), e.g.
// {"versionCode":12,"versionName":"0.0.11","url":"https://…/android/RootsClub.apk"}. Anything unreadable = no block.

/** The file to read: version.json, or version-dev.json for the test channel (?channel=dev). Cache-busted. */
export function versionFile(search, stamp = Date.now()) {
  const dev = new URLSearchParams(search ?? '').get('channel') === 'dev';
  return `android/${dev ? 'version-dev.json' : 'version.json'}?v=${stamp}`;
}

/** { versionCode, versionName, url } when valid (https or a relative path to an .apk), else null. */
export function parseAndroidVersion(json) {
  if (!json || typeof json !== 'object') return null;
  const { versionCode, versionName, url } = json;
  if (!Number.isInteger(versionCode) || versionCode < 1) return null;
  if (typeof versionName !== 'string' || !/^[0-9A-Za-z.+-]{1,32}$/.test(versionName)) return null;
  if (typeof url !== 'string' || !/\.apk(\?.*)?$/i.test(url)) return null;
  if (!/^https:\/\//i.test(url) && !/^(\.\/)?[A-Za-z0-9_./-]+$/.test(url)) return null;
  return { versionCode, versionName, url };
}

export const isIosAgent = (ua, platform = '', touchPoints = 0) => /iphone|ipad|ipod/i.test(ua) || (platform === 'MacIntel' && touchPoints > 1);
