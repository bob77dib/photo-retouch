import { applyAdjust, NEUTRAL, type Adjust } from './core/color';
import { cloneBuf, type ImageBuf } from './core/image';
import { applyMosaic } from './core/mosaic';
import { rasterizeStrokes, resizeMask, type Stroke } from './core/strokes';
import { applyTemplate, defaultIntensityOf, TEMPLATES } from './core/templates';
import { applyPushes } from './core/warp';
import type { PersonData } from './person/analyzer';
import { NEUTRAL_PERSON, personParamsToPushes, type PersonParams } from './person/params';

export type { PersonData } from './person/analyzer';

export interface EditState {
  /** Selected color template, or null for none. Only one at a time. */
  templateId: string | null;
  /** Intensity 0..100 remembered per template id; missing = that template's default (defaultIntensityOf). */
  intensities: Record<string, number>;
  adjust: Adjust;
  mosaicStrokes: Stroke[];
  /** Mosaic cell size in 1/1000 of the image's long side, so preview and export match. */
  mosaicBlock: number;
  person: PersonParams;
  /** Brush edits to the detected person area (paint = add, erase = remove). */
  personMaskStrokes: Stroke[];
}

export function defaultState(): EditState {
  return {
    templateId: null,
    intensities: {},
    adjust: { ...NEUTRAL },
    mosaicStrokes: [],
    mosaicBlock: 12,
    person: { ...NEUTRAL_PERSON },
    personMaskStrokes: [],
  };
}

/** Mosaic cells never get smaller than this, so plates / ID numbers cannot stay readable. */
const MIN_MOSAIC_BLOCK_PX = 6;

const isZero = (o: object) => Object.values(o).every((v) => v === 0);

/**
 * Applies every edit: person warp -> template -> manual adjust -> mosaic.
 * Mosaic is last so it hides what the viewer sees in the final picture.
 * Always returns a new buffer; `src` is never modified.
 */
export function render(src: ImageBuf, state: EditState, person?: PersonData): ImageBuf {
  const { width: w, height: h } = src;
  let cur = src;

  if (person && !isZero(state.person)) {
    const pushes = personParamsToPushes(state.person, person.landmarks, w, h);
    if (pushes.length > 0) {
      let mask = resizeMask(person.mask, w, h);
      if (state.personMaskStrokes.length > 0) mask = rasterizeStrokes(state.personMaskStrokes, w, h, mask);
      cur = applyPushes(cur, pushes, mask);
    }
  }

  const tpl = state.templateId ? TEMPLATES.find((t) => t.id === state.templateId) : undefined;
  if (tpl) {
    cur = applyTemplate(cur, tpl, state.intensities[tpl.id] ?? defaultIntensityOf(tpl.id));
  }

  if (!isZero(state.adjust)) {
    cur = applyAdjust(cur, state.adjust);
  }

  if (state.mosaicStrokes.length > 0) {
    const mask = rasterizeStrokes(state.mosaicStrokes, w, h);
    const block = Math.max(MIN_MOSAIC_BLOCK_PX, Math.round((state.mosaicBlock * Math.max(w, h)) / 1000));
    cur = applyMosaic(cur, mask, block);
  }

  return cur === src ? cloneBuf(src) : cur;
}
