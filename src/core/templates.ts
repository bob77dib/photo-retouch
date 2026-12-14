import { applyAdjust, type Adjust } from './color';
import { cloneBuf, type ImageBuf } from './image';

export interface Template {
  id: string;
  label: string;
  adjust: Adjust;
  autoLevels?: boolean;
}

export const DEFAULT_INTENSITY = 70;

export const TEMPLATES: Template[] = [
  { id: 'auto', label: '자동', autoLevels: true, adjust: { exposure: 0, contrast: 8, temperature: 0, saturation: 10 } },
  { id: 'portrait', label: '인물', adjust: { exposure: 8, contrast: -5, temperature: 10, saturation: -5 } },
  { id: 'landscape', label: '풍경', adjust: { exposure: 0, contrast: 18, temperature: -5, saturation: 25 } },
  { id: 'food', label: '음식', adjust: { exposure: 10, contrast: 12, temperature: 18, saturation: 30 } },
  { id: 'warm', label: '따뜻함', adjust: { exposure: 4, contrast: 0, temperature: 35, saturation: 8 } },
];

/**
 * Stretches luminance so the 1st..99th percentile maps to 0..255.
 * The same linear map is applied to all channels, so hue is preserved.
 */
export function autoLevels(src: ImageBuf): ImageBuf {
  const out = cloneBuf(src);
  const d = out.data;
  const hist = new Uint32Array(256);
  const total = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    hist[Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])]++;
  }
  const lowCut = total * 0.01;
  const highCut = total * 0.99;
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc > lowCut) { lo = v; break; }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= highCut) { hi = v; break; }
  }
  if (hi - lo < 1) return out; // flat image: nothing to stretch
  const scale = 255 / (hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = (d[i] - lo) * scale;
    d[i + 1] = (d[i + 1] - lo) * scale;
    d[i + 2] = (d[i + 2] - lo) * scale;
  }
  return out;
}

/** out = src + (full - src) * intensity/100, where full is the template at 100%. */
export function applyTemplate(src: ImageBuf, t: Template, intensity: number): ImageBuf {
  const k = Math.min(100, Math.max(0, intensity)) / 100;
  if (k === 0) return cloneBuf(src);
  const base = t.autoLevels ? autoLevels(src) : src;
  const full = applyAdjust(base, t.adjust);
  const out = cloneBuf(src);
  const o = out.data, f = full.data, s = src.data;
  for (let i = 0; i < o.length; i += 4) {
    o[i] = s[i] + (f[i] - s[i]) * k;
    o[i + 1] = s[i + 1] + (f[i + 1] - s[i + 1]) * k;
    o[i + 2] = s[i + 2] + (f[i + 2] - s[i + 2]) * k;
    // alpha stays as in src
  }
  return out;
}
