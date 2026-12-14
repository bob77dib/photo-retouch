/**
 * Brush stroke in resolution-independent units, so the same stroke list renders
 * identically on the preview and on the full-size export, and undo = pop the last stroke.
 */
export interface Stroke {
  /** x relative to image width, y relative to image height (0..1; may fall outside). */
  points: { x: number; y: number }[];
  /** Brush radius relative to the image's long side. */
  radius: number;
  erase: boolean;
}

export interface Mask {
  width: number;
  height: number;
  /** 0 or 255. */
  data: Uint8Array;
}

export function createMask(w: number, h: number): Mask {
  return { width: w, height: h, data: new Uint8Array(w * h) };
}

/** Paints strokes in order; erase strokes clear. Out-of-range parts are clipped. */
export function rasterizeStrokes(strokes: Stroke[], w: number, h: number): Mask {
  const mask = createMask(w, h);
  const long = Math.max(w, h);
  for (const s of strokes) {
    if (s.points.length === 0) continue;
    const r = Math.max(0.5, s.radius * long);
    const value = s.erase ? 0 : 255;
    let prev = s.points[0];
    stampSegment(mask, prev.x * w, prev.y * h, prev.x * w, prev.y * h, r, value);
    for (let i = 1; i < s.points.length; i++) {
      const p = s.points[i];
      stampSegment(mask, prev.x * w, prev.y * h, p.x * w, p.y * h, r, value);
      prev = p;
    }
  }
  return mask;
}

function stampSegment(
  m: Mask, x0: number, y0: number, x1: number, y1: number, r: number, value: number,
): void {
  const minX = Math.max(0, Math.floor(Math.min(x0, x1) - r));
  const maxX = Math.min(m.width - 1, Math.ceil(Math.max(x0, x1) + r));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1) - r));
  const maxY = Math.min(m.height - 1, Math.ceil(Math.max(y0, y1) + r));
  if (minX > maxX || minY > maxY) return;
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  const r2 = r * r;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5, py = y + 0.5;
      let t = len2 === 0 ? 0 : ((px - x0) * dx + (py - y0) * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = x0 + t * dx - px, cy = y0 + t * dy - py;
      if (cx * cx + cy * cy <= r2) m.data[y * m.width + x] = value;
    }
  }
}
