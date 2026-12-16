import { expect, test } from '@playwright/test';

// The label scanner and the installable, offline app. Run against the Pages build (npm run build:pages).

test('typed label text finds the topic and the hidden point that answers it', async ({ page }) => {
  await page.goto('zh/scan/');
  await page.getByRole('button', { name: '食品级 PP 5 可微波炉加热' }).click();
  await expect(page.locator('.scantext mark').first()).toHaveText('食品级');
  const card = page.locator('.scard2').first();
  await expect(card.getByRole('heading')).toHaveText('塑料：哪些能加热');
  await expect(card.locator('.hid li b').first()).toHaveText('只有 5 号 PP 适合加热');
  await expect(card.locator('.hid li.seen')).toHaveCount(1);
  // ordinary text: nothing to show, and it says so
  await page.getByRole('textbox').fill('保质期 12 个月，置于阴凉干燥处');
  await expect(page.locator('.scannone')).toBeVisible();
});

test('a ?t= link pre-fills the label text without a hydration error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`scan/?t=${encodeURIComponent('Mānuka honey UMF 10+')}`);
  await expect(page.getByRole('textbox')).toHaveValue('Mānuka honey UMF 10+');
  await expect(page.locator('.scard2 h3').first()).toHaveText('Honey & tea: adulteration and grading');
  expect(errors).toEqual([]);
});

test('reads a photo of a label on the device (OCR) and matches it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'same code path; one OCR run is enough');
  test.setTimeout(120_000);
  // draw a back-of-pack label and photograph it
  await page.setViewportSize({ width: 1100, height: 420 });
  await page.setContent(`<body style="margin:0;background:#fffdf6;font:40px 'PingFang SC','Noto Sans CJK SC',sans-serif;padding:40px 60px;line-height:1.6">
    <div style="font-weight:700;font-size:50px">保鲜盒</div><div>材质：PP 食品级</div><div>可微波炉加热</div><div style="font-family:Helvetica,Arial,sans-serif">Food grade · Microwave safe</div></body>`);
  const photo = await page.screenshot();
  await page.setViewportSize({ width: 1280, height: 800 });

  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('zh/scan/');
  await page.locator('input[type=file]').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: photo });
  await expect(page.getByRole('textbox')).toHaveValue(/PP/i, { timeout: 90_000 });
  await expect(page.locator('.scard2').first().getByRole('heading')).toHaveText('塑料：哪些能加热');
  // the photo is never uploaded and the engine comes from this site, not a CDN
  const origin = new URL(page.url()).origin;
  expect(requests.filter((u) => !u.startsWith(origin) && !u.startsWith('blob:') && !/fonts\.(googleapis|gstatic)\.com/.test(u))).toEqual([]);
  expect(requests.some((u) => u.includes('/ocr/lang/chi_sim.traineddata.gz'))).toBe(true);
});

test('installs as an app: manifest and icons', async ({ page, request }) => {
  await page.goto('');
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  const res = await request.get(new URL(href!, page.url()).href);
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m).toMatchObject({ display: 'standalone', start_url: './' });
  for (const i of m.icons) expect((await request.get(new URL(i.src, res.url()).href)).ok(), i.src).toBe(true);
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
});

test('works offline once visited: unvisited pages and the scanner', async ({ page, context }) => {
  await page.goto('');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // now controlled by the service worker
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.goto('zh/topics/nasal-rinse/'); // never visited: the cached shell routes it from the cached snapshot
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('洗鼻：水比盐更重要');
  await page.goto('zh/scan/');
  await page.getByRole('button', { name: '麦卢卡蜂蜜 UMF 10+ MGO 263+' }).click();
  await expect(page.locator('.scard2 .hid li b').first()).toHaveText('麦卢卡的数字不能互换');
  await context.setOffline(false);
});
