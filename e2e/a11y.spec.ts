import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// WCAG 2.1 A/AA checks with axe-core on each page type, in both languages.
// Entrance animations are switched off so contrast is measured on the settled page, not mid-fade.
test.use({ reducedMotion: 'reduce' });

const PAGES = ['', 'zh/', 'topics/pollution-reporting/', 'zh/topics/rice-metals/', 'situations/', 'things/', 'standards/', 'architecture/', 'zh/scan/'];

for (const path of PAGES) {
  test(`no serious accessibility problems on /${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  });
}
