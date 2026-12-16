import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The content admin, in sandbox mode (the Pages build has no backend). Same editor, same rules as live:
// validation, revisions with notes, conflicts, restore. The live stack is covered by the service tests.
test.use({ reducedMotion: 'reduce' });

async function enter(page: Page, path = 'zh/admin/') {
  await page.goto(path);
  await page.getByRole('button', { name: /进入沙盒|Open the sandbox/ }).click();
  await expect(page.getByText(/You · (管理员|Admin)/)).toBeVisible();
}
const field = (page: Page, label: string) => page.locator('.admform label', { hasText: label }).locator('input, textarea').first();

test('edit, save with a note, see it in the history, restore the original', async ({ page }) => {
  await enter(page);
  await page.getByRole('link', { name: '洗鼻：水比盐更重要' }).click();
  await expect(page.locator('.admhead .mono')).toHaveText('nasal-rinse · r0');
  await field(page, '标题 · 中').fill('洗鼻：先管水');
  await page.getByRole('tab', { name: /改动/ }).click();
  await expect(page.locator('.admdiff li')).toHaveCount(1);
  await expect(page.locator('.admdiff code')).toHaveText('zh.title');
  await page.getByLabel('改了什么、为什么（会记进日志）').fill('标题更短');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('已保存为第 1 版。');

  await page.locator('.admhead').getByRole('link', { name: '历史' }).click();
  await expect(page.locator('.admrevs button').first()).toContainText('r1');
  await expect(page.locator('.admrevs button').first()).toContainText('标题更短');
  await page.locator('.admrevs button').last().click(); // r0, as seeded
  await page.getByRole('button', { name: '恢复这个版本' }).click();
  await expect(page.getByRole('status')).toHaveText('已恢复为第 2 版。');
  await page.getByRole('link', { name: '主题', exact: true }).click();
  await expect(page.getByRole('link', { name: '洗鼻：水比盐更重要' })).toBeVisible();
});

test('validation runs as you type and blocks saving', async ({ page }) => {
  await enter(page, 'admin/');
  await page.goto('admin/?view=edit&id=masks');
  const title = field(page, 'Title · EN');
  await expect(title).toHaveValue(/Masks/);
  await title.fill('');
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('.admissues summary')).toHaveText('1 problem to fix');
  await expect(page.locator('.admissues code')).toHaveText('en.title');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await title.fill('Masks');
  await expect(page.locator('.admissues')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
});

test('moving a hidden point carries its label cues and evidence with it', async ({ page }) => {
  await enter(page, 'admin/');
  await page.goto('admin/?view=edit&id=plastics-heat');
  const cueSelects = page.locator('.admcue select');
  await expect(cueSelects).toHaveCount(7); // wait for the editor: plastics-heat has 7 label cues
  const before = await cueSelects.evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).value));
  const ev0 = await page.locator('.admitem.point').first().locator('.admev input[type=checkbox]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked));
  await page.locator('.admitem.point').first().getByRole('button', { name: 'Move down' }).click();
  await expect.poll(() => cueSelects.evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).value)))
    .toEqual(before.map((v) => (v === '0' ? '1' : v === '1' ? '0' : v)));
  const ev1 = await page.locator('.admitem.point').nth(1).locator('.admev input[type=checkbox]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked));
  expect(ev1).toEqual(ev0);
  await page.getByRole('tab', { name: /Changes/ }).click();
  await expect(page.locator('.admdiff code', { hasText: /^cues\./ }).first()).toBeVisible();
});

test('asks before leaving with unsaved changes', async ({ page }) => {
  await enter(page, 'admin/');
  await page.goto('admin/?view=edit&id=masks');
  await field(page, 'Summary · EN').fill('Changed');
  page.once('dialog', (d) => { expect(d.message()).toContain('unsaved'); void d.dismiss(); });
  await page.getByRole('link', { name: '← All topics' }).click();
  await expect(page).toHaveURL(/view=edit/);
});

test('admin pages have no serious accessibility problems', async ({ page }) => {
  await enter(page, 'admin/');
  for (const q of ['', '?view=edit&id=nasal-rinse', '?view=history&id=nasal-rinse']) {
    await page.goto(`admin/${q}`);
    await page.locator('.adm').waitFor();
    await page.waitForLoadState('networkidle');
    const { violations } = await new AxeBuilder({ page }).include('.adm').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${q}: ${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  }
});
