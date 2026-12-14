import type { ImageBuf } from '../core/image';
import { doll } from './dollLandmarks';
import type { PersonAnalyzer, PersonData } from './analyzer';

/**
 * Stand-in analyzer for end-to-end tests (only loaded with ?test=1): a fixed "person" rectangle
 * (x 25%..75%, y 15%..90% of the photo) with a doll's landmarks, or nobody, or a person whose body was not recognized ('face-only').
 */
export interface FakeAnalyzer extends PersonAnalyzer {
  mode: 'person' | 'none' | 'face-only' | 'upper-body';
}

export function createFakeAnalyzer(): FakeAnalyzer {
  return {
    mode: 'person',
    async analyze(img: ImageBuf): Promise<PersonData | null> {
      if (this.mode === 'none') return null;
      const { width: w, height: h } = img;
      const data = new Uint8Array(w * h);
      const x0 = Math.round(0.25 * w), x1 = Math.round(0.75 * w);
      const y0 = Math.round(0.15 * h), y1 = Math.round(0.9 * h);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * w + x] = 255;
      let landmarks = doll();
      if (this.mode === 'face-only') landmarks = { face: landmarks.face };
      if (this.mode === 'upper-body') {
        // hips and knees below the frame: low visibility
        landmarks.pose = landmarks.pose!.map((p, i) => (i >= 23 && i <= 26 ? { ...p, visibility: 0.1 } : p));
      }
      return { mask: { width: w, height: h, data }, landmarks };
    },
  };
}
