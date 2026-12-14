import { describe, expect, it } from 'vitest';
import { cloneBuf, createBuf, downscale } from '../../src/core/image';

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
