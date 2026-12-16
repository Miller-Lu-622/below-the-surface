import { expect, test, type Page } from '@playwright/test';

/** Fails the test on any console error or uncaught exception, including React hydration mismatches. */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test.describe('prerendered HTML', () => {
  test('topic pages ship their content, metadata and structured data before any JavaScript', async ({ request }) => {
    const res = await request.get('zh/topics/pollution-reporting/');
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toMatch(/<title>举报污染：对准问题，不对准人 · 水面之下<\/title>/);
    expect(html).toContain('rel="canonical" href="https://miller-lu-622.github.io/below-the-surface/zh/topics/pollution-reporting/"');
    expect(html).toContain('hreflang="en" href="https://miller-lu-622.github.io/below-the-surface/topics/pollution-reporting/"');
    expect(html).toContain('"@type":"Article"');
    expect(html).toContain('已对照原文核对');
    expect(html.match(/<meta name="description"/g)).toHaveLength(1);
  });

  test('pages read fine with JavaScript off', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto('topics/nasal-rinse/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nasal rinsing: the water matters more than the salt');
    await expect(page.locator('.src li')).toHaveCount(1);
    await page.goto('');
    await expect(page.locator('.stats b').nth(2)).toHaveText('173');
    await ctx.close();
  });

  test('sitemap lists both languages and robots points at it', async ({ request }) => {
    const sitemap = await (await request.get('sitemap.xml')).text();
    expect(sitemap).toContain('/below-the-surface/topics/labor-disputes/</loc>');
    expect(sitemap).toContain('/below-the-surface/zh/topics/labor-disputes/</loc>');
    expect(await (await request.get('robots.txt')).text()).toContain('Sitemap: https://miller-lu-622.github.io/below-the-surface/sitemap.xml');
  });
});

test.describe('in the browser', () => {
  test('hydrates without errors on every kind of page', async ({ page }) => {
    const errors = watchErrors(page);
    for (const path of ['', 'zh/', 'topics/rice-metals/', 'zh/topics/labor-disputes/', 'situations/', 'situations/local-pollution/', 'things/', 'zh/standards/', 'fields/civic/', 'architecture/']) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await page.waitForLoadState('networkidle');
    }
    expect(errors).toEqual([]);
  });

  test('switching language keeps the page and changes the address', async ({ page }) => {
    await page.goto('topics/labor-disputes/');
    await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: '中' }).click();
    await expect(page).toHaveURL(/\/below-the-surface\/zh\/topics\/labor-disputes\/?$/);
    await expect(page.locator('h1')).toHaveText('离职：决定你能不能拿到补偿的那张纸');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: '规则与维权' }).click();
    await expect(page).toHaveURL(/\/zh\/fields\/civic$/);
  });

  test('links from the old hash-routed site still land on the right page', async ({ page }) => {
    await page.goto('#nasal-rinse');
    await expect(page).toHaveURL(/\/below-the-surface\/topics\/nasal-rinse$/);
    await page.goto('#/topics/aflatoxin');
    await expect(page.locator('h1')).toHaveText('Nuts, grains & oil: aflatoxin');
  });

  test('unknown paths get a 404 page', async ({ page }) => {
    const res = await page.goto('topics/no-such-topic/');
    expect(res?.status()).toBe(404);
    await expect(page.locator('h1')).toHaveText('404');
  });

  test('search runs in the browser and finds Chinese words', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard shortcut');
    await page.goto('zh/');
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('dialog').getByRole('searchbox').fill('大米');
    const first = page.getByRole('option').first();
    await expect(first).toBeVisible();
    await expect(first).toHaveAttribute('href', /^\/below-the-surface\/zh\//);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/zh\/topics\/rice-metals$/);
  });

  test('evidence marks link each claim to its source', async ({ page }) => {
    await page.goto('topics/labor-disputes/');
    await expect(page.locator('.ameta .evm')).toHaveText('4 of 5 checked against the original');
    await expect(page.locator('.hid .ev-checked')).toHaveCount(4);
    await expect(page.locator('.hid .ev-open')).toHaveCount(1);
    await page.locator('.hid .ev a').first().click();
    await expect(page.locator('#src-1')).toBeInViewport();
    await expect(page.locator('#src-1 .kind')).toHaveText('Law');
  });

  test('uncovered points are remembered across pages', async ({ page }) => {
    await page.goto('topics/power/');
    await page.getByRole('button', { name: 'Reveal all' }).click();
    await page.getByRole('banner').getByRole('link', { name: 'Below the Surface' }).click();
    await expect(page.locator('.stats b').nth(3)).toHaveText('5');
  });

  test('"another" never shows text through a half-drawn redaction bar', async ({ page, isMobile }) => {
    test.skip(isMobile, 'same component on mobile; the header button is desktop-only');
    await page.goto('');
    await page.locator('.dbtn').click();
    await expect(page.locator('.dbody.seen')).toBeVisible();
    await page.waitForTimeout(1500);
    // sample every frame for 1.5 s after the click: before the reveal starts, text must be fully covered
    const leaks = await page.evaluate(async () => {
      const out: string[] = [];
      const t0 = performance.now();
      (document.querySelectorAll('.dact button')[0] as HTMLButtonElement).click();
      await new Promise<void>((done) => {
        const f = () => {
          const rd = document.querySelector('.dbody .rd');
          const seen = document.querySelector('.dbody')!.classList.contains('seen');
          if (rd && !seen) {
            const cs = getComputedStyle(rd);
            const visible = !/rgba\(\d+, \d+, \d+, 0\)/.test(cs.color);
            if (visible && !cs.backgroundSize.startsWith('100%')) out.push(`${Math.round(performance.now() - t0)}ms ${cs.backgroundSize} ${cs.color}`);
          }
          if (performance.now() - t0 < 1500) requestAnimationFrame(f); else done();
        };
        requestAnimationFrame(f);
      });
      return out;
    });
    expect(leaks).toEqual([]);
    await expect(page.locator('.dbody.seen')).toBeVisible();
    // live mode waits on the network before swapping cards: covering must be instant, not animated
    const coverNow = await page.evaluate(() => {
      document.querySelector('.dbody')!.classList.remove('seen');
      return getComputedStyle(document.querySelector('.dbody .rd')!).backgroundSize;
    });
    expect(coverNow).toBe('100% 100%');
  });

  test('nothing overflows sideways', async ({ page }) => {
    for (const path of ['', 'zh/topics/pollution-reporting/', 'standards/', 'things/']) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
});
