import { expect, test, type Page } from '@playwright/test';

const ORIGIN = 'http://localhost:4199';
// The app's folder: '/' locally, '/photo-retouch/' on GitHub Pages (BASE_PATH).
const APP = ORIGIN + (process.env.BASE_PATH || '/');

/** A small plain JPEG made in the page (no person in it). */
const makeJpeg = async (page: Page) => {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 160; c.height = 120;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 160, 120);
    grad.addColorStop(0, '#356'); grad.addColorStop(1, '#fb7');
    g.fillStyle = grad; g.fillRect(0, 0, 160, 120);
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    let s = '';
    new Uint8Array(await blob.arrayBuffer()).forEach((b) => (s += String.fromCharCode(b)));
    return btoa(s);
  });
  return { name: 'plain.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
};

const personStatus = (page: Page) => page.getByTestId('person-status');
const finished = /사람을 찾았어요|사람이 인식되지 않았어요/;

test('declares itself as an installable app', async ({ page }) => {
  await page.goto(APP);
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const manifestUrl = new URL(href!, page.url()).toString();
  expect(manifestUrl.startsWith(APP)).toBe(true);
  const manifest = await (await page.request.get(manifestUrl)).json();
  expect(new URL(manifest.start_url, manifestUrl).toString()).toBe(APP);
  expect(manifest.name).toBe('사진 보정');
  expect(manifest.display).toBe('standalone');
  const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const icon of manifest.icons) {
    const res = await page.request.get(new URL(icon.src, manifestUrl).toString());
    expect(res.status()).toBe(200);
  }
  await expect(page.locator('link[rel="icon"]')).toHaveCount(1);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
});

test('while used (including AI analysis of a photo) it only talks to its own server', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin !== ORIGIN && u.protocol.startsWith('http')) foreign.push(r.url());
  });
  await page.goto(APP);
  await page.getByTestId('file-input').setInputFiles(await makeJpeg(page));
  await expect(personStatus(page)).toHaveText(finished, { timeout: 60_000 });
  expect(foreign).toEqual([]);
});

test('works offline once it has been opened online: reload, open a photo, analyze it', async ({ page, context }) => {
  await page.goto(APP);
  await expect(page.locator('html')).toHaveAttribute('data-offline-ready', 'true', { timeout: 80_000 });

  await context.setOffline(true);
  await page.reload();
  const labels = await page.locator('[data-tab]').allTextContents();
  expect(labels.map((s) => s.trim())).toEqual(['인물', '색감', '모자이크']);

  await page.getByTestId('file-input').setInputFiles(await makeJpeg(page));
  await expect(personStatus(page)).toHaveText(finished, { timeout: 60_000 }); // not "분석에 실패했어요"
  await page.locator('[data-tab="color"]').click();
  await page.getByTestId('tpl-warm').click(); // editing still works
  await context.setOffline(false);
});

test('the service worker cache name carries a per-build id, so a new release replaces old files', async ({ page }) => {
  const sw = await (await page.request.get(`${APP}sw.js`)).text();
  expect(sw).not.toContain('__BUILD_ID__');
  expect(sw).toMatch(/retouch-[0-9a-f]{8,}/);
});
