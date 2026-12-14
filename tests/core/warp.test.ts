import { describe, expect, it } from 'vitest';
import { createBuf, type ImageBuf } from '../../src/core/image';
import type { Mask } from '../../src/core/strokes';
import { applyPushes, type Push } from '../../src/core/warp';

const N = 64;

/** Vertical stripes (period 4) so any horizontal shift changes pixels. */
function stripes(): ImageBuf {
  const b = createBuf(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const v = (x >> 1) % 2 ? 230 : 20;
      b.data[i] = v;
      b.data[i + 1] = (v + y * 3) & 255;
      b.data[i + 2] = 255 - v;
      b.data[i + 3] = 255;
    }
  }
  return b;
}

/** "Person" = the central square 16..47. */
function personMask(): Mask {
  const m: Mask = { width: N, height: N, data: new Uint8Array(N * N) };
  for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) m.data[y * N + x] = 255;
  return m;
}

const px = (b: ImageBuf, x: number, y: number) => Array.from(b.data.slice((y * N + x) * 4, (y * N + x) * 4 + 4));

describe('applyPushes', () => {
  const src = stripes();
  const mask = personMask();

  it('with no pushes returns identical bytes', () => {
    const out = applyPushes(src, [], mask);
    expect(Buffer.compare(Buffer.from(out.data), Buffer.from(src.data))).toBe(0);
  });

  it('locks the background: pixels outside the mask are byte-identical, even for a huge push', () => {
    const pushes: Push[] = [{ cx: 32, cy: 32, dx: 20, dy: -9, radius: 60 }];
    const out = applyPushes(src, pushes, mask);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (mask.data[y * N + x]) continue;
        expect(px(out, x, y)).toEqual(px(src, x, y));
      }
    }
  });

  it('keeps the background locked when the push radius reaches past the person region', () => {
    const pushes: Push[] = [{ cx: 20, cy: 20, dx: -12, dy: 0, radius: 40 }];
    const out = applyPushes(src, pushes, mask);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (mask.data[y * N + x]) continue;
        expect(px(out, x, y)).toEqual(px(src, x, y));
      }
    }
  });

  it('actually deforms the person area', () => {
    const out = applyPushes(src, [{ cx: 32, cy: 32, dx: 5, dy: 0, radius: 20 }], mask);
    let changed = 0;
    for (let y = 16; y < 48; y++) {
      for (let x = 16; x < 48; x++) {
        if (px(out, x, y).join() !== px(src, x, y).join()) changed++;
      }
    }
    expect(changed).toBeGreaterThan(50);
  });

  it('moves content in the direction of the push', () => {
    const b = createBuf(N, N, [0, 0, 0, 255]);
    for (let y = 0; y < N; y++) {
      const i = (y * N + 30) * 4;
      b.data[i] = 255; b.data[i + 1] = 255; b.data[i + 2] = 255;
    }
    const out = applyPushes(b, [{ cx: 30, cy: 32, dx: 6, dy: 0, radius: 24 }], mask);
    let best = 0, bestX = -1;
    for (let x = 0; x < N; x++) {
      const v = out.data[(32 * N + x) * 4];
      if (v > best) { best = v; bestX = x; }
    }
    expect(bestX).toBeGreaterThan(30);
  });

  it('returns a same-size buffer and does not mutate the input', () => {
    const before = Uint8ClampedArray.from(src.data);
    const out = applyPushes(src, [{ cx: 32, cy: 32, dx: 7, dy: 3, radius: 25 }], mask);
    expect(out.width).toBe(N);
    expect(out.height).toBe(N);
    expect(out.data.length).toBe(src.data.length);
    expect(Buffer.compare(Buffer.from(before), Buffer.from(src.data))).toBe(0);
  });
});
