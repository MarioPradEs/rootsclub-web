// Real crests in the page: every `<span class="crest" data-crest="<path>">` that ui.js shield() / leagueLogo() drew
// without a known URL gets its signed URL (one batched createSignedUrls per render) and the image swapped in; an image
// that fails to load goes back to the initials shield (a league logo is removed). No inline handlers: one observer
// and one capturing error listener on the app root.
import { createCrestCache } from './logic/crests.js';
import { useCrestUrls, initialsShield, crestImg } from './ui.js';

/** Wires crests under [root] for [backend] (its crestUrls(paths, seconds) signs; without it the shields stay). */
export function installCrests(root, backend) {
  if (!root || typeof backend?.crestUrls !== 'function') { useCrestUrls(null); return null; }
  const cache = createCrestCache({ sign: (paths, seconds) => backend.crestUrls(paths, seconds) });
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
