import { describe, expect, it } from 'vitest';
import { createBuf, type ImageBuf } from '../../src/core/image';
import { applyLook, applyTemplate, autoLevels, DEFAULT_INTENSITY, defaultIntensityOf, LIGHT_CENTER, TEMPLATES, type Look } from '../../src/core/templates';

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
  it('has the five basic templates first, then the nine photo looks, with a default intensity of 70', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual([
      'auto', 'portrait', 'landscape', 'food', 'warm',
      'icecream', 'g12', 'flashwhite', 'spotlight', 'deepflash', 'softflash', 'mattefilm', 'natural', 'cinema',
    ]);
    expect(DEFAULT_INTENSITY).toBe(70);
  });

  it('photo looks start at 100% (the strength they were measured at); basic templates at 70%', () => {
    expect(defaultIntensityOf('warm')).toBe(70);
    for (const id of ['icecream', 'g12', 'cinema']) expect(defaultIntensityOf(id)).toBe(100);
    expect(defaultIntensityOf('no-such-template')).toBe(70);
  });

  it('every photo look has three 17-point rising curves, a 3x3 matrix and a light falloff', () => {
    const looks = TEMPLATES.filter((t) => t.look);
    expect(looks).toHaveLength(9);
    for (const t of looks) {
      const l = t.look!;
      expect(l.curves).toHaveLength(3);
      for (const c of l.curves) {
        expect(c).toHaveLength(17);
        for (let i = 1; i < 17; i++) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1]);
      }
      expect(l.matrix).toHaveLength(9);
      expect(l.falloff).toBeGreaterThanOrEqual(0);
      expect(l.falloff).toBeLessThan(0.6);
    }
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

const IDENTITY: Look = {
  curves: [0, 1, 2].map(() => Array.from({ length: 17 }, (_, i) => (i * 255) / 16)) as Look['curves'],
  matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  falloff: 0,
};

describe('applyLook', () => {
  const flat = (w: number, h: number, rgb: [number, number, number]) => createBuf(w, h, [...rgb, 255]);
  const px = (b: ImageBuf, x: number, y: number) => Array.from(b.data.slice((y * b.width + x) * 4, (y * b.width + x) * 4 + 4));

  it('an identity look leaves the picture unchanged', () => {
    const img = sample();
    expect(meanAbsDiff(applyLook(img, IDENTITY), img)).toBeLessThan(0.6);
  });

  it('maps each channel through its own curve', () => {
    const half: Look = { ...IDENTITY, curves: [IDENTITY.curves[0].map((v) => v / 2), IDENTITY.curves[1], IDENTITY.curves[2]] as Look['curves'] };
    const out = applyLook(flat(4, 4, [200, 100, 50]), half);
    const [r, g, b, a] = px(out, 1, 1);
    expect(r).toBeCloseTo(100, -0.5);
    expect(g).toBeCloseTo(100, -0.5);
    expect(b).toBeCloseTo(50, -0.5);
    expect(a).toBe(255);
  });

  it('mixes channels with the matrix (rows = output channels)', () => {
    const swap: Look = { ...IDENTITY, matrix: [0, 0, 1, 0, 1, 0, 1, 0, 0] }; // swap red and blue
    expect(px(applyLook(flat(2, 2, [200, 100, 50]), swap), 0, 0).slice(0, 3)).toEqual([50, 100, 200]);
  });

  it('the light falloff keeps the light centre and darkens the far corners, the same at any resolution', () => {
    const lit: Look = { ...IDENTITY, falloff: 0.4 };
    for (const side of [50, 200]) {
      const out = applyLook(flat(side, side, [160, 160, 160]), lit);
      const cx = Math.round(LIGHT_CENTER.x * (side - 1)), cy = Math.round(LIGHT_CENTER.y * (side - 1));
      expect(Math.abs(px(out, cx, cy)[0] - 160)).toBeLessThanOrEqual(2);
      const corner = px(out, 0, 0)[0];
      // top-left corner: r2 = (0.5^2 + 0.6^2) / 0.5 = 1.22 -> gain 1 - 0.4 * 1.22 = 0.512
      expect(Math.abs(corner - 160 * 0.512)).toBeLessThanOrEqual(3);
    }
  });

  it('does not mutate the input', () => {
    const img = sample();
    const before = Uint8ClampedArray.from(img.data);
    applyLook(img, { ...IDENTITY, falloff: 0.3, matrix: [0.9, 0.1, 0, 0, 1, 0, 0, 0.2, 0.8] });
    expect(Buffer.compare(Buffer.from(before), Buffer.from(img.data))).toBe(0);
  });
});
