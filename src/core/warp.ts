import { cloneBuf, type ImageBuf } from './image';
import type { Mask } from './strokes';

/**
 * Pushes the content around (cx, cy) by up to (dx, dy) pixels.
 * Influence falls off smoothly to zero at `radius`.
 */
export interface Push {
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  radius: number;
}

/** Width in pixels of the soft ramp just inside the person mask edge. */
const FEATHER = 4;

/**
 * Warps `src` with the given pushes, but only inside `personMask`.
 * Pixels where the mask is 0 are copied unchanged, so the background is locked.
 * Inside the person, each output pixel samples the source at (p - displacement)
 * with bilinear filtering; space opened up by a push is filled from the
 * neighbouring pixels the sampling pulls in (including nearby background).
 */
export function applyPushes(src: ImageBuf, pushes: Push[], personMask: Mask): ImageBuf {
  const out = cloneBuf(src);
  if (pushes.length === 0) return out;
  const { width: w, height: h } = src;
  const weight = featherWeights(personMask, w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const m = weight[y * w + x];
      if (m === 0) continue; // background: keep the copied pixel
      let dx = 0, dy = 0;
      for (const p of pushes) {
        const ox = x - p.cx, oy = y - p.cy;
        const t = (ox * ox + oy * oy) / (p.radius * p.radius);
        if (t >= 1) continue;
        const f = (1 - t) * (1 - t);
        dx += p.dx * f;
        dy += p.dy * f;
      }
      dx *= m;
      dy *= m;
      if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) continue;
      sampleBilinear(src, x - dx, y - dy, out.data, (y * w + x) * 4);
    }
  }
  return out;
}

/**
 * 0 outside the mask; inside, ramps 1/FEATHER .. 1 with the (city-block) distance
 * to the nearest outside pixel. The ramp lives entirely inside the mask so the
 * outside never moves.
 */
function featherWeights(mask: Mask, w: number, h: number): Float32Array {
  const big = 1e6;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask.data[i] ? big : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) v = Math.min(v, d[i - w] + 1);
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < h - 1) v = Math.min(v, d[i + w] + 1);
      d[i] = v;
    }
  }
  for (let i = 0; i < d.length; i++) d[i] = d[i] === 0 ? 0 : Math.min(1, d[i] / FEATHER);
  return d;
}

function sampleBilinear(src: ImageBuf, fx: number, fy: number, dst: Uint8ClampedArray, o: number): void {
  const { width: w, height: h, data } = src;
  fx = Math.min(w - 1, Math.max(0, fx));
  fy = Math.min(h - 1, Math.max(0, fy));
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0;
  const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, e = (y1 * w + x1) * 4;
  for (let k = 0; k < 4; k++) {
    const top = data[a + k] * (1 - tx) + data[b + k] * tx;
    const bot = data[c + k] * (1 - tx) + data[e + k] * tx;
    dst[o + k] = top * (1 - ty) + bot * ty;
  }
}
