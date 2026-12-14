import { describe, expect, it } from 'vitest';
import { createBuf } from '../../src/core/image';
import { applyAdjust, NEUTRAL, type Adjust } from '../../src/core/color';

const adj = (p: Partial<Adjust>): Adjust => ({ ...NEUTRAL, ...p });
const px = (b: { data: Uint8ClampedArray }, i = 0) => Array.from(b.data.slice(i * 4, i * 4 + 4));
const mean = (b: { data: Uint8ClampedArray }) => {
  let s = 0, n = 0;
  for (let i = 0; i < b.data.length; i += 4) {
    s += b.data[i] + b.data[i + 1] + b.data[i + 2];
    n += 3;
  }
  return s / n;
};

describe('applyAdjust', () => {
  const gray = createBuf(8, 8, [128, 128, 128, 255]);

  it('NEUTRAL leaves bytes identical', () => {
    const out = applyAdjust(gray, NEUTRAL);
    expect(Array.from(out.data)).toEqual(Array.from(gray.data));
  });

  it('does not mutate the input', () => {
    const src = createBuf(2, 2, [100, 100, 100, 255]);
    applyAdjust(src, adj({ exposure: 80 }));
    expect(px(src)).toEqual([100, 100, 100, 255]);
  });

  it('exposure +50 brightens and -50 darkens', () => {
    expect(mean(applyAdjust(gray, adj({ exposure: 50 })))).toBeGreaterThan(mean(gray));
    expect(mean(applyAdjust(gray, adj({ exposure: -50 })))).toBeLessThan(mean(gray));
  });

  it('saturation -100 makes a colored pixel gray', () => {
    const out = applyAdjust(createBuf(1, 1, [200, 100, 50, 255]), adj({ saturation: -100 }));
    const [r, g, b] = px(out);
    expect(r).toBe(g);
    expect(g).toBe(b);
  });

  it('temperature +50 raises red and lowers blue', () => {
    const out = applyAdjust(gray, adj({ temperature: 50 }));
    expect(out.data[0]).toBeGreaterThan(128);
    expect(out.data[2]).toBeLessThan(128);
  });

  it('contrast +50 pushes bright up and dark down', () => {
    const bright = applyAdjust(createBuf(1, 1, [200, 200, 200, 255]), adj({ contrast: 50 }));
    const dark = applyAdjust(createBuf(1, 1, [60, 60, 60, 255]), adj({ contrast: 50 }));
    expect(bright.data[0]).toBeGreaterThan(200);
    expect(dark.data[0]).toBeLessThan(60);
  });

  it('preserves alpha', () => {
    const out = applyAdjust(createBuf(1, 1, [100, 100, 100, 77]), adj({ exposure: 40, saturation: 30 }));
    expect(out.data[3]).toBe(77);
  });
});
