// Real crests in the page: every `<span class="crest" data-crest="<path>">` that ui.js shield() / leagueLogo() drew
// without a known URL gets its signed URL (one batched createSignedUrls per render) and the image swapped in; an image
// that fails to load goes back to the initials shield (a league logo is removed). No inline handlers: one observer
// and one capturing error listener on the app root.
import { createCrestCache, createStoredSigner } from './logic/crests.js';
import { useCrestUrls, initialsShield, crestImg } from './ui.js';

/** Wires crests under [root] for [backend] (its crestUrls(paths, seconds) signs; without it the shields stay). */
export function installCrests(root, backend) {
  if (!root || typeof backend?.crestUrls !== 'function') { useCrestUrls(null); return null; }
  const sign = createStoredSigner({
    sign: (paths, seconds) => backend.crestUrls(paths, seconds),
    store: crestStore(),
    download: async (url) => { const res = await fetch(url); return res.ok ? res.blob() : null; },
    toUrl: (blob) => URL.createObjectURL(blob),
  });
  const cache = createCrestCache({ sign });
  useCrestUrls(cache.get);

  const fallback = (box) => {
    if (box.dataset.logo) { box.remove(); return; }
    box.innerHTML = initialsShield({ colour: box.dataset.colour, initials: box.dataset.initials }, Number(box.dataset.size) || 40);
    box.dataset.crestDone = 'failed';
  };

  const swap = (box) => {
    const path = box.dataset.crest;
    const url = cache.get(path);
    if (url) {
      if (box.querySelector('img.crest-img')?.getAttribute('src') !== url) box.innerHTML = crestImg(url, Number(box.dataset.size) || 40);
      box.dataset.crestDone = 'ok';
    } else if (cache.isFailed(path)) fallback(box);
  };

  let queued = false;
  async function hydrate() {
    queued = false;
    const boxes = [...root.querySelectorAll('span.crest[data-crest]:not([data-crest-done])')];
    if (!boxes.length) return;
    await cache.resolve(boxes.map((b) => b.dataset.crest));
    for (const box of boxes) if (box.isConnected) swap(box);
  }
  const schedule = () => { if (!queued) { queued = true; queueMicrotask(hydrate); } };

  new MutationObserver(schedule).observe(root, { childList: true, subtree: true });
  // Error events do not bubble: catch them on the way down.
  root.addEventListener('error', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.classList.contains('crest-img')) return;
    const box = img.closest('span.crest[data-crest]');
    if (!box) return;
    cache.markFailed(box.dataset.crest);
    fallback(box);
  }, true);
  schedule();
  return cache;
}

/** The browser's Cache Storage bucket that keeps crest bytes by path (sw.js leaves it alone on updates). */
export const CREST_STORE = 'roots-crests-v1';
const keyOf = (path) => `https://crests.rootsclub.invalid/${encodeURIComponent(path)}`;

/** get/put of crest bytes by path; null where Cache Storage is missing (old browser, not a secure page). */
function crestStore() {
  if (typeof caches === 'undefined') return null;
  return {
    async get(path) { const hit = await (await caches.open(CREST_STORE)).match(keyOf(path)); return hit ? hit.blob() : null; },
    async put(path, blob) { await (await caches.open(CREST_STORE)).put(keyOf(path), new Response(blob, { headers: { 'content-type': blob.type || 'image/png' } })); },
  };
}

/** Forgets every kept crest (sign-out: the next person on this browser must not get the team's images). */
export async function clearCrests() {
  try { if (typeof caches !== 'undefined') await caches.delete(CREST_STORE); } catch { /* nothing kept */ }
}
