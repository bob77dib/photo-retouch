import { describe, expect, it } from 'vitest';
import { createBuf, type ImageBuf } from '../../src/core/image';
import { applyTemplate, autoLevels, DEFAULT_INTENSITY, TEMPLATES } from '../../src/core/templates';

/** Low-contrast tinted gradient with a colored patch, so every template has something to change. */
function sample(): ImageBuf {
  const w = 32, h = 32;
  const b = createBuf(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = 60 + (x / (w - 1)) * 120; // 60..180
      b.data[i] = v + 15;
      b.data[i + 1] = v;
      b.data[i + 2] = v - 15;
      b.data[i + 3] = 255;
    }
  }
  for (let y = 4; y < 12; y++) {
    for (let x = 4; x < 12; x++) {
      const i = (y * w + x) * 4;
      b.data[i] = 200; b.data[i + 1] = 90; b.data[i + 2] = 60;
    }
  }
  return b;
}

const same = (a: ImageBuf, b: ImageBuf) => Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;
const meanAbsDiff = (a: ImageBuf, b: ImageBuf) => {
  let s = 0;
  for (let i = 0; i < a.data.length; i++) s += Math.abs(a.data[i] - b.data[i]);
  return s / a.data.length;
};

describe('TEMPLATES', () => {
  it('has the five templates in order and a default intensity of 70', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(['auto', 'portrait', 'landscape', 'food', 'warm']);
    expect(DEFAULT_INTENSITY).toBe(70);
  });
});

describe('applyTemplate', () => {
  const img = sample();

  for (const t of TEMPLATES) {
    it(`${t.id}: intensity 0 is byte-identical to the original`, () => {
      expect(same(applyTemplate(img, t, 0), img)).toBe(true);
    });

    it(`${t.id}: intensity 100 visibly changes the image`, () => {
      expect(meanAbsDiff(applyTemplate(img, t, 100), img)).toBeGreaterThan(1);
    });

    it(`${t.id}: effect grows monotonically with intensity`, () => {
      const d25 = meanAbsDiff(applyTemplate(img, t, 25), img);
      const d50 = meanAbsDiff(applyTemplate(img, t, 50), img);
      const d100 = meanAbsDiff(applyTemplate(img, t, 100), img);
      expect(d25).toBeLessThan(d50);
      expect(d50).toBeLessThan(d100);
    });
  }

  it('clamps intensity to 0..100', () => {
    const t = TEMPLATES[3];
    expect(same(applyTemplate(img, t, 150), applyTemplate(img, t, 100))).toBe(true);
    expect(same(applyTemplate(img, t, -10), applyTemplate(img, t, 0))).toBe(true);
  });

  it('does not mutate the input', () => {
    const before = Uint8ClampedArray.from(img.data);
    applyTemplate(img, TEMPLATES[0], 100);
    expect(Buffer.compare(Buffer.from(before), Buffer.from(img.data))).toBe(0);
  });
});

describe('autoLevels', () => {
  it('stretches a narrow tonal range to nearly full range', () => {
    const b = createBuf(16, 16);
    for (let i = 0; i < 256; i++) {
      const v = 128 + (i / 255) * 32; // 128..160
      b.data[i * 4] = v; b.data[i * 4 + 1] = v; b.data[i * 4 + 2] = v; b.data[i * 4 + 3] = 255;
    }
    const out = autoLevels(b);
    let min = 255, max = 0;
    for (let i = 0; i < out.data.length; i += 4) {
      min = Math.min(min, out.data[i]);
      max = Math.max(max, out.data[i]);
    }
    expect(min).toBeLessThanOrEqual(10);
    expect(max).toBeGreaterThanOrEqual(245);
  });

  it('leaves a flat single-color image unchanged without NaN', () => {
    const b = createBuf(8, 8, [90, 120, 150, 255]);
    const out = autoLevels(b);
    expect(same(out, b)).toBe(true);
  });
});
