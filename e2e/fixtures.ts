import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';

/** Every test also fails on a console error or a request that leaves this computer. */
export const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`console: ${m.text()}`));
      page.on('pageerror', (e) => problems.push(`page: ${e.message}`));
      page.on('request', (r) => {
        const { protocol, hostname } = new URL(r.url());
        if (protocol !== 'data:' && hostname !== 'localhost') problems.push(`request: ${r.url()}`);
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export const PASSWORD = 'pump-house-2026';

export async function openState(page: Page, name: string, theme?: 'Light' | 'Dark') {
  await page.goto('/dev');
  if (theme) await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: theme }).click();
  await page.getByRole('button', { name, exact: true }).click();
  // The heading of this page must not be taken for the heading of the next one.
  await expect(page.getByRole('heading', { name: 'Development states' })).toHaveCount(0);
  await settled(page, name);
}
/** Waits until the screen has finished loading, unless the state is one that never does. */
export async function settled(page: Page, name = '') {
  await expect(page.locator('h1')).toHaveCount(1);
  if (name.endsWith('loading')) return page.waitForTimeout(1000);
  await expect(page.getByRole('status').filter({ hasText: /^(Opening|Checking|Looking)/ })).toHaveCount(0);
  if (name.startsWith('Chat') && !/working|empty/.test(name)) await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
  // The signed-in person arrives separately and decides what is shown.
  if (!/^(First run|Log in)/.test(name)) await expect(page.locator('.who .avatar')).toBeVisible();
}
/** Goes to an address without a refresh, because a refresh empties the app. */
export const moveTo = (page: Page, path: string) => page.evaluate((to) => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, path);
/** Opens one page of Settings with its menu. */
export const settingsPage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name }).click();
/** Loads the sample data with the /dev page, then opens a screen. */
export async function openWithSamples(page: Page, path: string) {
  await openState(page, 'Home: normal');
  if (path !== '/') await moveTo(page, path);
  await settled(page);
}
/** Sets up a new computer the way a person does. Nothing is loaded; the app ends on an empty Home. */
export const ACCOUNT = { name: 'Test Person', workspace: 'Test Team' };
export async function firstRun(page: Page) {
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByLabel('Your name').fill(ACCOUNT.name);
  await page.getByLabel('Workspace name').fill(ACCOUNT.workspace);
  await page.getByLabel('Choose a password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create my account' }).click();
  await page.getByRole('button', { name: 'Download General assistant' }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await settled(page);
}
/** Logs out with the user menu. Nothing may be running. */
export async function logOut(page: Page) {
  await page.locator('.who').click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel(/^(Your name|Password)$/).first()).toBeFocused();
}
export async function signInAs(page: Page, role: string) {
  await moveTo(page, '/dev');
  await page.getByRole('button', { name: role, exact: true }).click();
  await page.getByRole('button', { name: 'Go to Home' }).click();
  await settled(page);
}

/** Waits for fades and slides, so colours and positions are the final ones. A turning icon never ends, so it isn't waited for. */
export const still = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));

const FORBIDDEN = /\b(hash|branch|manifest|tier|model id|llm|prompt|orchestration|sha256)\b/i;
export async function check(page: Page, where: string) {
  await still(page);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect.soft(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(' | ')}`), where).toEqual([]);
  expect.soft((await page.locator('body').innerText()).match(FORBIDDEN)?.[0], `${where}: technical word`).toBeUndefined();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect.soft(overflow, `${where}: sideways scroll`).toBeLessThanOrEqual(0);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button,a[href],select,input:not([type=checkbox]):not([type=radio]):not([type=file]),label.check')]
      .filter((e) => e.offsetParent && !e.matches('.src,.skip') && e.getBoundingClientRect().height < 43.9)
      .map((e) => `${e.tagName} ${e.textContent?.slice(0, 30)} ${e.getBoundingClientRect().height}`));
  expect.soft(small, `${where}: small targets`).toEqual([]);
}
