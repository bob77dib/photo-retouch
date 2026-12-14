import { applyAdjust, type Adjust } from './color';
import { cloneBuf, type ImageBuf } from './image';
import { PHOTO_LOOKS } from './looks';

/**
 * A colour look measured from example photos: a tone curve per channel (17 points over 0..255),
 * then a 3x3 colour matrix (rows = output R, G, B), then a flash-style light falloff around LIGHT_CENTER.
 */
export interface Look {
  curves: [number[], number[], number[]];
  matrix: number[];
  /** 0 = even light; larger = edges darker. gain = 1 - falloff * r², r² = 1 at a corner of a centred light. */
  falloff: number;
}

export interface Template {
  id: string;
  label: string;
  /** Basic templates are made from the manual adjustments... */
  adjust?: Adjust;
  autoLevels?: boolean;
  /** ...photo looks from measured curves and light. */
  look?: Look;
  /** Intensity when first picked; DEFAULT_INTENSITY when missing. */
  defaultIntensity?: number;
}

export const DEFAULT_INTENSITY = 70;

/**
 * Where the simulated flash is centred, as fractions of width and height: the middle, a little low,
 * where the subject of a photo usually is. (The example edits lit their main subject.)
 */
export const LIGHT_CENTER = { x: 0.5, y: 0.6 };

export const TEMPLATES: Template[] = [
  { id: 'auto', label: '자동', autoLevels: true, adjust: { exposure: 0, contrast: 8, temperature: 0, saturation: 10 } },
  { id: 'portrait', label: '인물', adjust: { exposure: 8, contrast: -5, temperature: 10, saturation: -5 } },
  { id: 'landscape', label: '풍경', adjust: { exposure: 0, contrast: 18, temperature: -5, saturation: 25 } },
  { id: 'food', label: '음식', adjust: { exposure: 10, contrast: 12, temperature: 18, saturation: 30 } },
  { id: 'warm', label: '따뜻함', adjust: { exposure: 4, contrast: 0, temperature: 35, saturation: 8 } },
  // Measured looks are shown at the strength they were measured at.
  ...PHOTO_LOOKS.map(({ id, label, look }) => ({ id, label, look, defaultIntensity: 100 })),
];

/** The intensity a template starts at before the user changes it. */
export function defaultIntensityOf(id: string): number {
  return TEMPLATES.find((t) => t.id === id)?.defaultIntensity ?? DEFAULT_INTENSITY;
}

/** Applies a measured look at full strength. Resolution-independent: the light uses fractions of the frame. */
export function applyLook(src: ImageBuf, look: Look): ImageBuf {
  const luts = look.curves.map((c) => {
    const lut = new Float32Array(256);
    for (let v = 0; v < 256; v++) {
      const t = (v / 255) * 16, i = Math.min(15, Math.floor(t)), f = t - i;
      lut[v] = c[i] + (c[i + 1] - c[i]) * f;
    }
    return lut;
  });
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = look.matrix;
  const { width: w, height: h } = src;
  const out = cloneBuf(src);
  const s = src.data, o = out.data;
  const fx = w > 1 ? 1 / (w - 1) : 0, fy = h > 1 ? 1 / (h - 1) : 0;
  for (let y = 0; y < h; y++) {
    const dy = y * fy - LIGHT_CENTER.y;
    for (let x = 0; x < w; x++) {
      const dx = x * fx - LIGHT_CENTER.x;
      const gain = Math.min(3, Math.max(0.05, 1 - look.falloff * ((dx * dx + dy * dy) / 0.5)));
      const i = (y * w + x) * 4;
      const r = luts[0][s[i]], g = luts[1][s[i + 1]], b = luts[2][s[i + 2]];
      o[i] = (m0 * r + m1 * g + m2 * b) * gain;
      o[i + 1] = (m3 * r + m4 * g + m5 * b) * gain;
      o[i + 2] = (m6 * r + m7 * g + m8 * b) * gain;
    }
  }
  return out;
}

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
  const full = t.look
    ? applyLook(src, t.look)
    : applyAdjust(t.autoLevels ? autoLevels(src) : src, t.adjust!);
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
