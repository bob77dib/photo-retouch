import { describe, expect, it } from 'vitest';
import { rasterizeStrokes, resizeMask, type Mask, type Stroke } from '../../src/core/strokes';

const full = (w: number, h: number): Mask => ({ width: w, height: h, data: new Uint8Array(w * h).fill(255) });
const dot = (x: number, y: number, radius: number, erase: boolean): Stroke => ({ points: [{ x, y }], radius, erase });

describe('rasterizeStrokes with a base mask', () => {
  it('starts from the base: an erase stroke clears a hole in a full mask, the rest stays', () => {
    const m = rasterizeStrokes([dot(0.5, 0.5, 0.1, true)], 100, 100, full(100, 100));
    expect(m.data[50 * 100 + 50]).toBe(0);
    expect(m.data[5 * 100 + 5]).toBe(255);
  });

  it('does not modify the base mask it was given', () => {
    const base = full(20, 20);
    rasterizeStrokes([dot(0.5, 0.5, 0.3, true)], 20, 20, base);
    expect(base.data.every((v) => v === 255)).toBe(true);
  });
});

describe('resizeMask', () => {
  it('scales a mask up with nearest neighbour', () => {
    const m: Mask = { width: 2, height: 2, data: new Uint8Array([255, 0, 0, 255]) };
    const r = resizeMask(m, 4, 4);
    expect(r.width).toBe(4);
    expect(r.height).toBe(4);
    expect(Array.from(r.data)).toEqual([
      255, 255, 0, 0,
      255, 255, 0, 0,
      0, 0, 255, 255,
      0, 0, 255, 255,
    ]);
  });

  it('returns a copy when the size is unchanged', () => {
    const m = full(3, 3);
    const r = resizeMask(m, 3, 3);
    expect(r).not.toBe(m);
    expect(r.data).not.toBe(m.data);
    expect(Array.from(r.data)).toEqual(Array.from(m.data));
  });
});
