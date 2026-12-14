import type { ImageBuf } from '../core/image';
import type { Mask } from '../core/strokes';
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
