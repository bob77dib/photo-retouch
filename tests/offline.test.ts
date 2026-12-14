import { describe, expect, it } from 'vitest';
import { listWarmUrls } from '../src/offline';

describe('listWarmUrls', () => {
  const origin = 'https://app.example';
  const urls = listWarmUrls(origin, [
    'https://app.example/assets/index-abc.js',
    'https://app.example/assets/index-abc.css?v=1#x',
    'https://cdn.other.test/lib.js',
    'https://app.example/assets/index-abc.js',
  ], '/');

  it('includes the same-origin resources the page loaded, without hashes, once each', () => {
    expect(urls).toContain('/assets/index-abc.js');
    expect(urls).toContain('/assets/index-abc.css?v=1');
    expect(urls.filter((u) => u === '/assets/index-abc.js')).toHaveLength(1);
  });

  it('never includes another origin', () => {
    expect(urls.some((u) => u.includes('cdn.other.test'))).toBe(false);
    expect(urls.every((u) => u.startsWith('/'))).toBe(true);
  });

  it('includes the page itself, the manifest, the icons and every bundled model file', () => {
    for (const u of [
      '/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png',
      '/models/selfie_multiclass_256x256.tflite', '/models/face_landmarker.task', '/models/pose_landmarker_lite.task',
      '/models/wasm/vision_wasm_internal.js', '/models/wasm/vision_wasm_internal.wasm',
      '/models/wasm/vision_wasm_module_internal.js', '/models/wasm/vision_wasm_module_internal.wasm',
    ]) expect(urls).toContain(u);
  });

  it('respects a sub-path base URL', () => {
    const sub = listWarmUrls(origin, [], '/retouch/');
    expect(sub).toContain('/retouch/');
    expect(sub).toContain('/retouch/models/face_landmarker.task');
  });
});
