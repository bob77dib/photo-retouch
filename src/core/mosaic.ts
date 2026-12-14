import { cloneBuf, type ImageBuf } from './image';
import type { Mask } from './strokes';

/**
 * Pixelates only the masked pixels. The image is split into a block x block grid;
 * every masked pixel is replaced by the average color of its grid block, so the
 * original detail inside masked areas cannot be recovered from the output.
 * Pixels outside the mask are copied unchanged.
 */
export function applyMosaic(src: ImageBuf, mask: Mask, block: number): ImageBuf {
  const out = cloneBuf(src);
  const { width: w, height: h } = src;
  const bs = Math.max(1, Math.floor(block));
  for (let by = 0; by < h; by += bs) {
    const y1 = Math.min(h, by + bs);
    for (let bx = 0; bx < w; bx += bs) {
      const x1 = Math.min(w, bx + bs);
      let any = false;
      for (let y = by; y < y1 && !any; y++) {
        for (let x = bx; x < x1; x++) {
          if (mask.data[y * w + x]) { any = true; break; }
        }
      }
      if (!any) continue;

      let r = 0, g = 0, b = 0, a = 0;
      const n = (y1 - by) * (x1 - bx);
      for (let y = by; y < y1; y++) {
        for (let x = bx; x < x1; x++) {
          const i = (y * w + x) * 4;
          r += src.data[i]; g += src.data[i + 1]; b += src.data[i + 2]; a += src.data[i + 3];
        }
      }
      r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n); a = Math.round(a / n);
      for (let y = by; y < y1; y++) {
        for (let x = bx; x < x1; x++) {
          if (!mask.data[y * w + x]) continue;
          const i = (y * w + x) * 4;
          out.data[i] = r; out.data[i + 1] = g; out.data[i + 2] = b; out.data[i + 3] = a;
        }
      }
    }
  }
  return out;
}
