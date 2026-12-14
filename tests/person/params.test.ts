import { describe, expect, it } from 'vitest';
import {
  MAX_PUSH_RATIO,
  NEUTRAL_PERSON,
  availableParams,
  personParamsToPushes,
  type PersonLandmarks,
  type PersonParams,
} from '../../src/person/params';
import { doll, H, W } from '../helpers/doll';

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

describe('availableParams (which sliders can do anything for this photo)', () => {
  const all = (v: boolean) => ({ jaw: v, faceWidth: v, eyeSize: v, nose: v, mouthCorner: v, waist: v, arm: v, leg: v, shoulder: v });

  it('everything is available when the whole person is recognized', () => {
    expect(availableParams(doll(), W, H)).toEqual(all(true));
  });

  it('only the face sliders when just the face was recognized', () => {
    expect(availableParams({ face: doll().face }, W, H)).toEqual({ ...all(false), jaw: true, faceWidth: true, eyeSize: true, nose: true, mouthCorner: true });
  });

  it('hips and knees not visible (head-and-shoulders photo): waist and leg are off, arms and shoulders stay', () => {
    const lm = doll();
    for (const i of [23, 24, 25, 26]) lm.pose![i] = { ...lm.pose![i], visibility: 0.1 };
    expect(availableParams(lm, W, H)).toMatchObject({ waist: false, leg: false, arm: true, shoulder: true, jaw: true });
  });

  it('a joint outside the frame (extrapolated by the model) does not count as recognized', () => {
    const lm = doll();
    lm.pose![12] = { x: 1.2, y: 0.45, visibility: 1 };
    expect(availableParams(lm, W, H).shoulder).toBe(false);
  });

  it('nothing is available when nothing was recognized', () => {
    expect(availableParams({}, W, H)).toEqual(all(false));
  });
});
