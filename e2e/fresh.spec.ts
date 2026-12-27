import type { Page } from '@playwright/test';
import { ACCOUNT, check, expect, firstRun, settled, test, settingsPage } from './fixtures';

const SAMPLE = /akaza|Pump House|Meena|Arun|Kavitha|Inspection-report|Scan summariser|Shift handover/i;

/** Every screen, what it says when it is empty, and the one thing to do next. */
const SCREENS: { name: string; tab?: string; page?: string; says: string; action?: string; role?: 'link' | 'button' }[] = [
  { name: 'Home', says: 'Nothing needs you right now.', action: 'Start a chat', role: 'link' },
  { name: 'Chat', says: 'Start a new chat', action: 'Attach a file', role: 'button' },
  { name: 'Documents', says: 'Drop your first document here', action: 'Choose files', role: 'button' },
  { name: 'Agents', says: 'No agents yet', action: 'Create an agent', role: 'link' },
  { name: 'Automations', says: 'No automations yet.', action: 'New automation', role: 'button' },
  { name: 'Sessions', says: 'No sessions yet.', action: 'Start a chat', role: 'link' },
  { name: 'Sessions', tab: 'Worktrees', says: 'No worktrees.', action: 'Start a chat', role: 'link' },
  { name: 'Audit log', says: 'History is complete' },
  { name: 'Settings', says: 'Display name' },
  { name: 'Settings', page: 'Models', says: 'General assistant' },
  { name: 'Settings', page: 'Access', says: 'No folders yet' },
];

/** Reads everything on the page, also what only a screen reader or a field shows. */
const words = (page: Page) => page.evaluate(() => [
  document.title, document.body.textContent, ...[...document.querySelectorAll('[aria-label],[placeholder],[title],input')].flatMap((e) => ['aria-label', 'placeholder', 'title', 'value'].map((a) => e.getAttribute(a))),
].join(' '));

for (const theme of ['light', 'dark'] as const) {
  test(`a fresh start shows only empty screens, ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('orchestrator-preferences', JSON.stringify({ state: { theme: t, reduceMotion: false }, version: 0 })), theme);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByLabel('Your name')).toBeVisible();
    expect(await words(page)).not.toMatch(SAMPLE);
    await check(page, 'first run');
    await firstRun(page);

    for (const s of SCREENS) {
      const where = `${s.tab ?? s.page ?? s.name}, ${theme}`;
      await page.getByRole('link', { name: s.name, exact: true }).click();
      if (s.page) await settingsPage(page, s.page);
      if (s.tab) await page.getByRole('tab', { name: s.tab }).click();
      await settled(page);
      const main = page.getByRole('main');
      await expect(main, where).toContainText(s.says);
      if (s.action) await expect(main.getByRole(s.role!, { name: s.action }), where).toHaveCount(1);
      await expect(page.getByRole('navigation', { name: 'Main' })).toContainText(ACCOUNT.workspace);
      expect(await words(page), where).not.toMatch(SAMPLE);
      await check(page, where);
    }

    await page.getByRole('link', { name: 'Home', exact: true }).click();
    const system = page.getByRole('region', { name: 'System' });
    await expect(system.locator('.badge')).toHaveText('Not connected');
    await expect(system).not.toContainText(/\d/);
    const tiles = page.getByRole('region', { name: 'Dashboard' }).locator('.tile-value');
    await expect(tiles).toHaveText(['0', '0', '0', 'None', '0', '0']);
    await expect(page.getByText('Nothing has run yet.')).toBeVisible();

    await page.getByRole('link', { name: 'Audit log', exact: true }).click();
    const history = page.getByRole('list', { name: 'History' }).getByRole('listitem');
    await expect(history).toHaveCount(1);
    await expect(history).toContainText('Account created');
    await expect(history).toContainText(ACCOUNT.name);
  });
}
