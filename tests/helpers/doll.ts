import type { PersonLandmarks } from '../../src/person/params';

export const W = 1000;
export const H = 1500;

/** A doll: face 0.2 wide, shoulders 0.4 wide (both as a fraction of image width). */
export function doll(hipVisibility = 1): PersonLandmarks {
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
