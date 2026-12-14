import { describe, expect, it } from 'vitest';
import {
  MAX_PUSH_RATIO,
  NEUTRAL_PERSON,
  personParamsToPushes,
  type PersonLandmarks,
  type PersonParams,
} from '../../src/person/params';

const W = 1000;
const H = 1500;

/** A doll: face 0.2 wide, shoulders 0.4 wide (both as a fraction of image width). */
function doll(hipVisibility = 1): PersonLandmarks {
  const face = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.3 }));
  const set = (i: number, x: number, y: number) => { face[i] = { x, y }; };
  set(234, 0.4, 0.3); set(454, 0.6, 0.3);          // cheeks (face width 0.2)
  set(152, 0.5, 0.4); set(6, 0.5, 0.27);           // chin, nose bridge
  set(172, 0.42, 0.37); set(150, 0.44, 0.39); set(176, 0.47, 0.4);
  set(397, 0.58, 0.37); set(379, 0.56, 0.39); set(400, 0.53, 0.4);
  set(33, 0.44, 0.27); set(133, 0.47, 0.27); set(159, 0.455, 0.265); set(145, 0.455, 0.275);
  set(362, 0.53, 0.27); set(263, 0.56, 0.27); set(386, 0.545, 0.265); set(374, 0.545, 0.275);
  set(129, 0.48, 0.32); set(358, 0.52, 0.32);      // nose wings
  set(61, 0.46, 0.35); set(291, 0.54, 0.35);       // mouth corners

  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  const p = (i: number, x: number, y: number, v = 1) => { pose[i] = { x, y, visibility: v }; };
  p(11, 0.3, 0.45); p(12, 0.7, 0.45);              // shoulders (width 0.4)
  p(13, 0.25, 0.6); p(14, 0.75, 0.6);              // elbows
  p(23, 0.35, 0.8, hipVisibility); p(24, 0.65, 0.8, hipVisibility); // hips
  p(25, 0.37, 1.0); p(26, 0.63, 1.0);              // knees
  return { face, pose };
}

const len = (p: { dx: number; dy: number }) => Math.hypot(p.dx, p.dy);
const only = (k: keyof PersonParams, v: number): PersonParams => ({ ...NEUTRAL_PERSON, [k]: v });

describe('personParamsToPushes', () => {
  const lm = doll();
  const shoulderPx = 0.4 * W;
  const facePx = 0.2 * W;

  it('MAX_PUSH_RATIO is 0.06', () => {
    expect(MAX_PUSH_RATIO).toBe(0.06);
  });

  it('returns no pushes when every parameter is neutral', () => {
    expect(personParamsToPushes(NEUTRAL_PERSON, lm, W, H)).toEqual([]);
  });

  it('waist 100 slims: image-left pushes go right, image-right pushes go left, all within the cap', () => {
    const pushes = personParamsToPushes(only('waist', 100), lm, W, H);
    expect(pushes.length).toBeGreaterThan(0);
    const cx = 0.5 * W;
    for (const p of pushes) {
      expect(len(p)).toBeLessThanOrEqual(shoulderPx * MAX_PUSH_RATIO + 1e-6);
      if (p.cx < cx) expect(p.dx).toBeGreaterThan(0);
      else expect(p.dx).toBeLessThan(0);
    }
    expect(pushes.some((p) => p.cx < cx)).toBe(true);
    expect(pushes.some((p) => p.cx > cx)).toBe(true);
  });

  it('waist -100 widens: the opposite directions', () => {
    const pushes = personParamsToPushes(only('waist', -100), lm, W, H);
    const cx = 0.5 * W;
    for (const p of pushes) {
      if (p.cx < cx) expect(p.dx).toBeLessThan(0);
      else expect(p.dx).toBeGreaterThan(0);
    }
  });

  it('jaw 100 stays within the face-width cap', () => {
    const pushes = personParamsToPushes(only('jaw', 100), lm, W, H);
    expect(pushes.length).toBeGreaterThan(0);
    for (const p of pushes) expect(len(p)).toBeLessThanOrEqual(facePx * MAX_PUSH_RATIO + 1e-6);
  });

  it('mouthCorner 100 lifts the corners (dy < 0)', () => {
    const pushes = personParamsToPushes(only('mouthCorner', 100), lm, W, H);
    expect(pushes.length).toBe(2);
    for (const p of pushes) expect(p.dy).toBeLessThan(0);
  });

  it.each(['jaw', 'faceWidth', 'eyeSize', 'nose', 'mouthCorner'] as const)(
    'face param %s never exceeds the face cap at ±100',
    (k) => {
      for (const v of [100, -100]) {
        const pushes = personParamsToPushes(only(k, v), lm, W, H);
        expect(pushes.length).toBeGreaterThan(0);
        for (const p of pushes) expect(len(p)).toBeLessThanOrEqual(facePx * MAX_PUSH_RATIO + 1e-6);
      }
    },
  );

  it.each(['waist', 'arm', 'leg', 'shoulder'] as const)(
    'body param %s never exceeds the shoulder-width cap at ±100',
    (k) => {
      for (const v of [100, -100]) {
        const pushes = personParamsToPushes(only(k, v), lm, W, H);
        expect(pushes.length).toBeGreaterThan(0);
        for (const p of pushes) expect(len(p)).toBeLessThanOrEqual(shoulderPx * MAX_PUSH_RATIO + 1e-6);
      }
    },
  );

  it('returns nothing for any parameter when no landmarks were detected', () => {
    for (const k of Object.keys(NEUTRAL_PERSON) as (keyof PersonParams)[]) {
      expect(personParamsToPushes(only(k, 100), {}, W, H)).toEqual([]);
    }
  });

  it('skips body parts whose landmarks are not visible, but still does the face', () => {
    const hidden = doll(0.2);
    expect(personParamsToPushes(only('waist', 100), hidden, W, H)).toEqual([]);
    expect(personParamsToPushes(only('jaw', 100), hidden, W, H).length).toBeGreaterThan(0);
  });

  it('skips face params when only the pose was detected', () => {
    const poseOnly: PersonLandmarks = { pose: doll().pose };
    expect(personParamsToPushes(only('jaw', 100), poseOnly, W, H)).toEqual([]);
    expect(personParamsToPushes(only('waist', 100), poseOnly, W, H).length).toBeGreaterThan(0);
  });

  it('treats values beyond ±100 like ±100', () => {
    expect(personParamsToPushes(only('waist', 150), lm, W, H)).toEqual(
      personParamsToPushes(only('waist', 100), lm, W, H),
    );
  });
});
