import { cloneBuf, type ImageBuf } from './image';

/** Each field is -100..100; 0 is neutral. */
export interface Adjust {
  exposure: number;
  contrast: number;
  temperature: number;
  saturation: number;
}

export const NEUTRAL: Adjust = { exposure: 0, contrast: 0, temperature: 0, saturation: 0 };

const isNeutral = (a: Adjust) =>
  a.exposure === 0 && a.contrast === 0 && a.temperature === 0 && a.saturation === 0;

/** Returns a new buffer; the input is untouched. Alpha is preserved. */
export function applyAdjust(src: ImageBuf, a: Adjust): ImageBuf {
  const out = cloneBuf(src);
  if (isNeutral(a)) return out;

  const gain = Math.pow(2, a.exposure / 100); // +100 = one stop brighter
  const warm = (a.temperature / 100) * 0.2;
  const rMul = 1 + warm;
  const bMul = 1 - warm;
  const cMul = 1 + a.contrast / 100;
  const sMul = 1 + a.saturation / 100;
  const d = out.data;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * gain * rMul;
    let g = d[i + 1] * gain;
    let b = d[i + 2] * gain * bMul;

    r = (r - 128) * cMul + 128;
    g = (g - 128) * cMul + 128;
    b = (b - 128) * cMul + 128;

    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = gray + (r - gray) * sMul;
    d[i + 1] = gray + (g - gray) * sMul;
    d[i + 2] = gray + (b - gray) * sMul;
    // alpha (d[i + 3]) untouched; Uint8ClampedArray clamps and rounds on write
  }
  return out;
}
