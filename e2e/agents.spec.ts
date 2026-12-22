import type { Page } from '@playwright/test';
import { check, expect, openState, openWithSamples, still, test } from './fixtures';

const grid = (page: Page) => page.getByRole('list', { name: 'Your agents' });
const names = (page: Page) => grid(page).locator('.agent-name').allInnerTexts();
const faces = (page: Page) => grid(page).locator('.avatar-face').evaluateAll((all) => all.map((e) => e.innerHTML));

test('the grid shows what needs you first, then live agents, drafts and the rest', async ({ page }) => {
  await openState(page, 'Agents: normal');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your agents');
  await expect(page.getByText('Agents created on this computer.')).toBeVisible();
  // The engineer owns the suspended agent, and approves nothing.
  expect(await names(page)).toEqual(['Purchase checker', 'Code writer', 'Document helper', 'Pump history', 'Scan summariser', 'Shift handover writer', 'Drawing archiver', 'Log cleaner', 'Meeting task lister', 'Spare parts lister']);
  await expect(grid(page).getByText('Needs you')).toHaveCount(1);
  await expect(grid(page).getByRole('listitem').first().getByRole('link')).toHaveAccessibleName('Create an agent');
  await expect(grid(page).getByRole('button', { name: /^Scan summariser/ })).toHaveText(/Files in Inspection reports, on this computer\s*Live$/);
  await expect(grid(page).getByRole('button', { name: /^Document helper/ })).toContainText('Files in 2 folders, on this computer');
  // Nobody approves their own agent, so the supervisor's own one isn't marked.
  await openState(page, 'Agents: updates waiting');
  expect((await names(page)).slice(0, 4)).toEqual(['Log cleaner', 'Meeting task lister', 'Purchase checker', 'Code writer']);
  await expect(grid(page).getByText('Needs you')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Updates waiting' })).toBeVisible();
});

test('the cards are the same size, four across and fewer in a small window', async ({ page }) => {
  await openState(page, 'Agents: normal');
  const measure = () => grid(page).locator('.agent').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.x), Math.round(r.width), Math.round(r.height)]));
  for (const [width, columns] of [[1920, 4], [1440, 4], [1024, 3], [640, 2]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await still(page);
    const cards = await measure();
    expect(new Set(cards.map((c) => c[0])).size, `${width}px`).toBe(columns);
    expect(Math.max(...cards.map((c) => c[1]!)) - Math.min(...cards.map((c) => c[1]!)), `${width}px`).toBeLessThanOrEqual(1);
    expect(new Set(cards.map((c) => c[2])), `${width}px`).toEqual(new Set([230]));
  }
});

test('the create card opens a new agent', async ({ page }) => {
  await openWithSamples(page, '/agents');
  await page.getByRole('link', { name: 'Create an agent' }).click();
  await expect(page).toHaveURL(/\/agents\/new$/);
});

test('the filter finds agents by name', async ({ page }) => {
  await openWithSamples(page, '/agents');
  const field = page.getByLabel('Filter agents by name');
  await field.fill(' LISTER');
  await expect(grid(page).getByRole('button')).toHaveCount(2);
  expect(await names(page)).toEqual(['Meeting task lister', 'Spare parts lister']);
  await field.fill('zebra');
  await expect(page.getByText('No agents match ‘zebra’.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create an agent' })).toBeVisible();
  await check(page, 'no matches');
  await page.getByRole('button', { name: 'Clear filter' }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  await expect(grid(page).getByRole('button')).toHaveCount(10);
});

test('Tab and Enter open an agent, and Esc goes back to its card', async ({ page }) => {
  await openWithSamples(page, '/agents');
  const card = grid(page).getByRole('button', { name: /^Purchase checker/ });
  await expect(card).toBeVisible();
  await page.getByLabel('Filter agents by name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Create an agent' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(card).toBeFocused();
  expect(await card.evaluate((e) => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth]; })).toEqual(['solid', '3px']);
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Purchase checker' });
  await expect(drawer).toContainText('Runs automatically');
  // An engineer sees the review, and only an approver is asked for one.
  await expect(drawer.getByRole('link', { name: 'See the review' })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Review this agent' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(card).toBeFocused();
});

test('the info button explains what an agent is', async ({ page }) => {
  await openWithSamples(page, '/agents');
  await page.getByRole('button', { name: 'About agents' }).click();
  await expect(page.getByText('An agent is a helper set up for one job. It can only use the folders and actions it was approved for.')).toBeVisible();
  await check(page, 'about agents');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'About agents' })).toBeFocused();
});

test('loading, empty and error', async ({ page }) => {
  await openState(page, 'Agents: loading');
  await expect(page.getByRole('link', { name: 'Create an agent' })).toBeVisible();
  await expect(grid(page).locator('.skel').first()).toBeVisible();
  await openState(page, 'Agents: empty');
  await expect(grid(page).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByText('No agents yet. Create one to start.')).toBeVisible();
  await expect(page.getByLabel('Filter agents by name')).toHaveCount(0);
  await openState(page, 'Agents: error');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('an agent keeps its face', async ({ page }) => {
  await openState(page, 'Agents: normal');
  const before = await faces(page);
  expect(new Set(before).size).toBeGreaterThan(8);
  await page.reload();
  await openState(page, 'Agents: normal');
  expect(await faces(page)).toEqual(before);
  await expect(grid(page).locator('.avatar-face:not([aria-hidden=true])')).toHaveCount(0);
});

for (const theme of ['Light', 'Dark'] as const) {
  for (const width of [1024, 1440]) {
    test(`the grid passes the accessibility checks, ${theme}, ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 1024 ? 700 : 900 });
      for (const name of ['Agents: normal', 'Agents: updates waiting', 'Agents: loading', 'Agents: empty', 'Agents: error', 'Agents: suspended agent']) {
        await openState(page, name, theme);
        await check(page, `${name}, ${theme}, ${width}px`);
      }
    });
  }
}
