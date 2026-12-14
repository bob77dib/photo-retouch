import { downscale, exportPng, loadImageFile, type ImageBuf } from '../core/image';
import type { PersonAnalyzer } from '../person/analyzer';
import { defaultState, render, type PersonData } from '../pipeline';
import { createStore, type Store } from '../state';
import { nextFrame } from './frame';
import { browserSaveEnv, saveBlob } from './saveFile';

export type TabId = 'person' | 'color' | 'mosaic';

/** What a tab gets from the shell. */
export interface TabContext {
  store: Store;
  /** The (down-scaled) working image the canvas shows, or null before a photo is opened. */
  getPreviewSource(): ImageBuf | null;
  /** Redraw the canvas from the store soon (coalesced to one per frame). */
  requestRender(): void;
  /** Called whenever a new photo is opened. */
  onImageChange(fn: () => void): void;
  /** Person analysis for the current photo; set by the person tab. */
  setPerson(data: PersonData | null): void;
  getPerson(): PersonData | null;
  analyzer: PersonAnalyzer;
  /** The canvas the photo is drawn on (tabs may attach pointer handlers). */
  canvas: HTMLCanvasElement;
}

export interface TabModule {
  mount(panel: HTMLElement, ctx: TabContext): void;
}

export interface ShellDeps {
  analyzer: PersonAnalyzer;
  tabs?: Partial<Record<TabId, TabModule>>;
  /** Exposes `window.__app` for end-to-end tests. */
  testMode?: boolean;
}

const PREVIEW_MAX_SIDE = 1280;
const TAB_LABELS: [TabId, string][] = [
  ['person', '인물'],
  ['color', '색감'],
  ['mosaic', '모자이크'],
];

export function mountShell(root: HTMLElement, deps: ShellDeps): void {
  root.innerHTML = `
    <div class="app">
      <header class="bar">
        <label class="btn">사진 열기<input type="file" accept="image/*" hidden data-testid="file-input"></label>
        <span class="spacer"></span>
        <button class="btn" data-testid="undo" type="button">되돌리기</button>
        <button class="btn" data-testid="reset" type="button">처음으로</button>
        <button class="btn primary" data-testid="save" type="button">저장</button>
      </header>
      <main class="stage">
        <canvas></canvas>
        <p class="hint" data-testid="hint">사진을 열어 주세요</p>
        <button class="compare" data-testid="compare" type="button" aria-label="원본 비교 (누르고 있는 동안 원본)">👁 원본</button>
        <p class="status" data-testid="status" role="status"></p>
      </main>
      <section class="panel" data-testid="panel"></section>
      <nav class="tabs">${TAB_LABELS.map(([id, label]) => `<button type="button" data-tab="${id}">${label}</button>`).join('')}</nav>
    </div>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const canvas = $<HTMLCanvasElement>('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const hint = $('[data-testid="hint"]');
  const status = $('[data-testid="status"]');
  const panel = $('[data-testid="panel"]');
  const compare = $<HTMLButtonElement>('[data-testid="compare"]');

  const store = createStore(defaultState());
  let original: ImageBuf | null = null;
  let preview: ImageBuf | null = null;
  let person: PersonData | null = null;
  let showOriginal = false;
  let raf = 0;
  const imageListeners: (() => void)[] = [];

  const say = (msg: string) => { status.textContent = msg; };

  function draw(buf: ImageBuf): void {
    if (canvas.width !== buf.width || canvas.height !== buf.height) {
      canvas.width = buf.width;
      canvas.height = buf.height;
    }
    g.putImageData(new ImageData(buf.data as Uint8ClampedArray<ArrayBuffer>, buf.width, buf.height), 0, 0);
  }

  function paint(): void {
    raf = 0;
    if (!preview) return;
    draw(showOriginal ? preview : render(preview, store.get(), person ?? undefined));
  }

  function requestRender(): void {
    if (!raf) raf = requestAnimationFrame(paint);
  }

  function setImage(buf: ImageBuf): void {
    original = buf;
    preview = downscale(buf, PREVIEW_MAX_SIDE);
    person = null;
    store.reset();
    hint.hidden = true;
    say('');
    imageListeners.forEach((f) => f());
    requestRender();
  }

  store.subscribe(requestRender);

  // ---- tabs -------------------------------------------------------------
  const ctx: TabContext = {
    store,
    getPreviewSource: () => preview,
    requestRender,
    onImageChange: (fn) => { imageListeners.push(fn); },
    setPerson: (d) => { person = d; requestRender(); },
    getPerson: () => person,
    analyzer: deps.analyzer,
    canvas,
  };
  for (const [id] of TAB_LABELS) {
    const section = document.createElement('div');
    section.dataset.panel = id;
    section.hidden = true;
    panel.appendChild(section);
    const mod = deps.tabs?.[id];
    if (mod) mod.mount(section, ctx);
    else section.textContent = '준비 중이에요';
  }
  const tabButtons = root.querySelectorAll<HTMLButtonElement>('[data-tab]');
  function selectTab(id: TabId): void {
    tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === id));
    panel.querySelectorAll<HTMLElement>('[data-panel]').forEach((s) => { s.hidden = s.dataset.panel !== id; });
  }
  tabButtons.forEach((b) => b.addEventListener('click', () => selectTab(b.dataset.tab as TabId)));
  selectTab('color');

  // ---- compare button: original only while held -----------------------------
  const release = () => {
    if (!showOriginal) return;
    showOriginal = false;
    compare.classList.remove('held');
    requestRender();
  };
  compare.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    compare.setPointerCapture(e.pointerId);
    showOriginal = true;
    compare.classList.add('held');
    requestRender();
  });
  compare.addEventListener('pointerup', release);
  compare.addEventListener('pointercancel', release);
  compare.addEventListener('lostpointercapture', release);
  compare.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);

  // ---- open / undo / reset / save ---------------------------------------------
  $<HTMLInputElement>('[data-testid="file-input"]').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    say('여는 중…');
    try {
      const { buf, downscaledFrom } = await loadImageFile(file);
      setImage(buf);
      if (downscaledFrom) {
        say(`큰 사진(${downscaledFrom.width}×${downscaledFrom.height})이라 ${buf.width}×${buf.height}로 줄여서 열었어요`);
      }
    } catch {
      say('이 사진은 열 수 없어요');
    }
    input.value = '';
  });
  $('[data-testid="undo"]').addEventListener('click', () => store.undo());
  $('[data-testid="reset"]').addEventListener('click', () => store.reset());

  const saveBtn = $<HTMLButtonElement>('[data-testid="save"]');
  saveBtn.addEventListener('click', async () => {
    if (!original) { say('먼저 사진을 열어 주세요'); return; }
    saveBtn.disabled = true;
    say('저장하는 중…');
    await nextFrame(); // let the message show before the heavy full-size render
    try {
      const blob = await exportPng(render(original, store.get(), person ?? undefined));
      const env = browserSaveEnv();
      if (env.ios) say('공유 화면에서 "이미지 저장"을 누르면 사진첩에 저장돼요');
      const result = await saveBlob(blob, `retouched-${Date.now()}.png`, env);
      say(result === 'cancelled' ? '저장을 취소했어요' : result === 'shared' ? '저장했어요' : '저장했어요 (다운로드 폴더)');
    } catch {
      say('저장하지 못했어요');
    } finally {
      saveBtn.disabled = false;
    }
  });

  // ---- test hook -----------------------------------------------------------
  if (deps.testMode) {
    (window as unknown as { __app: unknown }).__app = {
      store,
      loadSynthetic(w: number, h: number) {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4;
            data[i] = 40 + (x / w) * 160;
            data[i + 1] = 60 + (y / h) * 120;
            data[i + 2] = 90 + ((x + y) % 64);
            data[i + 3] = 255;
          }
        }
        setImage({ width: w, height: h, data });
      },
    };
  }
}
