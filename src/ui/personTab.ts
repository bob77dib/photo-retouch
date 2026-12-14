import { rasterizeStrokes, type Stroke } from '../core/strokes';
import { availableParams, type PersonParams } from '../person/params';
import { nextFrame } from './frame';
import type { TabContext, TabModule } from './shell';

const FACE: [keyof PersonParams, string][] = [
  ['jaw', '턱선'],
  ['faceWidth', '얼굴 폭'],
  ['eyeSize', '눈 크기'],
  ['nose', '코'],
  ['mouthCorner', '입꼬리'],
];
const BODY: [keyof PersonParams, string][] = [
  ['waist', '허리'],
  ['arm', '팔'],
  ['leg', '다리'],
  ['shoulder', '어깨'],
];
const DEFAULT_BRUSH = 40; // 1/1000 of the long side

const sliderRow = ([k, label]: [keyof PersonParams, string]) => `
  <label class="row">
    <span>${label}</span>
    <input type="range" min="-100" max="100" step="1" value="0" disabled data-testid="p-${k}" data-group="${FACE.some(([f]) => f === k) ? 'face' : 'body'}">
    <output>0</output>
  </label>`;

export const personTab: TabModule = {
  mount(panel: HTMLElement, ctx: TabContext): void {
    panel.innerHTML = `
      <p class="person-status" data-testid="person-status">사진을 열면 사람을 찾아요</p>
      <h3 class="group">얼굴</h3>${FACE.map(sliderRow).join('')}
      <h3 class="group">체형</h3>${BODY.map(sliderRow).join('')}
      <h3 class="group">사람 영역 고치기</h3>
      <div class="btn-row">
        <button type="button" class="btn" data-testid="person-brush" aria-pressed="false">영역 추가</button>
        <button type="button" class="btn" data-testid="person-eraser" aria-pressed="false">영역 지우기</button>
        <button type="button" class="btn" data-testid="person-undo">마지막 획 취소</button>
      </div>
      <label class="row">
        <span>펜 굵기</span>
        <input type="range" min="5" max="120" step="1" value="${DEFAULT_BRUSH}" data-testid="p-brush-size">
        <output>${DEFAULT_BRUSH}</output>
      </label>
      <p class="note">초록 윤곽 밖은 보정해도 절대 움직이지 않아요. 윤곽이 어긋났으면 펜으로 고쳐 주세요.</p>`;

    const status = panel.querySelector<HTMLElement>('[data-testid="person-status"]')!;
    const sliders = new Map<keyof PersonParams, HTMLInputElement>();
    for (const [k] of [...FACE, ...BODY]) sliders.set(k, panel.querySelector(`[data-testid="p-${k}"]`)!);
    const out = (el: HTMLInputElement) => el.parentElement!.querySelector('output')!;
    const brushBtn = panel.querySelector<HTMLButtonElement>('[data-testid="person-brush"]')!;
    const eraserBtn = panel.querySelector<HTMLButtonElement>('[data-testid="person-eraser"]')!;
    const brushSize = panel.querySelector<HTMLInputElement>('[data-testid="p-brush-size"]')!;

    // ---- outline overlay (on the photo, only while this tab is showing) ---------------------
    const stage = ctx.canvas.parentElement!;
    const outline = document.createElement('canvas');
    outline.className = 'outline';
    outline.dataset.testid = 'person-outline';
    outline.hidden = true;
    stage.appendChild(outline);

    const tabActive = () => !panel.hidden;

    function drawOutline(): void {
      const person = ctx.getPerson();
      outline.hidden = !(tabActive() && person);
      if (outline.hidden || !person) return;
      const strokes = ctx.store.get().personMaskStrokes;
      const mask = strokes.length ? rasterizeStrokes(strokes, person.mask.width, person.mask.height, person.mask) : person.mask;
      const { width: w, height: h, data } = mask;
      if (outline.width !== w || outline.height !== h) { outline.width = w; outline.height = h; }
      const img = new ImageData(w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (!data[i]) continue;
          const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !data[i - 1] || !data[i + 1] || !data[i - w] || !data[i + w];
          if (!edge) continue;
          const o = i * 4;
          img.data[o] = 80; img.data[o + 1] = 235; img.data[o + 2] = 140; img.data[o + 3] = 255;
        }
      }
      outline.getContext('2d')!.putImageData(img, 0, 0);
      // sit exactly on top of the displayed photo
      const c = ctx.canvas.getBoundingClientRect();
      const s = stage.getBoundingClientRect();
      Object.assign(outline.style, { left: `${c.left - s.left}px`, top: `${c.top - s.top}px`, width: `${c.width}px`, height: `${c.height}px` });
    }
    new MutationObserver(drawOutline).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
    window.addEventListener('resize', drawOutline);

    // ---- analysis of each newly opened photo ------------------------------------------------
    let token = 0;
    const labelOf = new Map([...FACE, ...BODY]);
    ctx.onImageChange(() => {
      const mine = ++token;
      const src = ctx.getPreviewSource();
      ctx.setPerson(null);
      for (const el of sliders.values()) el.disabled = true;
      drawOutline();
      if (!src) return;
      status.textContent = '사람을 찾는 중…';
      // let the photo and this message paint before the (blocking) analysis starts
      nextFrame().then(() => ctx.analyzer.analyze(src)).then(
        (data) => {
          if (mine !== token) return; // a newer photo was opened meanwhile
          ctx.setPerson(data);
          if (!data) {
            status.textContent = '사람이 인식되지 않았어요. 색감과 모자이크는 그대로 쓸 수 있어요.';
          } else {
            // Enable only the sliders that can do something for the parts that were actually recognized.
            const avail = availableParams(data.landmarks, 1000, 1000);
            for (const [k, el] of sliders) el.disabled = !avail[k];
            const off = (list: [keyof PersonParams, string][]) => list.filter(([k]) => !avail[k]);
            const faceOff = off(FACE), bodyOff = off(BODY);
            let note = '';
            if (faceOff.length === FACE.length) note = ' 얼굴은 인식되지 않았어요.';
            else if (bodyOff.length === BODY.length) note = ' 몸은 인식되지 않았어요.';
            else if (faceOff.length + bodyOff.length > 0) {
              const names = [...faceOff, ...bodyOff].map(([k]) => labelOf.get(k)).join(', ');
              note = ` ${names}은(는) 사진에 충분히 보이지 않아 쓸 수 없어요.`;
            }
            status.textContent = note ? `사람을 찾았어요.${note}` : '사람을 찾았어요';
          }
          drawOutline();
        },
        (err) => {
          if (mine !== token) return;
          console.error(err);
          status.textContent = '인물 분석에 실패했어요. 색감과 모자이크는 그대로 쓸 수 있어요.';
        },
      );
    });

    // ---- sliders ----------------------------------------------------------------------------
    for (const [k, el] of sliders) {
      el.addEventListener('input', () => {
        ctx.store.set({ person: { ...ctx.store.get().person, [k]: Number(el.value) } }, `p-${k}`);
      });
    }
    brushSize.addEventListener('input', () => { out(brushSize).textContent = brushSize.value; });

    // ---- brush for fixing the person area -------------------------------------------------------
    let mode: 'paint' | 'erase' | null = null;
    const setMode = (m: 'paint' | 'erase' | null) => {
      mode = mode === m ? null : m;
      for (const [btn, name] of [[brushBtn, 'paint'], [eraserBtn, 'erase']] as const) {
        btn.setAttribute('aria-pressed', String(mode === name));
        btn.classList.toggle('active', mode === name);
      }
    };
    brushBtn.addEventListener('click', () => setMode('paint'));
    eraserBtn.addEventListener('click', () => setMode('erase'));
    panel.querySelector('[data-testid="person-undo"]')!.addEventListener('click', () => {
      const s = ctx.store.get().personMaskStrokes;
      if (s.length) ctx.store.set({ personMaskStrokes: s.slice(0, -1) });
    });

    const canvas = ctx.canvas;
    let strokeId = 0;
    let active: { pointerId: number; key: string; base: Stroke[]; stroke: Stroke } | null = null;
    const toPoint = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };
    const commit = () => {
      if (!active) return;
      ctx.store.set(
        { personMaskStrokes: [...active.base, { ...active.stroke, points: [...active.stroke.points] }] },
        active.key,
      );
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (!tabActive() || !mode || !ctx.getPerson() || active || e.button > 0) return;
      canvas.setPointerCapture(e.pointerId);
      active = {
        pointerId: e.pointerId,
        key: `person-stroke-${++strokeId}`,
        base: ctx.store.get().personMaskStrokes,
        stroke: { points: [toPoint(e)], radius: Number(brushSize.value) / 1000, erase: mode === 'erase' },
      };
      commit();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!active || e.pointerId !== active.pointerId) return;
      active.stroke.points.push(toPoint(e));
      commit();
    });
    const finish = (e: PointerEvent) => { if (active && e.pointerId === active.pointerId) active = null; };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    canvas.addEventListener('lostpointercapture', finish); // capture lost without an up: end the stroke, don't keep painting

    // ---- keep controls and outline in line with the store (undo / reset / edits) ------------------
    ctx.store.subscribe(() => {
      const p = ctx.store.get().person;
      for (const [k, el] of sliders) {
        if (el.value !== String(p[k])) el.value = String(p[k]);
        out(el).textContent = String(p[k]);
      }
      drawOutline();
    });
  },
};
