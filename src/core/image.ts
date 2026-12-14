export interface ImageBuf {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row-major. */
  data: Uint8ClampedArray;
}

export function createBuf(
  w: number,
  h: number,
  fill: [number, number, number, number] = [0, 0, 0, 0],
): ImageBuf {
  const data = new Uint8ClampedArray(w * h * 4);
  if (fill[0] || fill[1] || fill[2] || fill[3]) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = fill[0];
      data[i + 1] = fill[1];
      data[i + 2] = fill[2];
      data[i + 3] = fill[3];
    }
  }
  return { width: w, height: h, data };
}

export function cloneBuf(b: ImageBuf): ImageBuf {
  return { width: b.width, height: b.height, data: new Uint8ClampedArray(b.data) };
}

/** Shrinks so the long side is at most maxSide (box average). Always returns a new buffer. */
export function downscale(b: ImageBuf, maxSide: number): ImageBuf {
  const long = Math.max(b.width, b.height);
  if (long <= maxSide) return cloneBuf(b);
  const scale = maxSide / long;
  const w = Math.max(1, Math.round(b.width * scale));
  const h = Math.max(1, Math.round(b.height * scale));
  const out = createBuf(w, h);
  const sx = b.width / w;
  const sy = b.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(b.height, Math.floor((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(b.width, Math.floor((x + 1) * sx)));
      let r = 0, g = 0, bl = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * b.width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) {
          r += b.data[i];
          g += b.data[i + 1];
          bl += b.data[i + 2];
          a += b.data[i + 3];
          n++;
        }
      }
      const o = (y * w + x) * 4;
      out.data[o] = r / n;
      out.data[o + 1] = g / n;
      out.data[o + 2] = bl / n;
      out.data[o + 3] = a / n;
    }
  }
  return out;
}

/** Browser only. Honors EXIF orientation so portrait photos open upright. */
export async function loadImageFile(file: File): Promise<ImageBuf> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    return bitmapToBuf(bmp);
  } finally {
    bmp.close();
  }
}

export function bitmapToBuf(bmp: ImageBitmap): ImageBuf {
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const id = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return { width: id.width, height: id.height, data: id.data };
}

/** Browser only. */
export async function exportPng(b: ImageBuf): Promise<Blob> {
  const c = new OffscreenCanvas(b.width, b.height);
  const ctx = c.getContext('2d')!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(b.data), b.width, b.height), 0, 0);
  return c.convertToBlob({ type: 'image/png' });
}
