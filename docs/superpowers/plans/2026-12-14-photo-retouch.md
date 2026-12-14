# 나만의 사진 보정 앱 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 기기 안에서만 동작하는 개인용 사진 보정 웹앱(PWA): 색감 템플릿(강도·미리보기), 모자이크 펜, 원본 비교, 배경을 잠근 얼굴·체형 보정.

**Architecture:** 모든 보정은 `ImageBuf`(RGBA 바이트 배열)를 받아 새 `ImageBuf`를 돌려주는 순수 함수로 만든다. 그래서 Node(vitest)에서 그대로 테스트된다. `render(src, state)`가 `EditState` 하나로 최종 결과를 만들고, 미리보기는 축소본으로, 저장은 원본 해상도로 같은 함수를 다시 돌린다. 화면 UI는 프레임워크 없이 TypeScript로 만든다. 사람 분리와 얼굴/몸 인식만 브라우저 AI 모델(MediaPipe)에 맡기고 `PersonAnalyzer` 인터페이스 뒤에 숨겨 테스트에서는 가짜로 바꾼다.

**Tech Stack:** Vite, TypeScript, Vitest, Playwright(스모크 테스트), `@mediapipe/tasks-vision`(모델 파일은 `public/models/`에 포함해 오프라인으로 실행), PWA(manifest + service worker).

**Spec:** `docs/superpowers/specs/2026-12-14-photo-retouch-design.md`

**디자인 문서와 다른 점 (빌더 재량 영역):** 변형과 색 처리는 WebGL이 아니라 CPU 순수 함수로 만든다. 테스트하기 쉽고 미리보기를 축소본(긴 변 1280px)으로 돌리면 폰에서도 충분하다는 판단이다. 저장 시 원본 해상도 속도가 문제가 되면 그때 WebGL로 바꾼다.

## Global Constraints

- 사진을 서버로 전송하지 않는다. 네트워크 요청은 앱 자체 파일과 번들된 모델 파일뿐이다.
- 폰 우선, 컴퓨터에서도 열린다. 앱스토어 없이 PWA로 설치한다.
- 하단 탭 3개: 인물 / 색감 / 모자이크 (이 순서와 이 이름).
- 원본 비교 버튼은 누르고 있는 동안만 원본, 떼면 보정본. 모든 탭에 있고 모든 보정이 합쳐진 결과와 비교한다.
- 템플릿은 한 번에 하나. 강도 0 = 원본과 바이트까지 동일, 100 = 템플릿 전부 적용. 기본 강도 70.
- 모자이크는 저장 결과의 픽셀에 직접 반영한다. 가린 영역의 원본 픽셀이 결과에 남지 않는다.
- 배경 잠금은 항상 켜져 있다. 사람 영역 밖 픽셀은 인물 보정 후에도 바이트까지 동일하다.
- 저장은 새 파일로 내보낸다. 원본을 덮어쓰지 않는다. 저장 전에는 언제든 처음 상태로 되돌릴 수 있다.

## Review Focus

1. 폰 사진의 EXIF 회전: 세로로 찍은 사진이 옆으로 누워서 열리면 안 된다. 열기와 저장 모두 회전이 반영돼야 한다.
2. 큰 사진(12MP 이상): 미리보기는 부드럽게 움직이고, 저장은 원본 해상도로 나와야 한다. 메모리 부족으로 앱이 멈추지 않는다.
3. 사람이 없는 사진, 여러 명이 찍힌 사진, 몸이 일부만 나온 사진: 앱이 죽지 않고, 인물 탭에 안내를 보여 준다. 인식된 부위만 보정한다.
4. 원본 비교 버튼을 누른 채 손가락이 버튼 밖으로 나가거나 터치가 취소돼도 보정본으로 돌아와야 한다 (원본에 갇히면 안 됨).
5. 모자이크 브러시가 사진 가장자리를 벗어나거나 알갱이가 사진보다 커도 정상 동작하고, 가린 알갱이 안의 픽셀은 전부 같은 값이다.

---

## File Structure

```
package.json, tsconfig.json, vite.config.ts, index.html, .gitignore
public/manifest.webmanifest, public/sw.js, public/models/   # AI 모델 파일
src/core/image.ts        # ImageBuf, 생성/복제/축소, 파일 열기(EXIF 반영)·저장
src/core/color.ts        # Adjust, applyAdjust
src/core/templates.ts    # TEMPLATES, applyTemplate, autoLevels
src/core/strokes.ts      # Stroke, Mask, rasterizeStrokes
src/core/mosaic.ts       # applyMosaic
src/core/warp.ts         # Push, applyPushes (배경 잠금 변형)
src/person/params.ts     # PersonParams, personParamsToPushes (상한 포함)
src/person/analyzer.ts   # PersonAnalyzer 인터페이스 + MediaPipe 구현
src/pipeline.ts          # EditState, defaultState, render
src/state.ts             # 스토어(상태 + 되돌리기)
src/ui/*.ts              # shell(탭/캔버스/비교 버튼), colorTab, mosaicTab, personTab
tests/core/*.test.ts, tests/person/*.test.ts, tests/e2e/smoke.spec.ts
```

---

### Task 1: 프로젝트 뼈대와 ImageBuf

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/core/image.ts`
- Test: `tests/core/image.test.ts`

**Interfaces:**
- Produces:
  - `interface ImageBuf { width: number; height: number; data: Uint8ClampedArray }` (RGBA)
  - `createBuf(w: number, h: number, fill?: [number, number, number, number]): ImageBuf`
  - `cloneBuf(b: ImageBuf): ImageBuf`
  - `downscale(b: ImageBuf, maxSide: number): ImageBuf` — 긴 변이 maxSide 이하면 같은 크기 복제본
  - `loadImageFile(file: File): Promise<ImageBuf>` — `createImageBitmap(file, { imageOrientation: 'from-image' })`로 EXIF 회전 반영
  - `exportPng(b: ImageBuf): Promise<Blob>`

- [ ] **Step 1:** Vite(vanilla-ts)로 프로젝트를 만들고 `vitest`, `@playwright/test`를 dev 의존성에 추가한다. `npm test`는 vitest를 실행한다. `.gitignore`에 `node_modules`, `dist`.
- [ ] **Step 2: Write the failing test** (`image.test.ts`)
  - `createBuf(4,2,[10,20,30,255])`의 `data.length === 32`이고 `data[0..3]`이 `[10,20,30,255]`.
  - `downscale(createBuf(2000,1000), 1000)`은 `width===1000, height===500`.
  - `downscale(createBuf(100,50), 1000)`은 100x50이고 입력과 다른 객체.
- [ ] **Step 3:** `npm test` 실행 → FAIL (모듈 없음).
- [ ] **Step 4:** `image.ts`에 위 시그니처를 구현한다. `downscale`은 쌍선형 또는 박스 평균. `loadImageFile`/`exportPng`는 브라우저 전용(`OffscreenCanvas` 또는 `canvas`)이라 단위 테스트에서 제외하고 Task 8의 e2e에서 검증한다.
- [ ] **Step 5:** `npm test` → PASS.
- [ ] **Step 6: Commit** `git add -A && git commit -m "scaffold project and ImageBuf"`

### Task 2: 수동 색 보정 (노출, 대비, 색온도, 채도)

**Files:**
- Create: `src/core/color.ts`
- Test: `tests/core/color.test.ts`

**Interfaces:**
- Consumes: `ImageBuf`, `cloneBuf`
- Produces:
  - `interface Adjust { exposure: number; contrast: number; temperature: number; saturation: number }` (각 -100..100, 0이 중립)
  - `const NEUTRAL: Adjust` (전부 0)
  - `applyAdjust(src: ImageBuf, a: Adjust): ImageBuf` — 새 버퍼를 돌려주고 입력은 바꾸지 않는다. 알파는 보존.

- [ ] **Step 1: Write the failing test** (회색 128 단색 8x8 이미지 사용)
  - `applyAdjust(img, NEUTRAL)`의 data가 입력과 바이트까지 동일.
  - `exposure: +50`이면 R/G/B 평균이 입력보다 크고, `exposure: -50`이면 작다.
  - `saturation: -100`이면 임의의 색 픽셀(200,100,50)이 R=G=B(회색)가 된다.
  - `temperature: +50`이면 R은 늘고 B는 줄어든다.
  - `contrast: +50`이면 밝은 픽셀(200)은 더 밝아지고 어두운 픽셀(60)은 더 어두워진다.
  - 알파값(예: 77)이 출력에서도 77.
- [ ] **Step 2:** `npm test -- color` → FAIL.
- [ ] **Step 3:** `applyAdjust` 구현. 한 번의 픽셀 루프에서 노출→색온도→대비→채도 순으로 처리하고 0..255로 clamp. 중립이면 복제본을 바로 돌려준다.
- [ ] **Step 4:** `npm test -- color` → PASS.
- [ ] **Step 5: Commit** `git commit -am "add manual color adjust"`

### Task 3: 템플릿, 자동 보정, 강도

**Files:**
- Create: `src/core/templates.ts`
- Test: `tests/core/templates.test.ts`

**Interfaces:**
- Consumes: `Adjust`, `applyAdjust`, `ImageBuf`
- Produces:
  - `interface Template { id: string; label: string; adjust: Adjust; autoLevels?: boolean }`
  - `const TEMPLATES: Template[]` — id 순서: `auto`(자동, autoLevels 켬), `portrait`(인물), `landscape`(풍경), `food`(음식), `warm`(따뜻함)
  - `const DEFAULT_INTENSITY = 70`
  - `autoLevels(src: ImageBuf): ImageBuf` — 밝기 하위 1% / 상위 99%를 0/255로 늘린다
  - `applyTemplate(src: ImageBuf, t: Template, intensity: number): ImageBuf` — 템플릿 100% 결과와 원본을 `intensity/100`로 섞는다 (`out = src + (full - src) * intensity / 100`). intensity는 0..100으로 clamp.

- [ ] **Step 1: Write the failing test** (가로 그라디언트 + 색 패치가 있는 32x32 합성 이미지)
  - 모든 템플릿에서 `applyTemplate(img, t, 0)`이 입력과 바이트까지 동일.
  - 모든 템플릿에서 `applyTemplate(img, t, 100)`이 입력과 평균 절대 차이 > 1 (눈에 띄게 바뀐다).
  - 한 템플릿에서 평균 절대 차이가 `intensity` 25 < 50 < 100 순으로 단조 증가.
  - `applyTemplate(img, t, 150)`은 100과 같고, `-10`은 0과 같다.
  - `autoLevels`에 128~160 범위로만 채운 이미지를 넣으면 출력의 최솟값 ≤ 10, 최댓값 ≥ 245.
  - `autoLevels`에 단색 이미지를 넣어도 NaN이나 예외 없이 같은 색.
- [ ] **Step 2:** `npm test -- templates` → FAIL.
- [ ] **Step 3:** 구현. 템플릿 수치는 빌더가 정하되, 자연스럽게 보이는 범위에서 위 테스트(100에서 변화 > 1)를 만족해야 한다. 단색에서는 percentile 구간이 0이 되므로 나눗셈 보호.
- [ ] **Step 4:** `npm test -- templates` → PASS.
- [ ] **Step 5: Commit** `git commit -am "add color templates with intensity"`

### Task 4: 브러시 획, 마스크, 모자이크

**Files:**
- Create: `src/core/strokes.ts`, `src/core/mosaic.ts`
- Test: `tests/core/mosaic.test.ts`

**Interfaces:**
- Produces:
  - `interface Stroke { points: { x: number; y: number }[]; radius: number; erase: boolean }` — `x,y`는 사진 크기 대비 0..1 비율, `radius`는 긴 변 대비 비율. 해상도와 상관없이 같은 모양이 나오고 되돌리기는 마지막 획 제거.
  - `interface Mask { width: number; height: number; data: Uint8Array }` (0 또는 255)
  - `rasterizeStrokes(strokes: Stroke[], w: number, h: number): Mask` — 획 순서대로 칠하고 `erase`는 지운다. 범위를 벗어난 좌표는 가장자리에서 잘린다.
  - `applyMosaic(src: ImageBuf, mask: Mask, block: number): ImageBuf` — `block`은 알갱이 한 변 픽셀 수(≥1). 마스크 안 픽셀이 포함된 알갱이는 그 알갱이 평균색으로 채운다. 마스크 밖 픽셀은 그대로. 알갱이가 사진 가장자리에서 잘려도 동작.

- [ ] **Step 1: Write the failing test**
  - 점 하나짜리 획(중심 0.5,0.5 / radius 0.1)을 100x100에 래스터화하면 (50,50)은 255, (0,0)은 0.
  - 같은 위치에 `erase: true` 획을 추가하면 (50,50)이 0.
  - 같은 획을 100x100과 200x200에 래스터화했을 때 채워진 영역 비율이 ±2% 이내.
  - 획 좌표가 `{x:-0.5,y:1.5}`처럼 범위 밖이어도 예외 없음.
  - 마스크 전체를 칠한 64x64 노이즈 이미지에 `applyMosaic(.., block=8)`: 각 8x8 블록 내부의 모든 픽셀이 같은 RGB.
  - 마스크가 비어 있으면 출력이 입력과 바이트까지 동일.
  - 마스크가 일부일 때 마스크 밖 영역의 바이트는 입력과 동일.
  - `block=1000`(사진보다 큼)에서도 예외 없이 한 가지 색.
- [ ] **Step 2:** `npm test -- mosaic` → FAIL.
- [ ] **Step 3:** `rasterizeStrokes`는 획의 인접한 점 사이를 선분으로 채워 둥근 브러시로 칠한다. `applyMosaic`은 블록 격자 기준으로 처리한다.
- [ ] **Step 4:** `npm test -- mosaic` → PASS.
- [ ] **Step 5: Commit** `git commit -am "add strokes and mosaic"`

### Task 5: 배경 잠금 변형 (warp)

**Files:**
- Create: `src/core/warp.ts`
- Test: `tests/core/warp.test.ts`

**Interfaces:**
- Consumes: `ImageBuf`, `Mask`
- Produces:
  - `interface Push { cx: number; cy: number; dx: number; dy: number; radius: number }` — 픽셀 단위. (cx,cy) 중심에서 반지름 radius 안의 내용을 (dx,dy) 방향으로 최대 길이만큼 밀어낸다 (가우시안 감쇠).
  - `applyPushes(src: ImageBuf, pushes: Push[], personMask: Mask): ImageBuf` — 역방향 샘플링(쌍선형)으로 변형한다. 변위량은 `personMask` 값(경계는 가장자리 4px 정도 부드럽게)으로 곱해서, **마스크 밖 픽셀은 바이트까지 동일**하다. 사람 영역 안에서 새로 비는 곳은 역방향 샘플링이 주변(배경 포함) 픽셀을 가져와 자연스럽게 채운다.

- [ ] **Step 1: Write the failing test** (64x64, 세로 줄무늬 배경 + 가운데 32x32 사람 영역 마스크)
  - `pushes=[]`이면 출력이 입력과 바이트까지 동일.
  - 큰 push를 사람 영역 안에 줘도 마스크 값이 0인 모든 픽셀이 입력과 바이트까지 동일 (배경 잠금).
  - 사람 영역 안 push 중심 근처 픽셀은 입력과 달라진다 (실제로 변형됨).
  - push의 반지름이 사람 영역 밖까지 걸쳐도 배경은 동일.
  - 출력에 NaN/범위 밖 값이 없고 크기가 같다.
- [ ] **Step 2:** `npm test -- warp` → FAIL.
- [ ] **Step 3:** 픽셀마다 모든 push의 변위를 합산 → `mask`로 곱함 → 그만큼 떨어진 위치를 쌍선형 샘플링. 마스크가 0인 픽셀은 샘플링 없이 입력 값을 복사한다 (바이트 동일 보장).
- [ ] **Step 4:** `npm test -- warp` → PASS.
- [ ] **Step 5: Commit** `git commit -am "add background-locked warp"`

### Task 6: 인물 파라미터 → push 변환 (상한 포함)

**Files:**
- Create: `src/person/params.ts`
- Test: `tests/person/params.test.ts`

**Interfaces:**
- Consumes: `Push`
- Produces:
  - `interface PersonParams { jaw: number; faceWidth: number; eyeSize: number; nose: number; mouthCorner: number; waist: number; arm: number; leg: number; shoulder: number }` (각 -100..100, 0 중립)
  - `const NEUTRAL_PERSON: PersonParams`
  - `interface PersonLandmarks { face?: {x:number;y:number}[]; pose?: {x:number;y:number;visibility:number}[] }` (좌표는 0..1 비율. face는 MediaPipe 468점, pose는 33점)
  - `const MAX_PUSH_RATIO = 0.06` — 한 push의 길이는 관련 신체 기준 길이(얼굴 항목은 얼굴 폭, 체형 항목은 어깨 폭)의 이 비율을 넘지 못한다.
  - `personParamsToPushes(p: PersonParams, lm: PersonLandmarks, w: number, h: number): Push[]` — 슬라이더 값을 push로 바꾼다. 모든 파라미터가 0이면 `[]`. 인식되지 않은 부위(`face`나 `pose` 없음, 또는 `visibility < 0.5`인 점)의 항목은 push를 만들지 않는다.

- [ ] **Step 1: Write the failing test** (합성 랜드마크: 얼굴 폭 0.2, 어깨 폭 0.4 비율의 단순 인형)
  - `NEUTRAL_PERSON` → `[]`.
  - `waist: 100` → push가 1개 이상, 모든 push의 `hypot(dx,dy) ≤ 0.4*w*MAX_PUSH_RATIO` (어깨 폭 기준 상한).
  - `waist: 100` 푸시는 허리 양옆에서 몸 중심 쪽을 향한다 (왼쪽 push의 dx > 0, 오른쪽 push의 dx < 0).
  - `waist: -100`은 반대 방향 (몸을 넓힘).
  - `jaw: 100` → 모든 push 길이 ≤ `0.2*w*MAX_PUSH_RATIO`.
  - `lm = { }` (인식 없음)이면 어떤 파라미터든 `[]`.
  - `lm.pose`의 허리 쪽 점 visibility가 0.2이면 `waist`는 `[]`이지만 `jaw`는 face가 있으면 push 생성.
  - 값이 ±100을 넘는 입력(150)은 100과 같은 결과.
- [ ] **Step 2:** `npm test -- params` → FAIL.
- [ ] **Step 3:** 항목별로 랜드마크 인덱스와 push 위치/방향을 정한다 (턱선: 얼굴 윤곽 점 안쪽, 눈 크기: 눈 중심에서 바깥쪽 방사 push 등). 점이 부족하면 해당 항목은 건너뛴다. 정확한 인덱스는 빌더가 MediaPipe 문서로 정한다.
- [ ] **Step 4:** `npm test -- params` → PASS.
- [ ] **Step 5: Commit** `git commit -am "map person params to bounded pushes"`

### Task 7: 파이프라인 (`render`)과 상태

**Files:**
- Create: `src/pipeline.ts`, `src/state.ts`, `src/person/analyzer.ts` (인터페이스 부분만)
- Test: `tests/core/pipeline.test.ts`

**Interfaces:**
- Consumes: Task 1~6의 모든 공개 함수
- Produces:
  - `interface PersonAnalyzer { analyze(img: ImageBuf): Promise<{ mask: Mask; landmarks: PersonLandmarks } | null> }` — 사람이 없으면 `null`
  - `interface EditState { templateId: string | null; intensities: Record<string, number>; adjust: Adjust; mosaicStrokes: Stroke[]; mosaicBlock: number; person: PersonParams; personMaskStrokes: Stroke[] }` — `intensities`는 템플릿별 강도(없으면 `DEFAULT_INTENSITY`)
  - `defaultState(): EditState`
  - `interface PersonData { mask: Mask; landmarks: PersonLandmarks }` (분석 결과, 해상도 독립이 아니라 렌더 해상도 마스크이므로 `render`가 필요 시 `resizeMask`로 맞춘다)
  - `render(src: ImageBuf, state: EditState, person?: PersonData): ImageBuf` — 순서: 인물 변형 → 템플릿(강도) → 수동 조절 → 모자이크. `personMaskStrokes`는 분석된 마스크 위에 더하거나(erase=false) 지운다(erase=true).
  - `createStore(initial: EditState)`: `{ get(): EditState; set(patch: Partial<EditState>): void; undo(): void; reset(): void; subscribe(fn: () => void): () => void }` — `set`마다 이전 상태를 기록해 `undo` 가능, `reset`은 `defaultState()`로.

- [ ] **Step 1: Write the failing test**
  - `render(img, defaultState())`가 입력과 바이트까지 동일.
  - `templateId:'warm'`, 강도 0이면 입력과 동일. 강도 100이면 달라진다.
  - 템플릿 강도가 템플릿별로 따로 저장된다: `warm`을 30, `food`를 90으로 설정해도 `warm`으로 돌아오면 30이 유지됨.
  - 사람 데이터 없이 `person` 파라미터가 0이 아니어도 예외 없이 변형 없는 결과.
  - 모자이크 획이 있는 상태에서 `render`한 결과의 마스크 안 알갱이는 균일 (Task 4 성질이 파이프라인을 거쳐도 유지).
  - 같은 `state`를 64x64와 128x128 버전의 같은 이미지에 `render`하면 모자이크 영역 비율이 비슷 (해상도 독립).
  - `store.set` 두 번 후 `undo` 두 번이면 `defaultState()`와 같은 값, `reset`도 동일.
- [ ] **Step 2:** `npm test -- pipeline` → FAIL.
- [ ] **Step 3:** 구현. `set`은 얕은 병합이며 불변성 유지(이전 객체를 변형하지 않는다).
- [ ] **Step 4:** `npm test` (전체) → PASS.
- [ ] **Step 5: Commit** `git commit -am "add render pipeline and store"`

### Task 8: 앱 화면 — 열기/저장, 탭, 원본 비교

**Files:**
- Create: `src/ui/shell.ts`, `src/main.ts`, `src/style.css`
- Modify: `index.html`
- Test: `tests/e2e/smoke.spec.ts` (Playwright, Chromium)

**Interfaces:**
- Consumes: `loadImageFile`, `exportPng`, `downscale`, `render`, `createStore`
- Produces:
  - `mountShell(root: HTMLElement, deps: { analyzer: PersonAnalyzer }): void` — 사진 열기 버튼, 캔버스, 하단 탭(`data-tab="person|color|mosaic"`), 원본 비교 버튼(`data-testid="compare"`), 저장 버튼(`data-testid="save"`), 되돌리기/처음으로 버튼. 탭 패널 컨테이너 `data-testid="panel"`을 제공하고 각 탭 모듈이 `mount(panel, ctx)`로 끼워진다 (`ctx = { store, getPreviewSource(): ImageBuf, requestRender(): void }`).
  - 원본 비교: `pointerdown`에서 원본(미리보기 축소본 그대로)을 캔버스에 그리고, `pointerup`/`pointercancel`/`pointerleave`/`lostpointercapture`/`blur`에서 보정본으로 복귀. `setPointerCapture`를 쓴다.
  - 큰 사진은 열 때 긴 변 1280px로 줄인 미리보기를 만든다. 저장은 원본 해상도 `ImageBuf`에 `render`를 다시 돌려 `exportPng`.
  - URL `?test=1`일 때 `window.__app.loadBuf(buf)`로 파일 선택 없이 사진을 주입할 수 있다 (e2e용).

- [ ] **Step 1: Write the failing test** (`smoke.spec.ts`)
  - 앱을 열면 탭 3개가 "인물, 색감, 모자이크" 순서로 보인다.
  - 테스트 모드로 합성 이미지를 주입한 뒤 색감 탭에서 템플릿을 적용하고(Task 9 이후라면 그 UI로), 캔버스 중앙 픽셀을 읽는다. `compare`를 `mouse.down()`하면 픽셀이 원본 값과 같고, `mouse.up()`하면 보정본 값으로 돌아온다.
  - `compare`를 누른 채 마우스를 버튼 밖으로 옮기고 `up`해도 보정본으로 돌아온다.
  - 세로로 찍힌(EXIF orientation=6) JPEG 픽스처를 `setInputFiles`로 열면 캔버스가 세로(height > width)로 그려진다. 픽스처는 테스트 안에서 `canvas`로 만든 가로 이미지에 EXIF 6 헤더를 붙여 생성한다.
- [ ] **Step 2:** `npx playwright test smoke` → FAIL. (Playwright는 미리 설치된 Chromium을 쓴다: `launch({ executablePath: '/opt/pw-browsers/chromium' })` 또는 기본 설정으로 실행, `--trace off`)
- [ ] **Step 3:** 셸을 구현한다. 비교 중에는 다른 입력을 막지 않되 화면만 원본으로 바꾼다.
- [ ] **Step 4:** `npx playwright test smoke` → PASS. 저장 버튼으로 받은 PNG의 크기가 원본 해상도와 같은지 확인하는 단언도 추가한다 (3000x2000 합성 이미지 주입 → 저장 → 3000x2000).
- [ ] **Step 5: Commit** `git commit -am "add app shell with compare button and export"`

### Task 9: 색감 탭

**Files:**
- Create: `src/ui/colorTab.ts`
- Modify: `src/ui/shell.ts` (탭 등록), `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: `TEMPLATES`, `DEFAULT_INTENSITY`, `applyTemplate`, `store`, `downscale`
- Produces: `mount(panel: HTMLElement, ctx): void` — 템플릿 칸(`data-testid="tpl-<id>"`, 각 칸은 지금 사진을 긴 변 96px로 줄인 뒤 그 템플릿의 **자기 현재 강도**로 적용한 썸네일), 강도 슬라이더(`data-testid="intensity"`, 선택된 템플릿의 강도), 노출/대비/색온도/채도 슬라이더(`data-testid="adj-<name>"`). 템플릿을 다시 누르면 선택 해제(원본). 슬라이더 변경은 `requestRender()`로 큰 화면에 바로 반영.

- [ ] **Step 1: Write the failing test** (e2e)
  - `tpl-warm`을 누르면 큰 캔버스 중앙 픽셀이 바뀌고, 강도 슬라이더가 70으로 시작한다.
  - 강도를 0으로 내리면 캔버스가 원본과 같고, 100이면 70일 때보다 원본에서 더 멀다.
  - `tpl-food`로 갔다가 `tpl-warm`으로 돌아오면 `warm`의 강도가 그대로 유지된다.
  - 썸네일은 템플릿마다 서로 다른 픽셀을 가진다 (적어도 `auto`와 `warm`의 썸네일이 다름).
  - 노출 슬라이더를 올리면 캔버스 중앙 픽셀 밝기가 올라간다.
- [ ] **Step 2:** `npx playwright test smoke` → FAIL.
- [ ] **Step 3:** 구현. 썸네일은 사진을 열 때 한 번 축소하고 강도 변경 시 해당 템플릿 칸만 다시 그린다.
- [ ] **Step 4:** `npx playwright test smoke` → PASS.
- [ ] **Step 5: Commit** `git commit -am "add color tab with live thumbnails and per-template intensity"`

### Task 10: 모자이크 탭

**Files:**
- Create: `src/ui/mosaicTab.ts`
- Modify: `src/ui/shell.ts`, `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Produces: `mount(panel, ctx)` — 브러시 굵기 슬라이더(`data-testid="brush-size"`), 알갱이 크기 슬라이더(`data-testid="mosaic-block"`), 지우개 토글(`data-testid="eraser"`), 되돌리기(`data-testid="mosaic-undo"`: 마지막 획 제거). 캔버스 위에서 `pointerdown→move→up`으로 한 획을 `Stroke`(0..1 비율 좌표)로 만들어 `store.set`에 추가. 칠하는 동안 칠한 위치를 반투명 표시.

- [ ] **Step 1: Write the failing test** (e2e)
  - 캔버스에서 마우스를 눌러 가운데를 드래그하면 그 영역의 픽셀이 모자이크 알갱이처럼 균일해지고, 드래그하지 않은 모서리 픽셀은 그대로다.
  - 사진 바깥(가장자리 밖)까지 끌어도 오류가 없다.
  - 지우개로 같은 곳을 칠하면 모자이크가 사라진다.
  - `mosaic-undo` 한 번이면 마지막 획이 사라진다.
  - 저장한 PNG에서 마스크 영역 알갱이의 모든 픽셀이 같은 값이다 (복구 불가).
- [ ] **Step 2:** `npx playwright test smoke` → FAIL.
- [ ] **Step 3:** 구현. 화면 좌표는 캔버스 표시 크기 기준으로 0..1로 정규화한다.
- [ ] **Step 4:** `npx playwright test smoke` → PASS.
- [ ] **Step 5: Commit** `git commit -am "add mosaic pen tab"`

### Task 11: 인물 분석(MediaPipe)과 인물 탭

**Files:**
- Create: `src/person/analyzer.ts`(MediaPipe 구현 추가), `src/ui/personTab.ts`, `public/models/*`
- Modify: `src/ui/shell.ts`, `src/main.ts`, `tests/e2e/smoke.spec.ts`
- Test: `tests/person/analyzer.test.ts`

**Interfaces:**
- Consumes: `PersonAnalyzer`, `PersonParams`, `store`, `rasterizeStrokes`
- Produces:
  - `createMediapipeAnalyzer(): PersonAnalyzer` — `ImageSegmenter`(사람 분리), `FaceLandmarker`, `PoseLandmarker`를 `public/models/`의 파일에서 로드한다 (외부 주소 호출 금지). 사람이 없으면 `null`. 여러 명이면 마스크는 모든 사람, 랜드마크는 사진에서 가장 큰 한 명.
  - `mount(panel, ctx)` — 사진을 열면 분석 진행 표시 후 사람 영역 윤곽을 보여 준다. 얼굴 슬라이더(`data-testid="p-jaw|p-faceWidth|p-eyeSize|p-nose|p-mouthCorner"`), 체형 슬라이더(`p-waist|p-arm|p-leg|p-shoulder`). 영역 브러시(`data-testid="person-brush"` / `person-eraser`)로 잘못 잡힌 곳을 더하거나 지운다 (`personMaskStrokes`). 사람이 없으면 슬라이더를 비활성화하고 "사람이 인식되지 않았어요" 안내를 표시.

- [ ] **Step 1: Write the failing test**
  - 단위: 모델 파일이 `public/models/`에 있고 `analyzer.ts`에 `http://`/`https://` 외부 주소 문자열이 없다 (파일 내용 검사).
  - e2e (가짜 `PersonAnalyzer`를 `?test=1`로 주입; 가운데 사각형 마스크 + 단순 랜드마크): 사진을 주입하면 슬라이더가 활성화된다. `p-waist`를 100으로 올리면 마스크 밖 모서리 픽셀은 그대로이고 마스크 안 일부 픽셀이 바뀐다. 슬라이더를 0으로 되돌리면 캔버스가 원본과 같다.
  - e2e: 가짜 분석기가 `null`을 돌려주면 안내 문구가 보이고 슬라이더가 비활성화되며 앱이 계속 동작한다 (다른 탭 사용 가능).
  - e2e: `person-eraser`로 마스크 일부를 지운 뒤 그 영역은 `p-waist`를 올려도 변하지 않는다.
- [ ] **Step 2:** `npm test -- analyzer`와 `npx playwright test smoke` → FAIL.
- [ ] **Step 3:** 모델 파일(`.task`)을 받아 `public/models/`에 넣는다 (`storage.googleapis.com`의 MediaPipe 공개 모델: selfie multiclass 분할, face_landmarker, pose_landmarker_lite). 분석은 미리보기 축소본(긴 변 1280px)으로 한 번만 하고 결과를 캐시한다. 슬라이더 변경은 캐시된 마스크/랜드마크로 `render`만 다시 돌린다. 저장 시에는 마스크를 원본 해상도로 `resizeMask`해서 같은 `personParamsToPushes(..., fullW, fullH)`로 변형한다.
- [ ] **Step 4:** 위 테스트 → PASS.
- [ ] **Step 5: 실제 사진 수동 확인** — 사용자가 준 인물 사진(또는 공개 샘플)으로 `npm run dev`를 열어 허리/턱선 슬라이더를 끝까지 올려 보고 배경(문틀, 수평선)이 휘지 않는지, 상한에서 더 이상 과하게 변하지 않는지 스크린샷으로 확인한다. 결과를 사용자에게 보고한다.
- [ ] **Step 6: Commit** `git commit -am "add person analysis and person tab"`

### Task 12: PWA 설치와 오프라인

**Files:**
- Create: `public/manifest.webmanifest`, `public/sw.js`, `public/icons/*`
- Modify: `index.html`, `src/main.ts`
- Test: `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Produces: manifest(이름 "사진 보정", `display: standalone`, 아이콘 192/512), service worker가 앱 파일과 `public/models/*`를 캐시해서 오프라인에서도 열린다.

- [ ] **Step 1: Write the failing test** (e2e, `npm run build && npm run preview` 대상)
  - 페이지가 manifest를 링크하고 `navigator.serviceWorker.ready`가 풀린다.
  - 서비스 워커가 활성화된 뒤 `context.setOffline(true)`로 새로고침해도 앱이 열리고 탭 3개가 보인다.
  - 앱을 쓰는 동안 외부 호스트(앱 origin이 아닌 곳)로 나가는 요청이 0건이다 (`page.on('request')`로 검사).
- [ ] **Step 2:** `npx playwright test smoke` → FAIL.
- [ ] **Step 3:** 구현. 캐시 이름에 버전을 넣어 새 배포 시 갱신.
- [ ] **Step 4:** 전체 `npm test`와 `npx playwright test` → PASS.
- [ ] **Step 5: Commit** `git commit -am "add PWA install and offline support"`

---

## Self-Review

- **스펙 대응:** 인물 보정+배경 잠금(Task 5, 6, 11) / 색감 템플릿·강도·미리보기(Task 3, 9) / 모자이크 펜(Task 4, 10) / 원본 비교(Task 8) / 기기 내 처리와 PWA(Task 8, 12) / 처음으로·되돌리기·새 파일 저장(Task 7, 8) / 개발 순서가 색감과 모자이크 먼저, 인물 보정 마지막이라는 판단 반영(Task 9, 10, 11 순서). 누락 없음.
- **타입 일관성:** `ImageBuf`, `Adjust`, `Template`, `Stroke`, `Mask`, `Push`, `PersonParams`, `PersonLandmarks`, `PersonAnalyzer`, `EditState`가 Task 간 같은 이름과 모양으로 쓰인다. `personMaskStrokes`와 `mosaicStrokes`는 둘 다 `Stroke[]`.
- **Review Focus 대응:** 1번 EXIF(Task 8 e2e), 2번 큰 사진(Task 8 저장 해상도 단언), 3번 사람 없음(Task 6 `lm = {}`, Task 11 `null`), 4번 비교 버튼 해제(Task 8), 5번 모자이크 가장자리·알갱이(Task 4, 10).
- **비율:** 스펙 한 장에 비해 계획이 길지만, 12개 태스크 대부분이 테스트 이름과 시그니처이고 구현 본문은 쓰지 않았다.
- **알려진 위험:** Task 11의 실제 보정 품질(배경이 휘지 않는지, 어색하지 않은지)은 자동 테스트로 완전히 판단할 수 없어 수동 확인 단계(Step 5)를 둔다.
