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
