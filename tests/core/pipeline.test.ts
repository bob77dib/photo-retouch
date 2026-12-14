import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBuf, type ImageBuf } from '../../src/core/image';
import type { Mask, Stroke } from '../../src/core/strokes';
import { defaultState, render, type EditState } from '../../src/pipeline';
import { createStore } from '../../src/state';
import { NEUTRAL_PERSON } from '../../src/person/params';
import { doll } from '../helpers/doll';

function photo(w: number, h: number): ImageBuf {
  const b = createBuf(w, h);
  let s = 7;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const base = 60 + (x / w) * 120;
      b.data[i] = base + (s & 15);
      b.data[i + 1] = base - 10 + ((s >> 4) & 15);
      b.data[i + 2] = base + 10 + ((s >> 8) & 15);
      b.data[i + 3] = 255;
    }
  }
  return b;
}
const same = (a: ImageBuf, b: ImageBuf) => Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;
const withState = (patch: Partial<EditState>): EditState => ({ ...defaultState(), ...patch });
const dot = (x: number, y: number, radius: number): Stroke => ({ points: [{ x, y }], radius, erase: false });

describe('render', () => {
  const img = photo(64, 64);

  it('default state returns the original bytes (and a copy)', () => {
    const out = render(img, defaultState());
    expect(same(out, img)).toBe(true);
    expect(out.data).not.toBe(img.data);
  });

  it('template at intensity 0 is identical, at 100 it differs', () => {
    const at = (n: number) =>
      render(img, withState({ templateId: 'warm', intensities: { warm: n } }));
    expect(same(at(0), img)).toBe(true);
    expect(same(at(100), img)).toBe(false);
  });

  it('uses the default intensity 70 when a template has none stored', () => {
    const implicit = render(img, withState({ templateId: 'food' }));
    const explicit = render(img, withState({ templateId: 'food', intensities: { food: 70 } }));
    expect(same(implicit, explicit)).toBe(true);
  });

  it('manual adjust is applied on top of the template', () => {
    const base = render(img, withState({ templateId: 'warm' }));
    const more = render(img, withState({ templateId: 'warm', adjust: { exposure: 40, contrast: 0, temperature: 0, saturation: 0 } }));
    expect(same(base, more)).toBe(false);
  });

  it('person params without person data are ignored without throwing', () => {
    const out = render(img, withState({ person: { ...NEUTRAL_PERSON, waist: 100, jaw: 100 } }));
    expect(same(out, img)).toBe(true);
  });

  it('person warp changes only inside the person mask', () => {
    const w = 200, h = 300;
    const big = photo(w, h);
    const mask: Mask = { width: w, height: h, data: new Uint8Array(w * h) };
    for (let y = 60; y < 270; y++) for (let x = 40; x < 160; x++) mask.data[y * w + x] = 255;
    const out = render(
      big,
      withState({ person: { ...NEUTRAL_PERSON, waist: 100, arm: 100 } }),
      { mask, landmarks: doll() },
    );
    let changedInside = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const diff = out.data[i] !== big.data[i] || out.data[i + 1] !== big.data[i + 1] || out.data[i + 2] !== big.data[i + 2];
        if (!mask.data[y * w + x]) expect(diff).toBe(false);
        else if (diff) changedInside++;
      }
    }
    expect(changedInside).toBeGreaterThan(0);
  });

  it('person brush strokes edit the mask: erased area is not warped', () => {
    const w = 200, h = 300;
    const big = photo(w, h);
    const mask: Mask = { width: w, height: h, data: new Uint8Array(w * h).fill(255) };
    const eraseAll: Stroke = { points: [{ x: 0.5, y: 0.5 }], radius: 2, erase: true };
    const out = render(
      big,
      withState({ person: { ...NEUTRAL_PERSON, waist: 100 }, personMaskStrokes: [eraseAll] }),
      { mask, landmarks: doll() },
    );
    expect(same(out, big)).toBe(true);
  });

  it('a mask of a different resolution is resized to the image', () => {
    const w = 200, h = 300;
    const big = photo(w, h);
    const small: Mask = { width: 20, height: 30, data: new Uint8Array(20 * 30) };
    for (let y = 6; y < 27; y++) for (let x = 4; x < 16; x++) small.data[y * 20 + x] = 255;
    const out = render(big, withState({ person: { ...NEUTRAL_PERSON, waist: 100 } }), { mask: small, landmarks: doll() });
    expect(out.width).toBe(w);
    expect(out.height).toBe(h);
    expect(same(out, big)).toBe(false);
  });

  it('mosaic strokes make masked areas uniform within blocks and leave the rest alone', () => {
    const out = render(img, withState({ mosaicStrokes: [dot(0.5, 0.5, 0.2)], mosaicBlock: 125 })); // 125/1000*64 = 8px
    // untouched corner
    expect(Array.from(out.data.slice(0, 4))).toEqual(Array.from(img.data.slice(0, 4)));
    // the center pixel and its right neighbour in the same 8px block share a color
    const c = (31 * 64 + 33) * 4;
    const d = (31 * 64 + 34) * 4;
    expect(Array.from(out.data.slice(c, c + 3))).toEqual(Array.from(out.data.slice(d, d + 3)));
    expect(same(out, img)).toBe(false);
  });

  it('keeps the mosaic region proportional at a different resolution', () => {
    const state = withState({ mosaicStrokes: [dot(0.5, 0.5, 0.2)], mosaicBlock: 60 });
    const ratio = (b: ImageBuf) => {
      const o = render(b, state);
      let n = 0;
      for (let i = 0; i < o.data.length; i += 4) {
        if (o.data[i] !== b.data[i] || o.data[i + 1] !== b.data[i + 1] || o.data[i + 2] !== b.data[i + 2]) n++;
      }
      return n / (b.width * b.height);
    };
    expect(Math.abs(ratio(photo(64, 64)) - ratio(photo(128, 128)))).toBeLessThan(0.08);
    expect(ratio(photo(64, 64))).toBeGreaterThan(0.05);
  });
});

describe('createStore', () => {
  it('undo walks back through set() calls and reset returns to the default state', () => {
    const store = createStore(defaultState());
    store.set({ templateId: 'warm' });
    store.set({ intensities: { warm: 30 } });
    expect(store.get().intensities.warm).toBe(30);
    store.undo();
    expect(store.get().intensities).toEqual({});
    store.undo();
    expect(store.get()).toEqual(defaultState());

    store.set({ templateId: 'food' });
    store.reset();
    expect(store.get()).toEqual(defaultState());
  });

  it('keeps per-template intensities separate', () => {
    const store = createStore(defaultState());
    store.set({ templateId: 'warm', intensities: { ...store.get().intensities, warm: 30 } });
    store.set({ templateId: 'food', intensities: { ...store.get().intensities, food: 90 } });
    store.set({ templateId: 'warm' });
    expect(store.get().intensities.warm).toBe(30);
    expect(store.get().intensities.food).toBe(90);
  });

  it('does not mutate previous states and notifies subscribers until unsubscribed', () => {
    const store = createStore(defaultState());
    const first = store.get();
    let calls = 0;
    const off = store.subscribe(() => { calls++; });
    store.set({ templateId: 'warm' });
    expect(first.templateId).toBeNull();
    expect(calls).toBe(1);
    store.undo();
    expect(calls).toBe(2);
    off();
    store.set({ templateId: 'food' });
    expect(calls).toBe(2);
  });

  it('undo with nothing to undo does nothing', () => {
    const store = createStore(defaultState());
    expect(() => store.undo()).not.toThrow();
    expect(store.get()).toEqual(defaultState());
  });
});

describe('createStore coalescing', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('rapid sets with the same key undo in a single step', () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    for (const v of [10, 20, 30, 40]) {
      store.set({ adjust: { ...store.get().adjust, exposure: v } }, 'adj-exposure');
      vi.advanceTimersByTime(50);
    }
    expect(store.get().adjust.exposure).toBe(40);
    store.undo();
    expect(store.get().adjust.exposure).toBe(0);
  });

  it('a pause longer than the window starts a new undo step', () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    store.set({ adjust: { ...store.get().adjust, exposure: 10 } }, 'adj-exposure');
    vi.advanceTimersByTime(2000);
    store.set({ adjust: { ...store.get().adjust, exposure: 50 } }, 'adj-exposure');
    store.undo();
    expect(store.get().adjust.exposure).toBe(10);
  });

  it('a different key never merges', () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    store.set({ adjust: { ...store.get().adjust, exposure: 10 } }, 'adj-exposure');
    store.set({ adjust: { ...store.get().adjust, contrast: 10 } }, 'adj-contrast');
    store.undo();
    expect(store.get().adjust).toEqual({ exposure: 10, contrast: 0, temperature: 0, saturation: 0 });
  });
});

describe('mosaic cell size has a floor (so ID numbers / plates cannot stay readable)', () => {
  it('even at the smallest slider value, cells are at least 6px', () => {
    const noisy = photo(64, 64);
    const wide: Stroke = { points: [{ x: 0.5, y: 0.5 }], radius: 0.8, erase: false };
    const out = render(noisy, withState({ mosaicStrokes: [wide], mosaicBlock: 1 }));
    // 6px grid: pixels (30..35, 30..35) are one cell
    const at = (x: number, y: number) => Array.from(out.data.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 3)).join(',');
    for (const [x, y] of [[30, 30], [35, 35], [30, 35], [35, 30]]) expect(at(x, y)).toBe(at(32, 32));
  });
});
