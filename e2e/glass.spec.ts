import type { Page } from '@playwright/test';
import { check, expect, openState, openWithSamples, PASSWORD, settled, still, test, settingsPage } from './fixtures';

type Saved = { theme?: 'light' | 'dark' | 'system'; reduceMotion?: boolean; reduceTransparency?: boolean };
/** Starts the app with these choices already saved in Settings. */
const withSettings = (page: Page, state: Saved) =>
  page.addInitScript((s) => { if (!localStorage.getItem('orchestrator-preferences')) localStorage.setItem('orchestrator-preferences', JSON.stringify({ state: s, version: 0 })); }, state);

/** Every element that blurs what is behind it, and whether one of them sits inside another. */
const blurs = (page: Page) => page.evaluate(() => {
  const blurred = (e: Element, part?: string) => getComputedStyle(e, part).backdropFilter.includes('blur');
  const all = [...document.querySelectorAll('body *')];
  const own = all.filter((e) => blurred(e));
  return { count: own.length + all.filter((e) => blurred(e, '::before')).length, nested: own.filter((e) => e.parentElement && own.some((o) => o !== e && o.contains(e))).map((e) => e.className) };
});
/** What makes the panes see-through, and where the parts of the screen are. */
const look = (page: Page) => page.evaluate(() => ({
  filters: [...document.querySelectorAll('.glass-panel')].map((e) => getComputedStyle(e, '::before').backdropFilter),
  fills: [...document.querySelectorAll('.glass-panel')].map((e) => getComputedStyle(e, '::before').backgroundColor),
  glow: getComputedStyle(document.querySelector('.orc-backdrop')!, '::before').opacity,
  line: getComputedStyle(document.querySelector('.glass-flat')!).borderTopColor,
  places: [...document.querySelectorAll('main > *, .glass-flat')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y + document.querySelector('main')!.scrollTop, r.width, r.height].map(Math.round).join(' '); }),
}));

const SHARDS = 9;
for (const theme of ['Light', 'Dark'] as const) {
  for (let shard = 0; shard < SHARDS; shard++) {
    test(`every state passes the accessibility checks without transparency, ${theme}, part ${shard + 1}`, async ({ page }) => {
      await withSettings(page, { theme: theme === 'Light' ? 'light' : 'dark', reduceTransparency: true });
      await page.goto('/dev');
      const states = page.getByRole('heading', { name: 'Open a state' }).locator('..').getByRole('button');
      await expect(states.first()).toBeVisible();
      for (const name of (await states.allInnerTexts()).filter((_, i) => i % SHARDS === shard)) {
        await openState(page, name);
        await check(page, `${name}, ${theme}, solid`);
      }
      await expect(page.locator('html')).toHaveClass(/solid/);
      expect((await blurs(page)).count).toBe(0);
    });
  }
}

test('Reduce transparency makes every surface solid and is remembered', async ({ page }) => {
  await openWithSamples(page, '/settings');
  await settingsPage(page, 'Appearance');
  await expect(page.getByRole('heading', { name: 'Effects' })).toBeVisible();
  await still(page);
  const before = await look(page);
  expect(before.filters.some((f) => f.includes('blur'))).toBe(true);
  await page.getByRole('switch', { name: 'Reduce transparency' }).click();
  const after = await look(page);
  expect(after.filters.every((f) => f === 'none')).toBe(true);
  expect(new Set(after.fills)).toEqual(new Set(['rgb(255, 255, 255)']));
  expect(after.glow).toBe('0');
  expect(after.places).toEqual(before.places);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/solid/);
});

for (const theme of ['light', 'dark'] as const) {
  const SOLID = theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(41, 39, 35)';
  test(`solid surfaces with the same layout where glass can’t or shouldn’t be used, ${theme}`, async ({ page, browser }) => {
    await withSettings(page, { theme });
    const open = async (p: Page) => {
      await openWithSamples(p, '/documents');
      await expect(p.getByRole('list', { name: 'Your documents' })).toBeVisible();
      await expect(p.locator('.summary')).toBeVisible();
      await still(p);
    };
    await open(page);
    const glass = await look(page);

    const solid = async (where: string, prepare: (p: Page) => Promise<unknown>) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: 'http://localhost:5173' });
      const other = await context.newPage();
      await withSettings(other, { theme });
      await prepare(other);
      await open(other);
      const seen = await look(other);
      expect(seen.filters.every((f) => f === 'none'), where).toBe(true);
      expect(new Set(seen.fills), where).toEqual(new Set([SOLID]));
      expect(seen.glow, where).toBe('0');
      expect(seen.places, where).toEqual(glass.places);
      await check(other, `${where}, ${theme}`);
      await context.close();
      return seen;
    };
    await solid('reduced transparency in the system', async (p) =>
      (await p.context().newCDPSession(p)).send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] }));
    const more = await solid('more contrast in the system', (p) => p.emulateMedia({ contrast: 'more' }));
    expect(more.line).not.toBe(glass.line);
    // A browser with no backdrop-filter takes the @supports branch, so the condition is turned round here.
    await solid('no backdrop-filter', (p) => p.route('**/tokens.css*', async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      expect(body).toContain('@supports not (backdrop-filter:blur(1px))');
      await route.fulfill({ response, body: body.replace('@supports not (backdrop-filter:blur(1px))', '@supports (backdrop-filter:blur(1px))') });
    }));
  });
}

test('the System theme follows the computer', async ({ page }) => {
  await withSettings(page, { theme: 'system' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await openWithSamples(page, '/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await check(page, 'system, dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await check(page, 'system, light');
});

test('no blur sits inside another, and at most three layers blur at once', async ({ page }) => {
  const measure = async (where: string) => {
    await still(page);
    const { count, nested } = await blurs(page);
    expect.soft(count, where).toBeLessThanOrEqual(3);
    expect.soft(count, where).toBeGreaterThan(0);
    expect.soft(nested, where).toEqual([]);
  };
  for (const name of ['Home: normal', 'Documents: normal', 'Chat: preview changes', 'Chat: activity shown', 'Skills: skill opened', 'Chat: system change', 'Review: medium risk', 'Agents: agent opened']) {
    await openState(page, name);
    await measure(name);
  }
  await page.getByRole('button', { name: 'Go back to this version, version 2' }).click();
  await measure('a dialog over a drawer');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Go back to version 2' }).click();
  await expect(page.locator('.toast')).toHaveCount(1);
  await measure('a drawer and a message');
  await openState(page, 'Sessions: normal');
  await page.getByRole('button', { name: /^Archive / }).first().click();
  await expect(page.locator('.toast')).toHaveCount(1);
  await page.getByRole('button', { name: /^Archive / }).first().click();
  await expect(page.locator('.toast')).toHaveCount(2);
  await page.getByRole('button', { name: 'Options' }).click();
  await measure('a menu and two messages');
});

for (const reduceMotion of [false, true]) {
  test(`the approval is sealed ${reduceMotion ? 'without motion when motion is reduced' : 'once, in about 600 ms'}`, async ({ page }) => {
    await withSettings(page, { reduceMotion });
    await openState(page, 'Review: medium risk');
    const sheet = page.locator('.permit');
    await expect(sheet.getByRole('heading', { level: 2 })).toHaveText('Purchase checker');
    await expect(sheet).toContainText('Medium risk');
    await page.getByRole('button', { name: 'Approve and make live' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Enter your password to approve').fill(PASSWORD);
    await dialog.getByLabel(/Type the folder name/).fill('Reports');
    await dialog.getByRole('button', { name: 'Approve and make live' }).click();
    await expect(sheet.getByRole('heading', { level: 2 })).toHaveText('Approved and live');
    const animations = await sheet.evaluate((e) => ['circle', 'path'].map((part) => getComputedStyle(e.querySelector(`.seal ${part}`)!)).concat(getComputedStyle(e, '::after')).map((s) => (s.animationName === 'none' ? 0 : (parseFloat(s.animationDuration) + parseFloat(s.animationDelay)) * 1000)));
    if (reduceMotion) expect(animations).toEqual([0, 0, 0]);
    else expect(animations).toEqual([400, 600, 600]);
    await still(page);
    await expect(sheet.locator('.seal')).toBeVisible();
    await check(page, 'approved');
  });
}

test('an approval that was given earlier isn’t played again', async ({ page }) => {
  await openState(page, 'Review: medium risk');
  await page.getByRole('button', { name: 'Approve and make live' }).click();
  await page.getByLabel('Enter your password to approve').fill(PASSWORD);
  await page.getByLabel(/Type the folder name/).fill('Reports');
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and make live' }).click();
  await page.getByRole('link', { name: 'Go to Agents' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your agents' })).toBeVisible();
  await page.goBack();
  await settled(page);
  await expect(page.getByRole('heading', { name: 'Approved and live' })).toBeVisible();
  await expect(page.locator('.permit.sealing')).toHaveCount(0);
});
