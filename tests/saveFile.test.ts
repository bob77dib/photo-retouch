import { describe, expect, it } from 'vitest';
import { saveBlob, type SaveEnv } from '../src/ui/saveFile';

const blob = new Blob(['x'], { type: 'image/png' });

function env(over: Partial<SaveEnv> = {}) {
  const calls = { shared: [] as File[][], downloaded: [] as string[] };
  const e: SaveEnv = {
    coarsePointer: true,
    canShare: () => true,
    share: async (files) => { calls.shared.push(files); },
    download: (_b, name) => { calls.downloaded.push(name); },
    ...over,
  };
  return { e, calls };
}

describe('saveBlob', () => {
  it('on a phone with file sharing, opens the share sheet (so it can go to Photos) and does not download', async () => {
    const { e, calls } = env();
    expect(await saveBlob(blob, 'a.png', e)).toBe('shared');
    expect(calls.shared).toHaveLength(1);
    expect(calls.shared[0][0].name).toBe('a.png');
    expect(calls.downloaded).toEqual([]);
  });

  it('on a desktop (fine pointer) just downloads', async () => {
    const { e, calls } = env({ coarsePointer: false });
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
