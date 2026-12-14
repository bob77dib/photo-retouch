import { describe, expect, it } from 'vitest';
import { cloneBuf, createBuf, downscale, MAX_PIXELS, pixelLimitSize } from '../../src/core/image';

describe('ImageBuf', () => {
  it('createBuf fills every pixel with the given RGBA', () => {
    const b = createBuf(4, 2, [10, 20, 30, 255]);
    expect(b.width).toBe(4);
    expect(b.height).toBe(2);
    expect(b.data.length).toBe(32);
    expect(Array.from(b.data.slice(0, 4))).toEqual([10, 20, 30, 255]);
    expect(Array.from(b.data.slice(28, 32))).toEqual([10, 20, 30, 255]);
  });

  it('cloneBuf copies pixels into a separate buffer', () => {
    const a = createBuf(2, 2, [1, 2, 3, 4]);
    const c = cloneBuf(a);
    c.data[0] = 99;
    expect(a.data[0]).toBe(1);
    expect(c).not.toBe(a);
  });

  it('downscale shrinks the long side to maxSide, keeping aspect ratio', () => {
    const s = downscale(createBuf(2000, 1000), 1000);
    expect(s.width).toBe(1000);
    expect(s.height).toBe(500);
  });

  it('downscale of a small image returns a same-size copy, not the same object', () => {
    const src = createBuf(100, 50);
    const s = downscale(src, 1000);
    expect(s.width).toBe(100);
    expect(s.height).toBe(50);
    expect(s).not.toBe(src);
    expect(s.data).not.toBe(src.data);
  });
});

describe('pixelLimitSize', () => {
  it('leaves photos within the limit alone', () => {
    expect(pixelLimitSize(4000, 3000, MAX_PIXELS)).toBeNull(); // 12 MP
  });

  it('shrinks bigger photos under the limit, keeping the aspect ratio', () => {
    for (const [w, h] of [[5000, 4000], [8000, 6000], [9000, 12000]]) {
      const s = pixelLimitSize(w, h, MAX_PIXELS)!;
      expect(s.width * s.height).toBeLessThanOrEqual(MAX_PIXELS);
      expect(s.width * s.height).toBeGreaterThan(MAX_PIXELS * 0.97);
      expect(Math.abs(s.width / s.height - w / h)).toBeLessThan(0.01);
    }
  });

  it('MAX_PIXELS is 16 million', () => {
    expect(MAX_PIXELS).toBe(16_000_000);
  });
});
