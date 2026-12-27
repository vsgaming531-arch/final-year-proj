import type { Page } from '@playwright/test';
import { check, expect, openState, openWithSamples, settled, still, test, settingsPage } from './fixtures';

const widths = (page: Page) => page.evaluate(() => ['.side', '.panel'].map((s) => Math.round(document.querySelector(s)!.getBoundingClientRect().width)));
const NAMES = ['Home', 'Chat', 'Documents', 'Agents', 'Automations', 'Sessions', 'Audit log', 'Settings'];

test('the main panel starts at the top, and the sidebar names the workspace', async ({ page }) => {
  await openWithSamples(page, '/');
  const [side, panel] = await page.evaluate(() => ['.side', '.panel'].map((s) => document.querySelector(s)!.getBoundingClientRect().toJSON()));
  expect(side).toMatchObject({ x: 12, y: 12, width: 224 });
  expect(panel).toMatchObject({ x: 248, y: 12, right: 1428, bottom: 888 });
  await expect(page.locator('.nav-head')).toHaveText('OrchestratorPump House Maintenance');
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toHaveCount(0);
});

test('the sidebar hides and shows with the mouse, the keyboard and Ctrl+B, and keeps focus', async ({ page }) => {
  await openWithSamples(page, '/documents');
  const hide = page.getByRole('button', { name: 'Hide sidebar' });
  const show = page.getByRole('button', { name: 'Show sidebar' });
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await hide.click();
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  await expect(show).toBeFocused();
  await still(page);
  expect(await widths(page)).toEqual([72, 1332]);
  for (const text of ['Orchestrator', 'Pump House Maintenance', 'Meena Krishnan', 'Engineer', 'Documents']) await expect(page.locator('.side')).not.toContainText(text);
  await expect(page.locator('.side .avatar')).toHaveText('MK');

  await page.keyboard.press('Enter');
  await expect(hide).toBeFocused();
  await still(page);
  expect(await widths(page)).toEqual([224, 1180]);

  await page.getByLabel('Filter by name').fill('pump');
  await page.keyboard.press('Control+b');
  await expect(show).toBeVisible();
  await expect(page.getByLabel('Filter by name')).toBeFocused();
  await expect(page.getByLabel('Filter by name')).toHaveValue('pump');
  await page.keyboard.press('Control+b');
  await expect(hide).toBeVisible();
});

test('the choice is kept between launches', async ({ page }) => {
  await openWithSamples(page, '/');
  await page.keyboard.press('Control+b');
  await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible();
  await page.reload();
  await openWithSamples(page, '/');
  await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible();
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await page.reload();
  await openWithSamples(page, '/');
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
});

test('a narrow window starts with the rail until the person chooses', async ({ page }) => {
  await page.setViewportSize({ width: 899, height: 700 });
  await openWithSamples(page, '/');
  await expect(page.getByRole('button', { name: 'Show sidebar' })).toBeVisible();
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
  await page.setViewportSize({ width: 899, height: 700 });
  await page.getByRole('button', { name: 'Show sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
});

test('every item in the rail shows its name on hover and on keyboard focus', async ({ page }) => {
  await openState(page, 'Chat: working');
  await page.getByRole('button', { name: 'Hide sidebar' }).click();
  await still(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const tip = page.getByRole('tooltip');
  await expect(tip).toHaveCount(0);
  const order = ['Show sidebar', ...NAMES.slice(0, 7), 'Stop all activity', 'Settings', 'Meena Krishnan, Engineer'];
  // The name of the user button also holds the initials it shows, for people who speak to their computer.
  const named = (name: string) => nav.getByLabel(name.startsWith('Meena') ? `${name}, MK` : name, { exact: true });
  for (const name of order) {
    const item = named(name);
    await item.hover();
    await expect(tip).toHaveText(name);
    const [a, b] = [(await item.boundingBox())!, (await tip.boundingBox())!];
    expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2), name).toBeLessThan(2);
    expect(b.x, name).toBeGreaterThanOrEqual(a.x + a.width - 1);
  }
  // It stays while the pointer is on it, and nothing lies over it.
  await tip.hover();
  await expect(tip).toBeVisible();
  await page.mouse.move(900, 400);
  await expect(tip).toHaveCount(0);

  await nav.getByRole('button', { name: 'Show sidebar' }).focus();
  for (const name of order.slice(1)) {
    await page.keyboard.press('Tab');
    await expect(named(name)).toBeFocused();
    await expect(tip).toHaveText(name);
  }
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Chat' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.locator('[aria-current]')).toHaveCount(1);
});

test('stop all activity works from the rail', async ({ page }) => {
  await openState(page, 'Chat: working');
  await page.keyboard.press('Control+b');
  await page.getByRole('button', { name: 'Stop all activity' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Keep working' }).click();
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toBeFocused();
  await page.keyboard.press('Enter');
  // The shortcut does nothing behind a dialog.
  await page.keyboard.press('Control+b');
  await expect(page.locator('.app')).toHaveClass('app rail');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Stop all activity' }).click();
  await expect(page.getByText('Stopped. Nothing was saved or changed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toHaveCount(0);
});

test('the panel widens in 180 ms, and at once when motion is reduced', async ({ page }) => {
  const time = () => page.locator('.app').evaluate((e) => { const s = getComputedStyle(e); return [s.transitionProperty, s.transitionDuration]; });
  await openWithSamples(page, '/settings');
  expect(await time()).toEqual(['grid-template-columns', '0.18s']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await time())[0]).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await settingsPage(page, 'Appearance');
  await page.getByRole('switch', { name: 'Reduce motion' }).click();
  expect((await time())[0]).toBe('none');
});

for (const theme of ['Light', 'Dark'] as const) {
  test(`the rail passes the accessibility checks, ${theme}`, async ({ page }) => {
    for (const name of ['Home: approver', 'Chat: working', 'Documents: normal']) {
      await openState(page, name, theme);
      if (await page.getByRole('button', { name: 'Hide sidebar' }).count()) await page.keyboard.press('Control+b');
      await settled(page, name);
      await page.getByRole('link', { name: 'Settings' }).hover();
      await expect(page.getByRole('tooltip')).toBeVisible();
      await check(page, `rail, ${name}, ${theme}`);
      await page.locator('.who').click();
      await check(page, `rail with the user menu, ${name}, ${theme}`);
    }
    // At 200% zoom the open sidebar stays beside the page.
    await page.setViewportSize({ width: 512, height: 350 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+b');
    await expect(page.getByRole('button', { name: 'Hide sidebar' })).toBeVisible();
    await page.locator('.who').click();
    const menu = (await page.locator('.user-menu').boundingBox())!;
    expect(menu.x + menu.width).toBeLessThanOrEqual(512);
    expect(menu.y).toBeGreaterThanOrEqual(0);
    await check(page, `open sidebar at 200% zoom, ${theme}`);
  });
}
