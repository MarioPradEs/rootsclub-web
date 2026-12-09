// Picks the backend: the live Supabase project, or the demo data only when explicitly asked for.

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$|\.localhost$|\.test$/;

/**
 * The demo (fake data) opens only with ?demo=1 AND either a local development host or a config.js built with
 * --allow-demo. A production build (config without allowDemo) on a public host never reaches it.
 */
export function demoAllowed(location, config) {
  const params = new URLSearchParams(location.search ?? '');
  if (params.get('demo') !== '1') return false;
  return LOCAL.test(location.hostname ?? '') || config?.allowDemo === true;
}

/** js/config.js is generated (web/tools/make-config.mjs) and git-ignored; missing = null. */
export async function loadConfig() {
  try {
    const mod = await import('./config.js');
    return mod.default ?? null;
  } catch {
    return null;
  }
}

export async function createBackend(location) {
  const config = await loadConfig();
  if (demoAllowed(location, config)) {
    const { createFakeAdapter } = await import('./data-fake.js');
    const p = new URLSearchParams(location.search);
    return createFakeAdapter({ signedOut: p.has('signedout'), ageCheck: p.has('age'), empty: p.has('empty'), offline: p.has('offline'), admins: p.get('admins') });
  }
  if (!config?.supabaseUrl || !config?.supabaseAnonKey) return null;
  const { createSupabaseAdapter } = await import('./data-supabase.js');
  return createSupabaseAdapter(config);
}
