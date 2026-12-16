import { expect, test, type Browser } from '@playwright/test';

// Live mode, against the full Docker stack (gateway, identity, content, search, progress, MongoDB, NATS):
//   docker compose -f infra/docker-compose.yml up --build -d --wait
//   npm run test:live          (playwright.live.config.ts; CI runs this in the "live" job)
// Skipped unless LIVE_URL is set, so the static-build suite leaves it out. Uses the local first-start admin from docker-compose.yml.
const LIVE = process.env.LIVE_URL;
const ADMIN = { email: process.env.ADMIN_EMAIL ?? 'admin@example.com', password: process.env.ADMIN_PASSWORD ?? 'local-admin-password' };
test.skip(!LIVE, 'needs LIVE_URL (the docker compose stack)');
test.use({ baseURL: LIVE, reducedMotion: 'reduce' });
test.describe.configure({ mode: 'serial' });

const editor = { email: `ed-${Date.now()}@example.com`, password: 'an editor passphrase', name: 'Ed' };

async function signIn(browser: Browser, who: { email: string; password: string }) {
  const page = await (await browser.newContext({ baseURL: LIVE })).newPage();
  await page.goto('admin/');
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.admbar')).toBeVisible();
  return page;
}

test('a wrong password is refused', async ({ page }) => {
  await page.goto('admin/');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password');
});

test('an admin creates an editor', async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.getByRole('link', { name: 'Users' }).click();
  const form = page.locator('form', { hasText: 'Add a user' });
  await form.getByLabel('Email').fill(editor.email);
  await form.getByLabel('Name').fill(editor.name);
  await form.getByLabel(/Initial password/).fill(editor.password);
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(page.locator('.admtable')).toContainText(editor.email);
});

test('an editor saves; the public site, search and history follow; a stale save is refused', async ({ browser }) => {
  const ed = await signIn(browser, editor);
  await expect(ed.getByRole('link', { name: 'Users' })).toHaveCount(0); // editors don't manage users
  const ad = await signIn(browser, ADMIN);
  await ed.goto('admin/?view=edit&id=masks');
  await ad.goto('admin/?view=edit&id=masks');
  const rev = Number((await ed.locator('.admhead .mono').innerText()).split('r').pop());

  const title = `Masks: the number on the box ${Date.now()}`;
  await ed.locator('.admform label', { hasText: 'Title · EN' }).locator('input').fill(title);
  await ed.getByLabel(/What changed and why/).fill('live e2e');
  await ed.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(ed.getByRole('status')).toHaveText(`Saved as revision ${rev + 1}.`);

  // the admin had the topic open at the old revision: their save is refused, naming the editor
  await ad.locator('.admform label', { hasText: 'Bottom line · EN' }).locator('textarea').fill('A stale edit');
  await ad.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(ad.locator('.admbanner.warn')).toContainText('Ed saved this topic');

  // readers see it: the topic page, and search (rebuilt from the content event over NATS)
  const reader = await (await browser.newContext({ baseURL: LIVE })).newPage();
  await reader.goto('topics/masks');
  await expect(reader.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect.poll(async () => (await reader.request.get(`api/search?lang=en&q=${encodeURIComponent(title.split(' ').pop()!)}`)).json().then((r) => JSON.stringify(r)), { timeout: 10_000 }).toContain('masks');

  await ed.locator('.admhead').getByRole('link', { name: 'History' }).click();
  await expect(ed.locator('.admrevs button').first()).toContainText(`r${rev + 1}`);
  await expect(ed.locator('.admrevs button').first()).toContainText('live e2e');
  await expect(ed.locator('.admrevs button').first()).toContainText('Ed');
});
