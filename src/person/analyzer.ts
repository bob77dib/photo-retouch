import type { ImageBuf } from '../core/image';
import { createMask, type Mask } from '../core/strokes';
import type { PersonLandmarks } from './params';

/** What the person analysis found in a photo. Landmarks are 0..1 fractions; the mask is at analysis resolution. */
export interface PersonData {
  mask: Mask;
  landmarks: PersonLandmarks;
}

export interface PersonAnalyzer {
  /** Resolves to null when no person is found. */
  analyze(img: ImageBuf): Promise<PersonData | null>;
}

/** Locations of the bundled AI model files, relative to the app's base URL (public/models/). */
export const MODEL_FILES = {
  dir: 'models/',
  segmenter: 'selfie_multiclass_256x256.tflite',
  face: 'face_landmarker.task',
  pose: 'pose_landmarker_lite.task',
  wasmDir: 'wasm',
} as const;

/** Category mask from the segmenter (0 = background) to a person mask (0 / 255). */
export function categoriesToMask(categories: Uint8Array, width: number, height: number): Mask {
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = categories[i] !== 0 ? 255 : 0;
  return { width, height, data };
}

type Pt = { x: number; y: number };
type PosePt = Pt & { visibility: number };

const bboxArea = (pts: Pt[]) => {
  if (pts.length === 0) return 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  return (x1 - x0) * (y1 - y0);
};
const centroid = (pts: Pt[]): Pt => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

/**
 * With several people in the photo, retouch the largest one: the biggest pose, plus the face
 * nearest to that pose's nose. With no pose, the biggest face. Either part may be missing.
 */
export function choosePerson(
  faces: Pt[][],
  poses: PosePt[][],
): { face?: Pt[]; pose?: PosePt[] } {
  const out: { face?: Pt[]; pose?: PosePt[] } = {};
  if (poses.length > 0) {
    out.pose = poses.reduce((best, p) =>
      bboxArea(p.filter((q) => q.visibility >= 0.5)) > bboxArea(best.filter((q) => q.visibility >= 0.5)) ? p : best);
  }
  if (faces.length > 0) {
    if (out.pose && out.pose[0]) {
      const nose = out.pose[0];
      out.face = faces.reduce((best, f) => {
        const d = (face: Pt[]) => Math.hypot(centroid(face).x - nose.x, centroid(face).y - nose.y);
        return d(f) < d(best) ? f : best;
      });
    } else {
      out.face = faces.reduce((best, f) => (bboxArea(f) > bboxArea(best) ? f : best));
    }
  }
  return out;
}

/**
 * Keeps only the connected blobs of a person mask that contain one of the chosen person's
 * landmarks (0..1 fractions), so the person standing next to them is not reshaped too.
 * If no landmark lands on the mask, keeps the largest blob. Never modifies its input.
 */
export function keepComponentsAt(mask: Mask, points: Pt[]): Mask {
  const { width: w, height: h, data } = mask;
  const labels = new Int32Array(w * h);
  const sizes: number[] = [0];
  const stack: number[] = [];
  let n = 0;
  for (let i = 0; i < data.length; i++) {
    if (!data[i] || labels[i]) continue;
    n++;
    let size = 0;
    labels[i] = n;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop()!;
      size++;
      const x = p % w;
      const push = (q: number) => { if (data[q] && !labels[q]) { labels[q] = n; stack.push(q); } };
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w);
      if (p < data.length - w) push(p + w);
    }
    sizes[n] = size;
  }

  const keep = new Set<number>();
  for (const pt of points) {
    if (!(pt.x >= 0 && pt.x <= 1 && pt.y >= 0 && pt.y <= 1)) continue;
    const x = Math.min(w - 1, Math.floor(pt.x * w));
    const y = Math.min(h - 1, Math.floor(pt.y * h));
    const l = labels[y * w + x];
    if (l) keep.add(l);
  }
  if (keep.size === 0 && n > 0) {
    let best = 1;
    for (let l = 2; l <= n; l++) if (sizes[l] > sizes[best]) best = l;
    keep.add(best);
  }

  const out = createMask(w, h);
  for (let i = 0; i < data.length; i++) if (labels[i] && keep.has(labels[i])) out.data[i] = 255;
  return out;
}
