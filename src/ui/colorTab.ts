import type { Adjust } from '../core/color';
import { downscale, type ImageBuf } from '../core/image';
import { applyTemplate, DEFAULT_INTENSITY, defaultIntensityOf, TEMPLATES } from '../core/templates';
import type { TabContext, TabModule } from './shell';

const THUMB_SIDE = 96;

const ADJUSTMENTS: [keyof Adjust, string][] = [
  ['exposure', '노출'],
  ['contrast', '대비'],
  ['temperature', '색온도'],
  ['saturation', '채도'],
];

function drawThumb(canvas: HTMLCanvasElement, buf: ImageBuf): void {
  if (canvas.width !== buf.width || canvas.height !== buf.height) {
    canvas.width = buf.width;
    canvas.height = buf.height;
  }
  canvas.getContext('2d', { willReadFrequently: true })!
    .putImageData(new ImageData(buf.data as Uint8ClampedArray<ArrayBuffer>, buf.width, buf.height), 0, 0);
}

export const colorTab: TabModule = {
  mount(panel: HTMLElement, ctx: TabContext): void {
    panel.innerHTML = `
      <div class="tpl-row">
        ${TEMPLATES.map((t) => `
          <button type="button" class="tpl" data-testid="tpl-${t.id}">
            <canvas width="1" height="1"></canvas><span>${t.label}</span>
          </button>`).join('')}
      </div>
      <label class="row intensity-row">
        <span>강도</span>
        <input type="range" min="0" max="100" step="1" value="${DEFAULT_INTENSITY}" data-testid="intensity" disabled>
        <output data-testid="intensity-value">${DEFAULT_INTENSITY}</output>
      </label>
      ${ADJUSTMENTS.map(([k, label]) => `
        <label class="row">
          <span>${label}</span>
          <input type="range" min="-100" max="100" step="1" value="0" data-testid="adj-${k}">
          <output>0</output>
        </label>`).join('')}`;

    const tplButtons = new Map(TEMPLATES.map((t) => [t.id, panel.querySelector<HTMLButtonElement>(`[data-testid="tpl-${t.id}"]`)!]));
    const intensity = panel.querySelector<HTMLInputElement>('[data-testid="intensity"]')!;
    const intensityOut = panel.querySelector<HTMLOutputElement>('[data-testid="intensity-value"]')!;
    const intensityOf = (id: string) => ctx.store.get().intensities[id] ?? defaultIntensityOf(id);

    let thumbSrc: ImageBuf | null = null;

    function redrawThumb(id: string): void {
      if (!thumbSrc) return;
      const t = TEMPLATES.find((x) => x.id === id)!;
      drawThumb(tplButtons.get(id)!.querySelector('canvas')!, applyTemplate(thumbSrc, t, intensityOf(id)));
    }
    const redrawAllThumbs = () => TEMPLATES.forEach((t) => redrawThumb(t.id));

    // Thumbnails are previews of the photo that is open right now.
    ctx.onImageChange(() => {
      const src = ctx.getPreviewSource();
      thumbSrc = src ? downscale(src, THUMB_SIDE) : null;
      redrawAllThumbs();
    });

    // ---- template picking + its own intensity ---------------------------------
    for (const t of TEMPLATES) {
      tplButtons.get(t.id)!.addEventListener('click', () => {
        const cur = ctx.store.get().templateId;
        ctx.store.set({ templateId: cur === t.id ? null : t.id });
      });
    }
    intensity.addEventListener('input', () => {
      const id = ctx.store.get().templateId;
      if (!id) return;
      const v = Number(intensity.value);
      ctx.store.set({ intensities: { ...ctx.store.get().intensities, [id]: v } }, `intensity-${id}`);
    });

    // ---- manual adjustments ---------------------------------------------------
    const adjInputs = new Map<keyof Adjust, { input: HTMLInputElement; out: HTMLOutputElement }>();
    for (const [k] of ADJUSTMENTS) {
      const input = panel.querySelector<HTMLInputElement>(`[data-testid="adj-${k}"]`)!;
      const out = input.nextElementSibling as HTMLOutputElement;
      adjInputs.set(k, { input, out });
      input.addEventListener('input', () => {
        ctx.store.set({ adjust: { ...ctx.store.get().adjust, [k]: Number(input.value) } }, `adj-${k}`);
      });
    }

    // ---- keep the controls in line with the store (undo / reset / pick) ----------
    let lastIntensities = ctx.store.get().intensities;
    function sync(): void {
      const s = ctx.store.get();
      for (const [id, btn] of tplButtons) btn.classList.toggle('active', s.templateId === id);
      const sel = s.templateId;
      intensity.disabled = !sel;
      const value = sel ? intensityOf(sel) : DEFAULT_INTENSITY;
      intensity.value = String(value);
      intensityOut.textContent = String(value);
      for (const [k, { input, out }] of adjInputs) {
        input.value = String(s.adjust[k]);
        out.textContent = String(s.adjust[k]);
      }
      if (s.intensities !== lastIntensities) {
        for (const t of TEMPLATES) {
          if (s.intensities[t.id] !== lastIntensities[t.id]) redrawThumb(t.id);
        }
        lastIntensities = s.intensities;
      }
    }
    ctx.store.subscribe(sync);
    sync();
  },
};
