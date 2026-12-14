import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { categoriesToMask, choosePerson, keepComponentsAt, MODEL_FILES } from '../../src/person/analyzer';

const root = join(__dirname, '..', '..');

describe('bundled models (no external calls)', () => {
  it('has every model file under public/models, non-trivially sized', () => {
    for (const f of [MODEL_FILES.segmenter, MODEL_FILES.face, MODEL_FILES.pose]) {
      const p = join(root, 'public', MODEL_FILES.dir, f);
      expect(existsSync(p), p).toBe(true);
      expect(statSync(p).size).toBeGreaterThan(1_000_000);
    }
    expect(existsSync(join(root, 'public', MODEL_FILES.dir, MODEL_FILES.wasmDir, 'vision_wasm_internal.wasm'))).toBe(true);
  });

  it('the MediaPipe wrapper contains no http(s) address', () => {
    const src = readFileSync(join(root, 'src', 'person', 'mediapipe.ts'), 'utf8');
    expect(src).not.toMatch(/https?:\/\//);
  });
});

describe('categoriesToMask', () => {
  it('marks every non-background category as person (255) and background as 0', () => {
    const m = categoriesToMask(new Uint8Array([0, 1, 2, 0, 5, 0]), 3, 2);
    expect(m.width).toBe(3);
    expect(m.height).toBe(2);
    expect(Array.from(m.data)).toEqual([0, 255, 255, 0, 255, 0]);
  });
});

describe('choosePerson', () => {
  const face = (cx: number, cy: number, half: number) => [
    { x: cx - half, y: cy - half }, { x: cx + half, y: cy + half }, { x: cx, y: cy },
  ];
  const pose = (cx: number, top: number, bottom: number, half: number) =>
    Array.from({ length: 33 }, (_, i) => ({
      x: cx + (i % 2 ? half : -half),
      y: i < 16 ? top : bottom,
      visibility: 1,
    }));

  it('returns nothing when nothing was detected', () => {
    expect(choosePerson([], [])).toEqual({});
  });

  it('picks the largest pose and the face nearest to that pose', () => {
    const small = pose(0.2, 0.3, 0.5, 0.05);
    const big = pose(0.7, 0.1, 0.9, 0.15);
    const faceOfSmall = face(0.2, 0.3, 0.03);
    const faceOfBig = face(0.7, 0.1, 0.05);
    const r = choosePerson([faceOfSmall, faceOfBig], [small, big]);
    expect(r.pose).toBe(big);
    expect(r.face).toBe(faceOfBig);
  });

  it('with faces only, picks the largest face', () => {
    const a = face(0.3, 0.3, 0.05);
    const b = face(0.7, 0.3, 0.1);
    expect(choosePerson([a, b], []).face).toBe(b);
    expect(choosePerson([a, b], []).pose).toBeUndefined();
  });

  it('with a pose only, returns just the pose', () => {
    const p = pose(0.5, 0.2, 0.8, 0.1);
    const r = choosePerson([], [p]);
    expect(r.pose).toBe(p);
    expect(r.face).toBeUndefined();
  });
});

describe('keepComponentsAt (retouch only the chosen person, not their neighbour)', () => {
  // 10x4 mask: blob A at x 0..2, blob B at x 6..9, separated by empty columns
  const make = () => {
    const w = 10, h = 4, data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x <= 2 || x >= 6) data[y * w + x] = 255;
    return { width: w, height: h, data };
  };
  const columns = (m: { width: number; height: number; data: Uint8Array }) =>
    [...new Set(Array.from(m.data).flatMap((v, i) => (v ? [i % m.width] : [])))];

  it('keeps only the blob that holds the chosen person\'s landmarks', () => {
    const m = keepComponentsAt(make(), [{ x: 0.15, y: 0.5 }]);
    expect(columns(m)).toEqual([0, 1, 2]);
  });

  it('keeps every blob that has a landmark in it', () => {
    const m = keepComponentsAt(make(), [{ x: 0.1, y: 0.5 }, { x: 0.8, y: 0.5 }]);
    expect(columns(m)).toEqual([0, 1, 2, 6, 7, 8, 9]);
  });

  it('falls back to the largest blob when no landmark lands on the mask', () => {
    const m = keepComponentsAt(make(), [{ x: 0.5, y: 0.5 }]);
    expect(columns(m)).toEqual([6, 7, 8, 9]);
  });

  it('ignores landmarks outside the picture and does not modify its input', () => {
    const input = make();
    const before = Uint8Array.from(input.data);
    const m = keepComponentsAt(input, [{ x: -0.5, y: 2 }, { x: 0.1, y: 0.5 }]);
    expect(columns(m)).toEqual([0, 1, 2]);
    expect(Array.from(input.data)).toEqual(Array.from(before));
  });

  it('returns an empty mask for an empty mask', () => {
    const m = keepComponentsAt({ width: 3, height: 3, data: new Uint8Array(9) }, [{ x: 0.5, y: 0.5 }]);
    expect(m.data.every((v) => v === 0)).toBe(true);
  });
});
