import type { Page } from '@playwright/test';
import { check, expect, openState, openWithSamples, settled, still, test, settingsPage } from './fixtures';

const SIZES = [[1024, 700], [1366, 768], [1920, 1080], [2560, 1440]] as const;
/** A conversation and the forms keep a comfortable width. Everything else is as wide as the panel. */
const FULL = ['Home: approver', 'Documents: normal', 'Agents: updates waiting', 'Automations: failing', 'Sessions: every kind', 'Worktrees: waiting for approval', 'Audit log: normal', 'Settings: administrator', 'Settings: Access', 'Review: high risk', 'Skills: normal', 'Technical logs: normal'];
const NARROW = ['Chat: answer ready', 'Create an agent: normal'];

const layout = (page: Page) => page.evaluate(() => {
  const main = document.querySelector<HTMLElement>('main')!;
  main.scrollTo({ top: main.scrollHeight, behavior: 'instant' });
  const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
  const pad = parseFloat(getComputedStyle(main).paddingLeft);
  const left = main.getBoundingClientRect().x + main.clientLeft;
  const shown = [...main.querySelectorAll<HTMLElement>('*')].filter((e) => e.getClientRects().length && !e.closest('.sr,.scroll'));
  const scrolls = [...document.querySelectorAll<HTMLElement>('*')].filter((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY));
  return {
    page: [document.documentElement, document.body, document.querySelector<HTMLElement>('#root')!].flatMap((e) => [e.scrollWidth - innerWidth, e.scrollHeight - innerHeight, e.scrollTop]),
    side: [box('.side').x, box('.side').y, innerHeight - box('.side').bottom],
    panel: [box('.panel').x - box('.side').right, box('.panel').y, innerWidth - box('.panel').right, innerHeight - box('.panel').bottom],
    sideways: main.scrollWidth - main.clientWidth,
    otherScrollers: scrolls.filter((e) => e !== main).map((e) => `${e.tagName}.${e.className}`),
    pad,
    empty: [
      Math.round(Math.min(...shown.map((e) => e.getBoundingClientRect().x)) - left),
      Math.round(left + main.clientWidth - Math.max(...shown.map((e) => e.getBoundingClientRect().right))),
    ],
    below: main.getBoundingClientRect().bottom - Math.max(...shown.map((e) => e.getBoundingClientRect().bottom)),
    pinned: [...document.querySelectorAll('.nav-end a, .nav-end .who')].map((e) => e.getBoundingClientRect()).every((r) => r.height > 40 && r.bottom < innerHeight - 12),
  };
});

for (const [width, height] of SIZES) {
  for (const theme of ['Light', 'Dark'] as const) {
    for (const sidebar of ['expanded', 'collapsed'] as const) {
      test(`the layout fills ${width} x ${height}, ${theme}, sidebar ${sidebar}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        for (const name of [...FULL, ...NARROW]) {
          await openState(page, name, theme);
          if (sidebar === 'collapsed' && await page.getByRole('button', { name: 'Hide sidebar' }).count()) await page.keyboard.press('Control+b');
          await settled(page, name);
          await still(page);
          const now = await layout(page);
          expect.soft(now, name).toMatchObject({ page: Array(9).fill(0), side: [12, 12, 12], panel: [12, 12, 12, 12], sideways: 0, otherScrollers: [], pinned: true });
          expect.soft(now.below, `${name}: space below the last element`).toBeGreaterThanOrEqual(31.5);
          if (FULL.includes(name)) expect.soft([now.pad, ...now.empty], `${name}: space at the sides`).toEqual(Array(3).fill(width >= 1600 ? 48 : 32));
          await check(page, `${name}, ${width} x ${height}, ${theme}, sidebar ${sidebar}`);
        }
      });

      test(`pictures at ${width} x ${height}, ${theme}, sidebar ${sidebar}`, async ({ page }) => {
        // The sample dates count from this moment, and without chance the CPU and memory readings stand still.
        await page.addInitScript(() => { Math.random = () => 0.5; });
        await page.clock.setFixedTime(new Date(2026, 11, 22, 10, 30));
        await page.setViewportSize({ width, height });
        for (const name of ['Home: approver', 'Agents: updates waiting']) {
          await openState(page, name, theme);
          if (sidebar === 'collapsed' && await page.getByRole('button', { name: 'Hide sidebar' }).count()) await page.keyboard.press('Control+b');
          await still(page);
          await page.mouse.move(0, 0);
          await expect.soft(page).toHaveScreenshot(`${name.split(':')[0]!.toLowerCase()}-${width}x${height}-${theme.toLowerCase()}-${sidebar}.png`, {
            maxDiffPixelRatio: 0.002,
          });
        }
      });
    }
  }
}

test('long text keeps a readable width in a large window', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await openState(page, 'Chat: answer ready');
  const [left, right] = await page.locator('main').evaluate((main) => {
    const m = main.getBoundingClientRect();
    const all = [...main.children].map((e) => e.getBoundingClientRect());
    return [Math.min(...all.map((r) => r.x)) - m.x, m.right - Math.max(...all.map((r) => r.right))];
  });
  expect(Math.abs(left! - right!)).toBeLessThan(20);
  const widest = await page.locator('main > *').evaluateAll((all) => Math.max(...all.map((e) => e.getBoundingClientRect().width)));
  expect(widest).toBeLessThanOrEqual(880);
  expect(widest).toBeGreaterThan(840);
});

test('in a low window the screens in the sidebar scroll, and the person stays in sight', async ({ page }) => {
  await page.setViewportSize({ width: 512, height: 350 });
  await openWithSamples(page, '/');
  for (const button of ['Show sidebar', 'Hide sidebar']) {
    await expect(page.getByRole('link', { name: 'Settings' })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.who')).toBeInViewport({ ratio: 1 });
    await page.getByRole('link', { name: 'Audit log' }).focus();
    await expect(page.getByRole('link', { name: 'Audit log' })).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: button }).click();
    await still(page);
  }
});

test('F11 fills the screen, Esc leaves it, and Esc closes a dialog first', async ({ page }) => {
  await openState(page, 'Settings: administrator');
  await settingsPage(page, 'Appearance');
  const full = () => page.evaluate(() => document.fullscreenElement !== null);
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('orchestrator-preferences')!).state.fullScreen);
  const toggle = page.getByRole('switch', { name: 'Full screen (F11)' });
  await expect(toggle).not.toBeChecked();
  await page.keyboard.press('F11');
  await expect(toggle).toBeChecked();
  expect([await full(), await kept()]).toEqual([true, true]);
  await check(page, 'full screen');

  await page.locator('.who').click();
  await expect(page.locator('.user-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.user-menu')).toHaveCount(0);
  await expect(toggle).toBeChecked();
  // The first Esc only clears the search.
  await page.getByLabel('Search settings').fill('theme');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Search settings')).toHaveValue('');
  await expect(toggle).toBeChecked();
  await page.keyboard.press('Control+Shift+Space');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(toggle).toBeChecked();

  await page.keyboard.press('Escape');
  await expect(toggle).not.toBeChecked();
  expect([await full(), await kept()]).toEqual([false, false]);
  await toggle.click();
  await expect(toggle).toBeChecked();
  await page.keyboard.press('F11');
  await expect(toggle).not.toBeChecked();
  expect([await full(), await kept()]).toEqual([false, false]);
});

test('the desktop window starts the way it was left', async ({ page }) => {
  await page.addInitScript(() => {
    const asked: boolean[] = [];
    Object.assign(window, { asked, __TAURI_INTERNALS__: { invoke: (command: string, o: { on: boolean }) => (command === 'set_full_screen' ? Promise.resolve(asked.push(o.on)) : Promise.reject(new Error(command))) } });
  });
  const asked = () => page.evaluate(() => (window as unknown as { asked: boolean[] }).asked);
  await openWithSamples(page, '/settings');
  await settingsPage(page, 'Appearance');
  expect(await asked()).toEqual([]);
  await page.keyboard.press('F11');
  await expect(page.getByRole('switch', { name: 'Full screen (F11)' })).toBeChecked();
  expect(await asked()).toEqual([true]);
  await page.reload();
  await openWithSamples(page, '/settings');
  await settingsPage(page, 'Appearance');
  await expect(page.getByRole('switch', { name: 'Full screen (F11)' })).toBeChecked();
  expect(new Set(await asked())).toEqual(new Set([true]));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('switch', { name: 'Full screen (F11)' })).not.toBeChecked();
  await page.reload();
  await openWithSamples(page, '/settings');
  await settingsPage(page, 'Appearance');
  expect(await asked()).toEqual([]);
});
