// Crests and league logos of the private `team-media` bucket (0001, 0036, 0049): the web asks Storage for signed URLs
// in batches and keeps them in memory until shortly before they expire. Same paths as Android's MediaPaths
// (`<team_id>/crest/…`, `<team_id>/rivals/<rival_id>/…`, `leagues/<league>/<league team>/…`, `leagues/<league>/logo/…`).
// Pure: the signer and the clock are injected, so the tests run without a browser.

export const BUCKET = 'team-media';
/** How long a signed URL lives (seconds). */
export const SIGN_SECONDS = 60 * 60;
/** A URL is renewed this long before it expires (ms), so an image never starts loading with a dead link. */
export const RENEW_MARGIN_MS = 5 * 60 * 1000;
/** A path that could not be signed (no file, not allowed) is not asked again for this long (ms). */
export const FAILED_RETRY_MS = 5 * 60 * 1000;
/** createSignedUrls takes many paths per call; long lists go in chunks of this size. */
export const SIGN_CHUNK = 100;

/** A path inside the bucket, as `crest_path` / `logo_path` store it (MediaPaths.isStoragePath). */
export function isStoragePath(value) {
  if (typeof value !== 'string') return false;
  const v = value.trim();
  if (!v || v.startsWith('demo:') || v.includes('://') || /^(content|file|android\.resource|data|blob):/i.test(v)) return false;
  const slash = v.indexOf('/');
  return slash > 0 && slash < v.length - 1 && !v.includes('..');
}

/**
 * The in-memory cache. [sign](paths) → array of { path, signedUrl } (signedUrl null/absent = could not sign);
 * it may throw (network): those paths stay unknown and are asked again later.
 */
export function createCrestCache({ sign, now = () => Date.now(), seconds = SIGN_SECONDS } = {}) {
  const urls = new Map(); // path → { url, until }
  const failed = new Map(); // path → retry after
  const inFlight = new Map(); // path → promise

  /** The signed URL of [path] while it is still good; null otherwise. */
  function get(path) {
    if (!isStoragePath(path)) return null;
    const hit = urls.get(path);
    if (!hit) return null;
    if (now() >= hit.until - RENEW_MARGIN_MS) return null;
    return hit.url;
  }

  const isFailed = (path) => (failed.get(path) ?? 0) > now();

  /** Marks [path] as not loadable (image error): shown as the initials shield and not asked again for a while. */
  function markFailed(path) {
    urls.delete(path);
    failed.set(path, now() + FAILED_RETRY_MS);
  }

  /** The paths of [paths] that need a new signed URL. */
  const missing = (paths) => [...new Set(paths.filter(isStoragePath))].filter((p) => !get(p) && !isFailed(p) && !inFlight.has(p));

  /** Signs every missing path of [paths] (in chunks) and resolves once they are known. Never throws. */
  async function resolve(paths) {
    const todo = missing(paths);
    const chunks = [];
    for (let i = 0; i < todo.length; i += SIGN_CHUNK) chunks.push(todo.slice(i, i + SIGN_CHUNK));
    const jobs = chunks.map((chunk) => {
      const job = (async () => {
        let rows = null;
        try { rows = await sign(chunk, seconds); } catch { rows = null; }
        if (!Array.isArray(rows)) return; // network: ask again next time
        const until = now() + seconds * 1000;
        const got = new Map(rows.filter((r) => r && typeof r.path === 'string').map((r) => [r.path, r.signedUrl || null]));
        for (const p of chunk) {
          const url = got.get(p);
          if (url && /^(https?|blob):/.test(url)) { urls.set(p, { url, until }); failed.delete(p); } else failed.set(p, now() + FAILED_RETRY_MS);
        }
      })().finally(() => { for (const p of chunk) inFlight.delete(p); });
      for (const p of chunk) inFlight.set(p, job);
      return job;
    });
    const waiting = [...new Set(paths.map((p) => inFlight.get(p)).filter(Boolean))];
    await Promise.all([...jobs, ...waiting]);
  }

  return { get, resolve, markFailed, isFailed, missing };
}

/**
 * Keeps the bytes of every crest on the device, so it is downloaded once and not on each visit (a new signed URL is
 * a new address for the browser, which then downloads the same image again: that was most of the project's egress).
 * Safe to keep for good: a stored file never changes, an edit uploads it under a new path (Android's upload, upsert
 * off). Wraps [sign] with the same shape for [createCrestCache]: a stored path comes back as a local URL ([toUrl] of
 * its bytes) with no network at all; the others are signed, downloaded once ([download] → bytes or null) and kept.
 * [store] (get/put by path, may fail) is optional: without it, or when a download fails, the signed URL is used as
 * before.
 */
export function createStoredSigner({ sign, store = null, download, toUrl }) {
  const local = new Map(); // path → local URL, made once per page

  async function fromStore(path) {
    if (local.has(path)) return local.get(path);
    let bytes = null;
    try { bytes = store ? await store.get(path) : null; } catch { bytes = null; }
    if (!bytes) return null;
    const url = toUrl(bytes);
    local.set(path, url);
    return url;
  }

  async function keep(path, signedUrl) {
    let bytes = null;
    try { bytes = await download(signedUrl); } catch { bytes = null; }
    if (!bytes) return signedUrl;
    try { await store?.put(path, bytes); } catch { /* full or blocked: shown anyway */ }
    const url = toUrl(bytes);
    local.set(path, url);
    return url;
  }

  return async function signStored(paths, seconds) {
    const out = [];
    const need = [];
    for (const path of paths) {
      const url = await fromStore(path);
      if (url) out.push({ path, signedUrl: url }); else need.push(path);
    }
    if (!need.length) return out;
    const rows = await sign(need, seconds); // a network failure throws: those paths are asked again later
    const kept = await Promise.all((Array.isArray(rows) ? rows : []).map(async (r) =>
      ({ path: r?.path, signedUrl: r?.signedUrl ? await keep(r.path, r.signedUrl) : null })));
    return out.concat(kept);
  };
}
