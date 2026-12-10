// The web's own version and the «Hay una versión nueva» rules. sw.js names its cache `roots-web-<WEB_VERSION>`
// (tests check they match): bump both when publishing a web change.
export const WEB_VERSION = 'v11';

/** How often the page asks the server for a newer sw.js (on load and when the tab comes back). */
export const UPDATE_CHECK_MS = 30 * 60 * 1000;

/** Whether to call registration.update() now: the first time, then at most every [every] ms. */
export const updateDue = (lastCheck, now, every = UPDATE_CHECK_MS) => !lastCheck || now - lastCheck >= every;

/** An open referee report (#/ref/<fixture>): never reloaded under the referee's hands. */
export const onActa = (hash) => /^#\/ref\/[^/?]+/.test(hash ?? '');

/**
 * The banner: hidden (no new version waiting, or «Luego» pressed for it), or shown with «Actualizar» only away from
 * an open report (there it says it can update once the report is left).
 */
export function bannerState({ waiting, dismissed, hash }) {
  if (!waiting || dismissed) return { show: false, canUpdate: false };
  return { show: true, canUpdate: !onActa(hash) };
}

/** On controllerchange: reload only when this tab asked for the update and has not reloaded for it yet. */
export const shouldReload = ({ asked, reloaded }) => asked === true && reloaded !== true;
