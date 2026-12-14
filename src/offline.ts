import { MODEL_FILES } from './person/analyzer';

const WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];

/**
 * Same-origin URLs to keep for offline use: what the page already loaded, the page itself,
 * the manifest and icons, and every bundled AI model file. Pure; no network.
 */
export function listWarmUrls(origin: string, loadedResourceUrls: string[], baseUrl: string): string[] {
  const out = new Set<string>();
  for (const raw of loadedResourceUrls) {
    try {
      const u = new URL(raw, origin);
      if (u.origin === origin) out.add(u.pathname + u.search);
    } catch { /* ignore unparsable entries */ }
  }
  out.add(baseUrl);
  out.add(`${baseUrl}manifest.webmanifest`);
  out.add(`${baseUrl}icons/icon-192.png`);
  out.add(`${baseUrl}icons/icon-512.png`);
  const models = `${baseUrl}${MODEL_FILES.dir}`;
  for (const f of [MODEL_FILES.segmenter, MODEL_FILES.face, MODEL_FILES.pose]) out.add(`${models}${f}`);
  for (const f of WASM_FILES) out.add(`${models}${MODEL_FILES.wasmDir}/${f}`);
  return [...out];
}

/**
 * Registers the service worker, then downloads everything the app needs through it once,
 * so the app and its models also open with no network. Marks <html data-offline-ready="true"> when done.
 */
export async function registerOffline(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await Promise.race([
      new Promise<void>((r) => navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true })),
      new Promise<void>((r) => setTimeout(r, 4000)),
    ]);
  }
  if (!navigator.serviceWorker.controller) return; // not controlled yet: fetches would bypass the cache
  const loaded = performance.getEntriesByType('resource').map((e) => e.name);
  const urls = listWarmUrls(location.origin, loaded, base);
  await Promise.all(urls.map((u) => fetch(u).then((r) => r.arrayBuffer()).catch(() => undefined)));
  document.documentElement.dataset.offlineReady = 'true';
}
