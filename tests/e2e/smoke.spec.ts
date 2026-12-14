import { expect, test, type Page } from '@playwright/test';

/** Wait for the app's coalesced render (requestAnimationFrame) to land on the canvas. */
const settle = (page: Page) =>
  page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

const centerPixel = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector('canvas')!;
    const d = c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
    return [d[0], d[1], d[2]];
  });

const canvasSize = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector('canvas')!;
    return { w: c.width, h: c.height };
  });

type TestApp = {
  loadSynthetic(w: number, h: number): void;
  store: { set(p: object): void };
};
declare global {
  interface Window {
    __app: TestApp;
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/?test=1');
  await page.waitForFunction(() => !!window.__app);
});

test('shows the three tabs in order: 인물, 색감, 모자이크', async ({ page }) => {
  const labels = await page.locator('[data-tab]').allTextContents();
  expect(labels.map((s) => s.trim())).toEqual(['인물', '색감', '모자이크']);
  const ids = await page.locator('[data-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab')));
  expect(ids).toEqual(['person', 'color', 'mosaic']);
});

test('compare button shows the original only while held', async ({ page }) => {
  await page.evaluate(() => window.__app.loadSynthetic(400, 300));
  await settle(page);
  const original = await centerPixel(page);

  await page.evaluate(() => window.__app.store.set({ templateId: 'warm', intensities: { warm: 100 } }));
  await settle(page);
  const edited = await centerPixel(page);
  expect(edited).not.toEqual(original);

  const box = (await page.getByTestId('compare').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await settle(page);
  expect(await centerPixel(page)).toEqual(original);
  await page.mouse.up();
  await settle(page);
  expect(await centerPixel(page)).toEqual(edited);
});

test('compare button returns to the edited picture even if released away from the button', async ({ page }) => {
  await page.evaluate(() => window.__app.loadSynthetic(400, 300));
  await page.evaluate(() => window.__app.store.set({ templateId: 'warm', intensities: { warm: 100 } }));
  await settle(page);
  const edited = await centerPixel(page);

  const box = (await page.getByTestId('compare').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await settle(page);
  expect(await centerPixel(page)).toEqual(edited);
});

test('opens a portrait phone photo upright (EXIF orientation 6)', async ({ page }) => {
  // Make a landscape JPEG (120x80) in the page, then splice an EXIF "rotate 90° CW" tag into it.
  const jpegB64 = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 120; c.height = 80;
    const g = c.getContext('2d')!;
    g.fillStyle = '#3a7'; g.fillRect(0, 0, 120, 80);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    bytes.forEach((b) => (s += String.fromCharCode(b)));
    return btoa(s);
  });
  const jpeg = Buffer.from(jpegB64, 'base64');
  const exif = Buffer.from([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,       // APP1 "Exif\0\0"
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,                   // TIFF header (little endian)
    0x01, 0x00,                                                       // one IFD entry
    0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, // Orientation = 6
    0x00, 0x00, 0x00, 0x00,                                           // no next IFD
  ]);
  const withExif = Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]);

  await page.getByTestId('file-input').setInputFiles({ name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: withExif });
  await expect(page.getByTestId('hint')).toBeHidden(); // the photo has been opened
  await settle(page);
  const { w, h } = await canvasSize(page);
  expect({ w, h }).toEqual({ w: 80, h: 120 });
  expect(h).toBeGreaterThan(w); // upright portrait, not lying on its side
});

test('saves at the original resolution, not the preview resolution', async ({ page }) => {
  await page.evaluate(() => window.__app.loadSynthetic(3000, 2000));
  await settle(page);
  const preview = await canvasSize(page);
  expect(Math.max(preview.w, preview.h)).toBeLessThanOrEqual(1280);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save').click()]);
  const path = await download.path();
  const fs = await import('node:fs');
  const png = fs.readFileSync(path!);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)).toBe(3000);
  expect(png.readUInt32BE(20)).toBe(2000);
});

// ---- 색감 탭 ------------------------------------------------------------------

const setRange = (page: Page, testId: string, value: number) =>
  page.getByTestId(testId).evaluate((el, v) => {
    const input = el as HTMLInputElement;
    input.value = String(v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const thumbPixel = (page: Page, id: string) =>
  page.getByTestId(`tpl-${id}`).locator('canvas').evaluate((c) => {
    const cv = c as HTMLCanvasElement;
    const d = cv.getContext('2d')!.getImageData(cv.width >> 1, cv.height >> 1, 1, 1).data;
    return [d[0], d[1], d[2]];
  });

test.describe('color tab', () => {
  let original: number[];
  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => window.__app.loadSynthetic(400, 300));
    await settle(page);
    original = await centerPixel(page);
  });

  test('picking a template edits the picture and starts at intensity 70', async ({ page }) => {
    await page.getByTestId('tpl-warm').click();
    await settle(page);
    expect(await centerPixel(page)).not.toEqual(original);
    expect(await page.getByTestId('intensity').inputValue()).toBe('70');
  });

  test('intensity 0 shows the original and 100 is stronger than 70', async ({ page }) => {
    await page.getByTestId('tpl-warm').click();
    await settle(page);
    const at70 = await centerPixel(page);
    await setRange(page, 'intensity', 0);
    await settle(page);
    expect(await centerPixel(page)).toEqual(original);
    await setRange(page, 'intensity', 100);
    await settle(page);
    expect(dist(await centerPixel(page), original)).toBeGreaterThan(dist(at70, original));
  });

  test('each template keeps its own intensity', async ({ page }) => {
    await page.getByTestId('tpl-warm').click();
    await setRange(page, 'intensity', 30);
    await page.getByTestId('tpl-food').click();
    expect(await page.getByTestId('intensity').inputValue()).toBe('70');
    await setRange(page, 'intensity', 90);
    await page.getByTestId('tpl-warm').click();
    expect(await page.getByTestId('intensity').inputValue()).toBe('30');
  });

  test('tapping the selected template again clears it', async ({ page }) => {
    await page.getByTestId('tpl-warm').click();
    await page.getByTestId('tpl-warm').click();
    await settle(page);
    expect(await centerPixel(page)).toEqual(original);
  });

  test('thumbnails are previews of this photo, different per template', async ({ page }) => {
    const auto = await thumbPixel(page, 'auto');
    const warm = await thumbPixel(page, 'warm');
    const food = await thumbPixel(page, 'food');
    expect(auto).not.toEqual(warm);
    expect(warm).not.toEqual(food);
  });

  test('the nine photo looks come after the basic templates, each with a preview, and start at 100%', async ({ page }) => {
    const ids = await page.locator('[data-testid^="tpl-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.slice(4)));
    expect(ids).toEqual(['auto', 'portrait', 'landscape', 'food', 'warm',
      'icecream', 'g12', 'flashwhite', 'spotlight', 'deepflash', 'softflash', 'mattefilm', 'natural', 'cinema']);
    expect(await page.getByTestId('tpl-icecream').innerText()).toBe('아이스크림');
    expect(await thumbPixel(page, 'cinema')).not.toEqual(await thumbPixel(page, 'icecream'));

    await page.getByTestId('tpl-deepflash').click();
    await settle(page);
    expect(await page.getByTestId('intensity').inputValue()).toBe('100');
    expect(await centerPixel(page)).not.toEqual(original);
    await page.getByTestId('tpl-warm').click(); // a basic template still starts at 70
    expect(await page.getByTestId('intensity').inputValue()).toBe('70');
  });

  test('a photo look at 100% is what gets saved, at full resolution', async ({ page }) => {
    await page.getByTestId('tpl-flashwhite').click();
    await settle(page);
    const preview = await centerPixel(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save').click()]);
    const fs = await import('node:fs');
    const png = fs.readFileSync((await download.path())!);
    expect(png.readUInt32BE(16)).toBe(400);
    const saved = await page.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
      const d = g.getImageData(img.width >> 1, img.height >> 1, 1, 1).data; return [d[0], d[1], d[2]];
    }, png.toString('base64'));
    expect(dist(saved, preview)).toBeLessThan(6);
  });

  test('a thumbnail follows its template intensity', async ({ page }) => {
    const before = await thumbPixel(page, 'warm');
    await page.getByTestId('tpl-warm').click();
    await setRange(page, 'intensity', 0);
    const flat = await thumbPixel(page, 'warm');
    expect(dist(flat, before)).toBeGreaterThan(0);
  });

  test('exposure slider brightens the picture', async ({ page }) => {
    await setRange(page, 'adj-exposure', 60);
    await settle(page);
    const after = await centerPixel(page);
    expect(after[0] + after[1] + after[2]).toBeGreaterThan(original[0] + original[1] + original[2]);
  });

  test('undo and reset bring the sliders back', async ({ page }) => {
    await setRange(page, 'adj-exposure', 60);
    await page.getByTestId('reset').click();
    await settle(page);
    expect(await page.getByTestId('adj-exposure').inputValue()).toBe('0');
    expect(await centerPixel(page)).toEqual(original);
  });
});

// ---- 모자이크 탭 ----------------------------------------------------------------

/** Share of horizontally adjacent pixel pairs (row y, x0..x1) whose RGB is identical. 1 = fully blocky. */
const equalAdjacentRatio = (page: Page, y: number, x0: number, x1: number, pngB64?: string) =>
  page.evaluate(
    async ({ y, x0, x1, pngB64 }) => {
      let g: CanvasRenderingContext2D;
      if (pngB64) {
        const bytes = Uint8Array.from(atob(pngB64), (c) => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        g = c.getContext('2d')!;
        g.drawImage(bmp, 0, 0);
      } else {
        g = document.querySelector('canvas')!.getContext('2d')!;
      }
      const d = g.getImageData(x0, y, x1 - x0 + 1, 1).data;
      let same = 0, pairs = 0;
      for (let i = 0; i + 4 < d.length; i += 4) {
        pairs++;
        if (d[i] === d[i + 4] && d[i + 1] === d[i + 5] && d[i + 2] === d[i + 6]) same++;
      }
      return same / pairs;
    },
    { y, x0, x1, pngB64 },
  );

/** Drag over the photo using fractions of the canvas box. */
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.locator('canvas').first().boundingBox())!;
  const at = ([fx, fy]: [number, number]) => [box.x + box.width * fx, box.y + box.height * fy] as const;
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]), { steps: 5 });
  await page.mouse.move(...at(to), { steps: 5 });
  await page.mouse.up();
  await settle(page);
}

test.describe('mosaic tab', () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate(() => window.__app.loadSynthetic(400, 300));
    await page.locator('[data-tab="mosaic"]').click();
    await settle(page);
  });

  test('painting over the photo mosaics only where you painted', async ({ page }) => {
    expect(await equalAdjacentRatio(page, 150, 100, 300)).toBeLessThan(0.2);
    const cornerBefore = await page.evaluate(() => Array.from(document.querySelector('canvas')!.getContext('2d')!.getImageData(2, 2, 1, 1).data));
    await drag(page, [0.3, 0.5], [0.7, 0.5]);
    expect(await equalAdjacentRatio(page, 150, 140, 260)).toBeGreaterThan(0.6);
    const cornerAfter = await page.evaluate(() => Array.from(document.querySelector('canvas')!.getContext('2d')!.getImageData(2, 2, 1, 1).data));
    expect(cornerAfter).toEqual(cornerBefore);
  });

  test('dragging past the edge of the photo causes no error', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await drag(page, [0.9, 0.9], [1.4, 1.3]);
    await drag(page, [0.1, 0.1], [-0.3, -0.2]);
    expect(errors).toEqual([]);
  });

  test('the eraser removes the mosaic again', async ({ page }) => {
    await drag(page, [0.3, 0.5], [0.7, 0.5]);
    await page.getByTestId('eraser').click();
    await drag(page, [0.2, 0.5], [0.8, 0.5]);
    expect(await equalAdjacentRatio(page, 150, 140, 260)).toBeLessThan(0.2);
  });

  test('the mosaic undo button removes only the last stroke', async ({ page }) => {
    await drag(page, [0.3, 0.3], [0.7, 0.3]);
    await drag(page, [0.3, 0.7], [0.7, 0.7]);
    await page.getByTestId('mosaic-undo').click();
    await settle(page);
    expect(await equalAdjacentRatio(page, 210, 140, 260)).toBeLessThan(0.2); // second stroke gone
    expect(await equalAdjacentRatio(page, 90, 140, 260)).toBeGreaterThan(0.6); // first stroke stays
  });

  test('a bigger mosaic block size makes bigger blocks', async ({ page }) => {
    await setRange(page, 'mosaic-block', 4);
    await drag(page, [0.3, 0.5], [0.7, 0.5]);
    const small = await equalAdjacentRatio(page, 150, 140, 260);
    await setRange(page, 'mosaic-block', 60);
    await settle(page);
    const big = await equalAdjacentRatio(page, 150, 140, 260);
    expect(big).toBeGreaterThan(small);
  });

  test('the saved file has the mosaic baked in', async ({ page }) => {
    await drag(page, [0.3, 0.5], [0.7, 0.5]);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save').click()]);
    const fs = await import('node:fs');
    const b64 = fs.readFileSync((await download.path())!).toString('base64');
    expect(await equalAdjacentRatio(page, 150, 140, 260, b64)).toBeGreaterThan(0.6);
  });
});

// ---- 인물 탭 ----------------------------------------------------------------------

declare global {
  interface Window {
    __fakePerson: { mode: 'person' | 'none' | 'face-only' | 'upper-body' };
  }
}

/** The fake "person" covers x 100..300, y 45..270 of a 400x300 photo. */
const PERSON_RECT = { x0: 100, y0: 45, x1: 300, y1: 270 };

const snapshot = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector('canvas')!;
    (window as unknown as { __snap: Uint8ClampedArray }).__snap = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.slice();
  });

/** Pixels that differ from the last snapshot, split into inside/outside a rectangle. */
const diffAgainstSnapshot = (page: Page, r: { x0: number; y0: number; x1: number; y1: number }) =>
  page.evaluate((r) => {
    const c = document.querySelector('canvas')!;
    const now = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    const snap = (window as unknown as { __snap: Uint8ClampedArray }).__snap;
    let inside = 0, outside = 0;
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (now[i] !== snap[i] || now[i + 1] !== snap[i + 1] || now[i + 2] !== snap[i + 2]) {
          if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) inside++;
          else outside++;
        }
      }
    }
    return { inside, outside };
  }, r);

test.describe('person tab', () => {
  async function openPhoto(page: Page, mode: 'person' | 'none' | 'face-only' | 'upper-body' = 'person') {
    await page.evaluate((m) => { window.__fakePerson.mode = m; }, mode);
    await page.evaluate(() => window.__app.loadSynthetic(400, 300));
    await page.locator('[data-tab="person"]').click();
    await settle(page);
  }

  test('finds the person and enables the sliders', async ({ page }) => {
    await openPhoto(page);
    await expect(page.getByTestId('p-waist')).toBeEnabled();
    await expect(page.getByTestId('person-status')).toContainText('사람을 찾았어요');
  });

  test('the waist slider reshapes the person but never touches the background', async ({ page }) => {
    await openPhoto(page);
    await expect(page.getByTestId('p-waist')).toBeEnabled();
    await snapshot(page);
    await setRange(page, 'p-waist', 100);
    await settle(page);
    const d = await diffAgainstSnapshot(page, PERSON_RECT);
    expect(d.inside).toBeGreaterThan(0);
    expect(d.outside).toBe(0);
  });

  test('the face sliders change only the person area too', async ({ page }) => {
    await openPhoto(page);
    await expect(page.getByTestId('p-jaw')).toBeEnabled();
    await snapshot(page);
    await setRange(page, 'p-jaw', 100);
    await setRange(page, 'p-eyeSize', 100);
    await settle(page);
    const d = await diffAgainstSnapshot(page, PERSON_RECT);
    expect(d.inside).toBeGreaterThan(0);
    expect(d.outside).toBe(0);
  });

  test('moving a slider back to 0 restores the original picture', async ({ page }) => {
    await openPhoto(page);
    await expect(page.getByTestId('p-waist')).toBeEnabled();
    await snapshot(page);
    await setRange(page, 'p-waist', 100);
    await setRange(page, 'p-waist', 0);
    await settle(page);
    const d = await diffAgainstSnapshot(page, PERSON_RECT);
    expect(d).toEqual({ inside: 0, outside: 0 });
  });

  test('with nobody in the photo: a message, disabled sliders, and the other tabs still work', async ({ page }) => {
    await openPhoto(page, 'none');
    await expect(page.getByTestId('person-status')).toContainText('사람이 인식되지 않았어요');
    await expect(page.getByTestId('p-waist')).toBeDisabled();
    await expect(page.getByTestId('p-jaw')).toBeDisabled();

    const before = await centerPixel(page);
    await page.locator('[data-tab="color"]').click();
    await page.getByTestId('tpl-warm').click();
    await settle(page);
    expect(await centerPixel(page)).not.toEqual(before);
  });

  test('when only the face is recognized the body sliders are off and say so', async ({ page }) => {
    await openPhoto(page, 'face-only');
    await expect(page.getByTestId('p-jaw')).toBeEnabled();
    await expect(page.getByTestId('p-waist')).toBeDisabled();
    await expect(page.getByTestId('person-status')).toContainText('몸은 인식되지 않았어요');
  });

  test('a head-and-shoulders photo: sliders that cannot work (waist, legs) are off and named', async ({ page }) => {
    await openPhoto(page, 'upper-body');
    await expect(page.getByTestId('p-jaw')).toBeEnabled();
    await expect(page.getByTestId('p-arm')).toBeEnabled();
    await expect(page.getByTestId('p-waist')).toBeDisabled();
    await expect(page.getByTestId('p-leg')).toBeDisabled();
    await expect(page.getByTestId('person-status')).toContainText('허리');
  });

  test('the person brush eraser keeps a corrected area out of the reshaping', async ({ page }) => {
    await openPhoto(page);
    await expect(page.getByTestId('p-waist')).toBeEnabled();
    await setRange(page, 'p-brush-size', 120);
    await page.getByTestId('person-eraser').click();
    await drag(page, [0.15, 0.6775], [0.85, 0.6775]); // wipes y ≈ 155..251 across the person
    await snapshot(page);
    await setRange(page, 'p-waist', 100);
    await settle(page);
    const d = await diffAgainstSnapshot(page, { x0: 100, y0: 170, x1: 300, y1: 240 });
    expect(d.inside).toBe(0);
  });

  test('the person outline shows on the person tab only', async ({ page }) => {
    await openPhoto(page);
    await expect(page.getByTestId('person-outline')).toBeVisible();
    await page.locator('[data-tab="color"]').click();
    await expect(page.getByTestId('person-outline')).toBeHidden();
  });
});

// ---- 검토 후 수정 ------------------------------------------------------------------

test('a photo above 16 megapixels is opened shrunk, with a notice, and saved at that size', async ({ page }) => {
  const jpeg = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 5000; c.height = 4000; // 20 MP
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 5000, 4000);
    grad.addColorStop(0, '#246'); grad.addColorStop(1, '#fa6');
    g.fillStyle = grad; g.fillRect(0, 0, 5000, 4000);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.8));
    let s = '';
    new Uint8Array(await blob.arrayBuffer()).forEach((b) => (s += String.fromCharCode(b)));
    return btoa(s);
  });
  await page.getByTestId('file-input').setInputFiles({ name: 'big.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await expect(page.getByTestId('status')).toContainText('줄여서', { timeout: 20000 });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save').click()]);
  const fs = await import('node:fs');
  const png = fs.readFileSync((await download.path())!);
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  expect(w * h).toBeLessThanOrEqual(16_000_000);
  expect(Math.abs(w / h - 1.25)).toBeLessThan(0.01);
});

test('pressing save lets the screen show "saving" within a frame or two, before the heavy work', async ({ page }) => {
  await page.evaluate(() => window.__app.loadSynthetic(4600, 3400));
  await page.evaluate(() => window.__app.store.set({ templateId: 'food', adjust: { exposure: 30, contrast: 10, temperature: 0, saturation: 10 } }));
  await page.evaluate(() => {
    const w = window as unknown as { __delay: number | null };
    w.__delay = null;
    let t0 = 0;
    document.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-testid="save"]')) t0 = performance.now(); }, true);
    const status = document.querySelector('[data-testid="status"]')!;
    const tick = () => {
      if (t0 && w.__delay === null && status.textContent === '저장하는 중…') w.__delay = performance.now() - t0;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await Promise.all([page.waitForEvent('download'), page.getByTestId('save').click()]);
  const delay = await page.evaluate(() => (window as unknown as { __delay: number | null }).__delay);
  expect(delay).not.toBeNull();
  expect(delay!).toBeLessThan(150);
});

test('the mosaic cell-size slider starts at 8 (no cells small enough to read through)', async ({ page }) => {
  await page.locator('[data-tab="mosaic"]').click();
  expect(await page.getByTestId('mosaic-block').getAttribute('min')).toBe('8');
});

test('a pen stroke that loses pointer capture ends there: hovering afterwards does not paint, and the next stroke works', async ({ page }) => {
  await page.evaluate(() => window.__app.loadSynthetic(400, 300));
  await page.locator('[data-tab="mosaic"]').click();
  await settle(page);
  const box = (await page.locator('canvas').first().boundingBox())!;
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
  await page.mouse.move(...at(0.3, 0.3));
  await page.mouse.down();
  await page.mouse.move(...at(0.4, 0.3), { steps: 3 });
  await page.evaluate(() => document.querySelector('canvas')!.releasePointerCapture(1)); // capture lost, no pointerup on the canvas
  await page.mouse.move(5, 5);
  await page.mouse.up(); // lands on the header, not the canvas

  await page.mouse.move(...at(0.3, 0.7)); // hover only, button is up
  await page.mouse.move(...at(0.7, 0.7), { steps: 8 });
  await settle(page);
  expect(await equalAdjacentRatio(page, 210, 140, 260)).toBeLessThan(0.2); // nothing painted by hovering

  await drag(page, [0.3, 0.7], [0.7, 0.7]); // a fresh stroke still works
  expect(await equalAdjacentRatio(page, 210, 140, 260)).toBeGreaterThan(0.6);
});

test.describe('on an Android phone', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
    hasTouch: true,
    isMobile: true,
  });

  test('Save puts the picture straight on the phone, with no share sheet', async ({ page }) => {
    await page.evaluate(() => {
      (window as unknown as { __shared: number }).__shared = 0;
      Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
      Object.defineProperty(navigator, 'share', {
        value: async () => { (window as unknown as { __shared: number }).__shared++; },
        configurable: true,
      });
      window.__app.loadSynthetic(300, 200);
    });
    await settle(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('save').click()]);
    expect(download.suggestedFilename()).toMatch(/\.png$/);
    expect(await page.evaluate(() => (window as unknown as { __shared: number }).__shared)).toBe(0);
    await expect(page.getByTestId('status')).toHaveText('저장했어요 (다운로드 폴더)');
  });
});
