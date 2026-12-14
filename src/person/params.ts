import type { Push } from '../core/warp';

/** Each field -100..100; 0 is neutral. Positive = slimmer/larger/lifted as noted per field. */
export interface PersonParams {
  /** + = slimmer jaw line */
  jaw: number;
  /** + = narrower face */
  faceWidth: number;
  /** + = bigger eyes */
  eyeSize: number;
  /** + = slimmer nose wings */
  nose: number;
  /** + = mouth corners lifted */
  mouthCorner: number;
  /** + = slimmer waist */
  waist: number;
  /** + = slimmer upper arms */
  arm: number;
  /** + = slimmer thighs */
  leg: number;
  /** + = narrower shoulders */
  shoulder: number;
}

export const NEUTRAL_PERSON: PersonParams = {
  jaw: 0, faceWidth: 0, eyeSize: 0, nose: 0, mouthCorner: 0,
  waist: 0, arm: 0, leg: 0, shoulder: 0,
};

/** Landmarks as 0..1 fractions of the image. face = MediaPipe 468-point mesh, pose = 33 points. */
export interface PersonLandmarks {
  face?: { x: number; y: number }[];
  pose?: { x: number; y: number; visibility: number }[];
}

/**
 * A single push never moves content by more than this fraction of the body measure
 * it belongs to (face width for face items, shoulder width for body items).
 * This is what keeps the result natural even with sliders at the end.
 */
export const MAX_PUSH_RATIO = 0.06;

const MIN_VISIBILITY = 0.5;

const clamp100 = (v: number) => Math.max(-100, Math.min(100, v));

type Pt = { x: number; y: number };

function makePush(c: Pt, dir: Pt, magnitude: number, radius: number): Push | null {
  const n = Math.hypot(dir.x, dir.y);
  if (n === 0 || magnitude === 0 || radius <= 0) return null;
  return { cx: c.x, cy: c.y, dx: (dir.x / n) * magnitude, dy: (dir.y / n) * magnitude, radius };
}

/** Which sliders can actually do something for this photo's recognized landmarks. */
export function availableParams(lm: PersonLandmarks, w: number, h: number): Record<keyof PersonParams, boolean> {
  const keys = Object.keys(NEUTRAL_PERSON) as (keyof PersonParams)[];
  return Object.fromEntries(
    keys.map((k) => [k, personParamsToPushes({ ...NEUTRAL_PERSON, [k]: 100 }, lm, w, h).length > 0]),
  ) as Record<keyof PersonParams, boolean>;
}

export function personParamsToPushes(p: PersonParams, lm: PersonLandmarks, w: number, h: number): Push[] {
  return [...facePushes(p, lm.face, w, h), ...bodyPushes(p, lm.pose, w, h)];
}

function facePushes(p: PersonParams, face: PersonLandmarks['face'], w: number, h: number): Push[] {
  const out: Push[] = [];
  if (!face || face.length < 468) return out;
  const faceRef = Math.abs(face[234].x - face[454].x) * w;
  if (faceRef <= 0) return out;
  const at = (i: number): Pt => ({ x: face[i].x * w, y: face[i].y * h });
  const cap = faceRef * MAX_PUSH_RATIO;
  const add = (pt: Pt, dir: Pt, v: number, scale: number, radius: number) => {
    if (pt.x < 0 || pt.x > w || pt.y < 0 || pt.y > h) return; // off-frame landmarks are guesses
    const x = makePush(pt, dir, (clamp100(v) / 100) * cap * scale, radius);
    if (x) out.push(x);
  };

  if (p.jaw !== 0) {
    for (const i of [172, 150, 176]) add(at(i), { x: 1, y: -0.3 }, p.jaw, 1, faceRef * 0.3);
    for (const i of [397, 379, 400]) add(at(i), { x: -1, y: -0.3 }, p.jaw, 1, faceRef * 0.3);
  }
  if (p.faceWidth !== 0) {
    add(at(234), { x: 1, y: 0 }, p.faceWidth, 1, faceRef * 0.45);
    add(at(454), { x: -1, y: 0 }, p.faceWidth, 1, faceRef * 0.45);
  }
  if (p.eyeSize !== 0) {
    const r = faceRef * 0.12;
    // image-left eye: outer 33, inner 133, top 159, bottom 145
    add(at(159), { x: 0, y: -1 }, p.eyeSize, 0.5, r);
    add(at(145), { x: 0, y: 1 }, p.eyeSize, 0.5, r);
    add(at(33), { x: -1, y: 0 }, p.eyeSize, 0.5, r);
    add(at(133), { x: 1, y: 0 }, p.eyeSize, 0.5, r);
    // image-right eye: inner 362, outer 263, top 386, bottom 374
    add(at(386), { x: 0, y: -1 }, p.eyeSize, 0.5, r);
    add(at(374), { x: 0, y: 1 }, p.eyeSize, 0.5, r);
    add(at(362), { x: -1, y: 0 }, p.eyeSize, 0.5, r);
    add(at(263), { x: 1, y: 0 }, p.eyeSize, 0.5, r);
  }
  if (p.nose !== 0) {
    add(at(129), { x: 1, y: 0 }, p.nose, 0.5, faceRef * 0.12);
    add(at(358), { x: -1, y: 0 }, p.nose, 0.5, faceRef * 0.12);
  }
  if (p.mouthCorner !== 0) {
    add(at(61), { x: 0, y: -1 }, p.mouthCorner, 0.5, faceRef * 0.15);
    add(at(291), { x: 0, y: -1 }, p.mouthCorner, 0.5, faceRef * 0.15);
  }
  return out;
}

function bodyPushes(p: PersonParams, pose: PersonLandmarks['pose'], w: number, h: number): Push[] {
  const out: Push[] = [];
  if (!pose || pose.length < 29) return out;
  const ok = (...ids: number[]) =>
    ids.every((i) => pose[i] && pose[i].visibility >= MIN_VISIBILITY && pose[i].x >= 0 && pose[i].x <= 1 && pose[i].y >= 0 && pose[i].y <= 1);
  const at = (i: number): Pt => ({ x: pose[i].x * w, y: pose[i].y * h });

  // Reference length: shoulder width, falling back to hip width.
  let ref = 0;
  if (ok(11, 12)) ref = Math.abs(pose[11].x - pose[12].x) * w;
  else if (ok(23, 24)) ref = Math.abs(pose[23].x - pose[24].x) * w;
  if (ref <= 0) return out;
  const cap = ref * MAX_PUSH_RATIO;
  const add = (pt: Pt, dir: Pt, v: number, radius: number) => {
    const x = makePush(pt, dir, (clamp100(v) / 100) * cap, radius);
    if (x) out.push(x);
  };

  if (p.shoulder !== 0 && ok(11, 12)) {
    add(at(11), { x: 1, y: 0 }, p.shoulder, ref * 0.25);
    add(at(12), { x: -1, y: 0 }, p.shoulder, ref * 0.25);
  }

  if (p.waist !== 0 && ok(11, 12, 23, 24)) {
    const cx = ((pose[11].x + pose[12].x + pose[23].x + pose[24].x) / 4) * w;
    const yShoulder = ((pose[11].y + pose[12].y) / 2) * h;
    const yHip = ((pose[23].y + pose[24].y) / 2) * h;
    const wy = yShoulder + 0.65 * (yHip - yShoulder);
    const half = 0.45 * Math.max(Math.abs(pose[11].x - pose[12].x), Math.abs(pose[23].x - pose[24].x)) * w;
    add({ x: cx - half, y: wy }, { x: 1, y: 0 }, p.waist, ref * 0.35);
    add({ x: cx + half, y: wy }, { x: -1, y: 0 }, p.waist, ref * 0.35);
  }

  const limb = (a: number, b: number, v: number, offsetRatio: number, radiusRatio: number) => {
    if (v === 0 || !ok(a, b)) return;
    const A = at(a), B = at(b);
    const ax = B.x - A.x, ay = B.y - A.y;
    const n = Math.hypot(ax, ay);
    if (n === 0) return;
    const nx = -ay / n, ny = ax / n; // perpendicular to the limb axis
    const mid = { x: A.x + ax * 0.55, y: A.y + ay * 0.55 };
    const off = ref * offsetRatio;
    add({ x: mid.x + nx * off, y: mid.y + ny * off }, { x: -nx, y: -ny }, v, ref * radiusRatio);
    add({ x: mid.x - nx * off, y: mid.y - ny * off }, { x: nx, y: ny }, v, ref * radiusRatio);
  };
  limb(11, 13, p.arm, 0.12, 0.15);
  limb(12, 14, p.arm, 0.12, 0.15);
  limb(23, 25, p.leg, 0.14, 0.2);
  limb(24, 26, p.leg, 0.14, 0.2);
  return out;
}
