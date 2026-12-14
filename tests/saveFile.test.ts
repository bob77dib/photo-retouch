import { describe, expect, it } from 'vitest';
import { saveBlob, type SaveEnv } from '../src/ui/saveFile';

const blob = new Blob(['x'], { type: 'image/png' });

function env(over: Partial<SaveEnv> = {}) {
  const calls = { shared: [] as File[][], downloaded: [] as string[] };
  const e: SaveEnv = {
    ios: true,
    canShare: () => true,
    share: async (files) => { calls.shared.push(files); },
    download: (_b, name) => { calls.downloaded.push(name); },
    ...over,
  };
  return { e, calls };
}

describe('saveBlob', () => {
  it('on an iPhone/iPad with file sharing, opens the share sheet (the only way into Photos there) and does not download', async () => {
    const { e, calls } = env();
    expect(await saveBlob(blob, 'a.png', e)).toBe('shared');
    expect(calls.shared).toHaveLength(1);
    expect(calls.shared[0][0].name).toBe('a.png');
    expect(calls.downloaded).toEqual([]);
  });

  it('on Android (or a computer) saves straight to the device without any share sheet', async () => {
    const { e, calls } = env({ ios: false });
    expect(await saveBlob(blob, 'a.png', e)).toBe('downloaded');
    expect(calls.shared).toEqual([]);
    expect(calls.downloaded).toEqual(['a.png']);
  });

  it('when the browser cannot share files, downloads', async () => {
    const { e, calls } = env({ canShare: () => false });
    expect(await saveBlob(blob, 'a.png', e)).toBe('downloaded');
    expect(calls.downloaded).toEqual(['a.png']);
  });

  it('when the user dismisses the share sheet, reports cancelled and does not download', async () => {
    const { e, calls } = env({ share: async () => { throw new DOMException('cancelled', 'AbortError'); } });
    expect(await saveBlob(blob, 'a.png', e)).toBe('cancelled');
    expect(calls.downloaded).toEqual([]);
  });

  it('when sharing fails for another reason, falls back to a download', async () => {
    const { e, calls } = env({ share: async () => { throw new Error('boom'); } });
    expect(await saveBlob(blob, 'a.png', e)).toBe('downloaded');
    expect(calls.downloaded).toEqual(['a.png']);
  });
});

describe('isIOS', () => {
  it('recognises iPhones and iPads, including iPads that report themselves as a Mac', async () => {
    const { isIOS } = await import('../src/ui/saveFile');
    expect(isIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'iPhone', 5)).toBe(true);
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(true); // iPadOS
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0)).toBe(false); // real Mac
    expect(isIOS('Mozilla/5.0 (Linux; Android 14; SM-S921N)', 'Linux armv8l', 5)).toBe(false);
  });
});
