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

/**
 * What the public league page (`?liga=`) reads: { demo, publicLeague(code) → raw jsonb | null }. No supabase-js and no
 * session (the anon key only), so it opens fast and the same for everybody; null when the web has no config.
 */
export async function createPublicSource(location) {
  const config = await loadConfig();
  if (demoAllowed(location, config)) {
    const { createFakeAdapter } = await import('./data-fake.js');
    const p = new URLSearchParams(location.search);
    const fake = createFakeAdapter({ offline: p.has('offline') });
    return { demo: true, publicLeague: (code) => fake.publicLeague(code) };
  }
  if (!config?.supabaseUrl || !config?.supabaseAnonKey) return null;
  const { fetchPublicLeague } = await import('./data-supabase.js');
  return { demo: false, publicLeague: (code) => fetchPublicLeague(config, code) };
}

/**
 * What the guest referee's page (`?arbitro=`, 0067) calls: preview, enter and the guest_referee_* writes, with the anon
 * key and no session (data-supabase.js createGuestRefereeApi), or the demo match (data-fake-guest-referee.js); null
 * when the web has no config.
 */
export async function createGuestRefereeSource(location) {
  const config = await loadConfig();
  if (demoAllowed(location, config)) {
    const { createFakeGuestReferee } = await import('./data-fake-guest-referee.js');
    const p = new URLSearchParams(location.search);
    return createFakeGuestReferee({ offline: p.has('offline') });
  }
  if (!config?.supabaseUrl || !config?.supabaseAnonKey) return null;
  const { createGuestRefereeApi } = await import('./data-supabase.js');
  return createGuestRefereeApi(config);
}

export async function createBackend(location) {
  const config = await loadConfig();
  if (demoAllowed(location, config)) {
    const { createFakeAdapter } = await import('./data-fake.js');
    const p = new URLSearchParams(location.search);
    return createFakeAdapter({ signedOut: p.has('signedout'), ageCheck: p.has('age'), empty: p.has('empty'), offline: p.has('offline'), admins: p.get('admins'), role: p.get('role') });
  }
  if (!config?.supabaseUrl || !config?.supabaseAnonKey) return null;
  const { createSupabaseAdapter } = await import('./data-supabase.js');
  return createSupabaseAdapter(config);
}
