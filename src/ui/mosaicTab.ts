import type { Stroke } from '../core/strokes';
import type { TabContext, TabModule } from './shell';

/** Brush radius slider unit: 1/1000 of the photo's long side. */
const DEFAULT_BRUSH = 40;

export const mosaicTab: TabModule = {
  mount(panel: HTMLElement, ctx: TabContext): void {
    panel.innerHTML = `
      <label class="row">
        <span>펜 굵기</span>
        <input type="range" min="5" max="120" step="1" value="${DEFAULT_BRUSH}" data-testid="brush-size">
        <output>${DEFAULT_BRUSH}</output>
      </label>
      <label class="row">
        <span>알갱이</span>
        <input type="range" min="8" max="60" step="1" value="${ctx.store.get().mosaicBlock}" data-testid="mosaic-block">
        <output>${ctx.store.get().mosaicBlock}</output>
      </label>
      <div class="btn-row">
        <button type="button" class="btn" data-testid="eraser" aria-pressed="false">지우개</button>
        <button type="button" class="btn" data-testid="mosaic-undo">마지막 획 취소</button>
      </div>
      <p class="note">사진 위를 손가락으로 칠하면 그 부분만 모자이크돼요. 저장하면 가린 부분은 원본으로 복구되지 않아요.</p>`;

    const brush = panel.querySelector<HTMLInputElement>('[data-testid="brush-size"]')!;
    const block = panel.querySelector<HTMLInputElement>('[data-testid="mosaic-block"]')!;
    const eraser = panel.querySelector<HTMLButtonElement>('[data-testid="eraser"]')!;
    const undo = panel.querySelector<HTMLButtonElement>('[data-testid="mosaic-undo"]')!;
    const out = (el: HTMLInputElement) => el.parentElement!.querySelector('output')!;

    let erasing = false;
    brush.addEventListener('input', () => { out(brush).textContent = brush.value; });
    block.addEventListener('input', () => {
      ctx.store.set({ mosaicBlock: Number(block.value) }, 'mosaic-block');
    });
    eraser.addEventListener('click', () => {
      erasing = !erasing;
      eraser.setAttribute('aria-pressed', String(erasing));
      eraser.classList.toggle('active', erasing);
    });
    undo.addEventListener('click', () => {
      const strokes = ctx.store.get().mosaicStrokes;
      if (strokes.length > 0) ctx.store.set({ mosaicStrokes: strokes.slice(0, -1) });
    });

    // keep the block slider in line with undo / reset
    ctx.store.subscribe(() => {
      const v = String(ctx.store.get().mosaicBlock);
      if (block.value !== v) block.value = v;
      out(block).textContent = v;
    });

    // ---- painting on the photo ----------------------------------------------------
    const canvas = ctx.canvas;
    let strokeId = 0;
    let active: { pointerId: number; key: string; base: Stroke[]; stroke: Stroke } | null = null;

    const toPoint = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };
    // Re-publishes the in-progress stroke; all updates of one stroke share an undo step.
    const commit = () => {
      if (!active) return;
      const stroke = { ...active.stroke, points: [...active.stroke.points] };
      ctx.store.set({ mosaicStrokes: [...active.base, stroke] }, active.key);
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (panel.hidden || !ctx.getPreviewSource() || active || e.button > 0) return;
      canvas.setPointerCapture(e.pointerId);
      active = {
        pointerId: e.pointerId,
        key: `mosaic-stroke-${++strokeId}`,
        base: ctx.store.get().mosaicStrokes,
        stroke: { points: [toPoint(e)], radius: Number(brush.value) / 1000, erase: erasing },
      };
      commit();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!active || e.pointerId !== active.pointerId) return;
      active.stroke.points.push(toPoint(e));
      commit();
    });
    const finish = (e: PointerEvent) => {
      if (active && e.pointerId === active.pointerId) active = null;
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    canvas.addEventListener('lostpointercapture', finish); // capture lost without an up: end the stroke, don't keep painting
  },
};
