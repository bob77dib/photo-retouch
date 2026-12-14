import { describe, expect, it } from 'vitest';
import { createBuf, type ImageBuf } from '../../src/core/image';
import { rasterizeStrokes, type Mask, type Stroke } from '../../src/core/strokes';
import { applyMosaic } from '../../src/core/mosaic';

const dot = (x: number, y: number, radius: number, erase = false): Stroke => ({
  points: [{ x, y }],
  radius,
  erase,
});
const at = (m: Mask, x: number, y: number) => m.data[y * m.width + x];
const fillRatio = (m: Mask) => m.data.reduce((s, v) => s + (v ? 1 : 0), 0) / m.data.length;

function noise(w: number, h: number): ImageBuf {
  const b = createBuf(w, h);
  let s = 12345;
  for (let i = 0; i < b.data.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    b.data[i] = i % 4 === 3 ? 255 : s & 255;
  }
  return b;
}

describe('rasterizeStrokes', () => {
  it('paints a dot at its center and leaves far pixels empty', () => {
    const m = rasterizeStrokes([dot(0.5, 0.5, 0.1)], 100, 100);
    expect(at(m, 50, 50)).toBe(255);
    expect(at(m, 0, 0)).toBe(0);
  });

  it('erase strokes remove earlier paint', () => {
    const m = rasterizeStrokes([dot(0.5, 0.5, 0.1), dot(0.5, 0.5, 0.1, true)], 100, 100);
    expect(at(m, 50, 50)).toBe(0);
  });

  it('is resolution independent (same fill ratio at 100px and 200px)', () => {
    const a = fillRatio(rasterizeStrokes([dot(0.5, 0.5, 0.1)], 100, 100));
    const b = fillRatio(rasterizeStrokes([dot(0.5, 0.5, 0.1)], 200, 200));
    expect(Math.abs(a - b)).toBeLessThan(0.02);
    expect(a).toBeGreaterThan(0.02);
  });

  it('connects points of a stroke into a line', () => {
    const s: Stroke = { points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }], radius: 0.03, erase: false };
    const m = rasterizeStrokes([s], 100, 100);
    expect(at(m, 50, 50)).toBe(255);
  });

  it('does not throw for coordinates outside the image', () => {
    const s: Stroke = { points: [{ x: -0.5, y: 1.5 }, { x: 2, y: -1 }], radius: 0.2, erase: false };
    expect(() => rasterizeStrokes([s], 50, 50)).not.toThrow();
  });
});

describe('applyMosaic', () => {
  it('makes every 8x8 block uniform when the whole image is masked', () => {
    const img = noise(64, 64);
    const full: Mask = { width: 64, height: 64, data: new Uint8Array(64 * 64).fill(255) };
    const out = applyMosaic(img, full, 8);
    for (let by = 0; by < 64; by += 8) {
      for (let bx = 0; bx < 64; bx += 8) {
        const first = Array.from(out.data.slice((by * 64 + bx) * 4, (by * 64 + bx) * 4 + 3));
        for (let y = by; y < by + 8; y++) {
          for (let x = bx; x < bx + 8; x++) {
            const i = (y * 64 + x) * 4;
            expect(Array.from(out.data.slice(i, i + 3))).toEqual(first);
          }
        }
      }
    }
  });

  it('is byte-identical to the input for an empty mask', () => {
    const img = noise(32, 32);
    const out = applyMosaic(img, { width: 32, height: 32, data: new Uint8Array(32 * 32) }, 8);
    expect(Buffer.compare(Buffer.from(out.data), Buffer.from(img.data))).toBe(0);
  });

  it('leaves pixels outside a partial mask untouched and uniform inside each block', () => {
    const img = noise(64, 64);
    const mask = rasterizeStrokes([dot(0.5, 0.5, 0.2)], 64, 64);
    const out = applyMosaic(img, mask, 8);
    const blockColor = new Map<string, string>();
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const i = (y * 64 + x) * 4;
        const rgb = Array.from(out.data.slice(i, i + 3)).join(',');
        if (!mask.data[y * 64 + x]) {
          expect(rgb).toBe(Array.from(img.data.slice(i, i + 3)).join(','));
        } else {
          const key = `${Math.floor(x / 8)},${Math.floor(y / 8)}`;
          expect(blockColor.get(key) ?? rgb).toBe(rgb);
          blockColor.set(key, rgb);
        }
      }
    }
    expect(blockColor.size).toBeGreaterThan(0);
  });

  it('handles a block larger than the image (one color, no throw)', () => {
    const img = noise(20, 10);
    const full: Mask = { width: 20, height: 10, data: new Uint8Array(200).fill(255) };
    const out = applyMosaic(img, full, 1000);
    const first = Array.from(out.data.slice(0, 3));
    for (let i = 0; i < out.data.length; i += 4) {
      expect(Array.from(out.data.slice(i, i + 3))).toEqual(first);
    }
  });

  it('does not mutate the input', () => {
    const img = noise(16, 16);
    const copy = Uint8ClampedArray.from(img.data);
    applyMosaic(img, { width: 16, height: 16, data: new Uint8Array(256).fill(255) }, 4);
    expect(Buffer.compare(Buffer.from(copy), Buffer.from(img.data))).toBe(0);
  });
});
