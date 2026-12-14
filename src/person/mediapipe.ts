import { FaceLandmarker, FilesetResolver, ImageSegmenter, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { ImageBuf } from '../core/image';
import { categoriesToMask, choosePerson, keepComponentsAt, MODEL_FILES, type PersonAnalyzer, type PersonData } from './analyzer';

interface Models {
  segmenter: ImageSegmenter;
  face: FaceLandmarker;
  pose: PoseLandmarker;
}

/**
 * Person analysis that runs entirely in the browser. Models and the WASM runtime are
 * served from this app's own files (public/models/); nothing is sent anywhere.
 */
export function createMediapipeAnalyzer(baseUrl: string = import.meta.env.BASE_URL): PersonAnalyzer {
  const dir = `${baseUrl}${MODEL_FILES.dir}`;
  let loading: Promise<Models> | null = null;

  const load = (): Promise<Models> => {
    loading ??= (async () => {
      const fileset = await FilesetResolver.forVisionTasks(`${dir}${MODEL_FILES.wasmDir}`);
      const base = (file: string) => ({ modelAssetPath: `${dir}${file}`, delegate: 'CPU' as const });
      const [segmenter, face, pose] = await Promise.all([
        ImageSegmenter.createFromOptions(fileset, {
          baseOptions: base(MODEL_FILES.segmenter),
          runningMode: 'IMAGE',
          outputCategoryMask: true,
          outputConfidenceMasks: false,
        }),
        FaceLandmarker.createFromOptions(fileset, { baseOptions: base(MODEL_FILES.face), runningMode: 'IMAGE', numFaces: 5 }),
        PoseLandmarker.createFromOptions(fileset, { baseOptions: base(MODEL_FILES.pose), runningMode: 'IMAGE', numPoses: 5 }),
      ]);
      return { segmenter, face, pose };
    })();
    loading.catch(() => { loading = null; }); // allow a retry after a failed load
    return loading;
  };

  return {
    async analyze(img: ImageBuf): Promise<PersonData | null> {
      const m = await load();
      const input = new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height);

      const seg = m.segmenter.segment(input);
      const cat = seg.categoryMask;
      const mask = cat ? categoriesToMask(Uint8Array.from(cat.getAsUint8Array()), cat.width, cat.height) : null;
      seg.close();

      const faceRes = m.face.detect(input);
      const poseRes = m.pose.detect(input);
      const chosen = choosePerson(
        faceRes.faceLandmarks.map((f) => f.map((p) => ({ x: p.x, y: p.y }))),
        poseRes.landmarks.map((l) => l.map((p) => ({ x: p.x, y: p.y, visibility: p.visibility ?? 0 }))),
      );
      poseRes.close?.();

      const anyPerson = mask?.data.some((v) => v !== 0) ?? false;
      if (!mask || !anyPerson || (!chosen.face && !chosen.pose)) return null;

      // The segmenter marks everybody. Keep only the chosen person's blob so a neighbour is not warped.
      const anchors = [
        ...(chosen.pose ?? []).filter((p) => p.visibility >= 0.5),
        ...(chosen.face ?? []).filter((_, i) => i % 6 === 0),
      ];
      return { mask: keepComponentsAt(mask, anchors), landmarks: { face: chosen.face, pose: chosen.pose } };
    },
  };
}
