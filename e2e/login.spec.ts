import type { Page } from '@playwright/test';
import { ACCOUNT, check, expect, firstRun, logOut, moveTo, openState, openWithSamples, PASSWORD, settled, signInAs, test } from './fixtures';

const WRONG = 'That password isn’t right. Try again.';

test('log out with the mouse, and log in again on the same screen', async ({ page }) => {
  await page.goto('/');
  await firstRun(page);
  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  await settled(page);
  const user = page.locator('.who');
  await expect(user).toHaveAttribute('aria-haspopup', 'menu');
  await user.click();
  await expect(page.locator('.user-menu')).toContainText(`${ACCOUNT.name}Administrator`);
  await page.mouse.click(700, 500);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await logOut(page);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText(ACCOUNT.workspace);
  await expect(page.getByRole('main')).toContainText(ACCOUNT.name);
  await expect(page.getByLabel('Your name')).toHaveCount(0);
  await expect(page.getByText('Ask your administrator to set a new password.')).toBeVisible();
  await expect(page.getByText(/forgot/i)).toHaveCount(0);

  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter your password to continue.');
  await page.getByLabel('Password').fill(`${PASSWORD}x`);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(WRONG);
  await expect(page.getByLabel('Password')).toBeFocused();
  await expect(page.getByLabel('Password')).toHaveValue('');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/documents$/);
  await settled(page);

  await page.getByRole('link', { name: 'Audit log', exact: true }).click();
  const history = page.getByRole('list', { name: 'History' }).getByRole('listitem');
  await expect(history).toHaveCount(3);
  for (const [i, what] of ['Logged in', 'Logged out', 'Account created'].entries()) {
    await expect(history.nth(i)).toContainText(what);
    await expect(history.nth(i)).toContainText(ACCOUNT.name);
    await expect(history.nth(i)).toContainText(/Today, \d\d:\d\d/);
  }
});

test('log out with the keyboard, also from the rail', async ({ page }) => {
  await openWithSamples(page, '/');
  const user = page.locator('.who');
  const item = page.getByRole('menuitem', { name: 'Log out' });
  for (const rail of [false, true]) {
    if (rail) await page.keyboard.press('Control+b');
    await user.focus();
    await page.keyboard.press('Enter');
    await expect(user).toHaveAttribute('aria-expanded', 'true');
    await expect(item).toBeFocused();
    for (const key of ['ArrowDown', 'ArrowUp', 'End', 'Home']) {
      await page.keyboard.press(key);
      await expect(item).toBeFocused();
    }
    await expect(page.locator('.user-menu')).toContainText('Meena KrishnanEngineer');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(user).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(item).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/login$/);
});

test('it asks first only while something is running', async ({ page }) => {
  await openState(page, 'Chat: working');
  await page.locator('.who').click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Log out while 1 agent is working?' });
  await expect(dialog).toContainText('It will stop. Nothing is lost.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.who')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toBeVisible();

  // An automation counts too.
  await page.getByRole('link', { name: 'Automations', exact: true }).click();
  const row = page.getByRole('list', { name: 'Automations' }).locator('> li').first();
  await row.getByRole('button').first().click();
  await row.getByRole('button', { name: 'Run now' }).click();
  await page.locator('.who').click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  const both = page.getByRole('alertdialog', { name: 'Log out while 2 agents are working?' });
  await expect(both).toContainText('They will stop. Nothing is lost.');
  await check(page, 'log out while working');
  await both.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Your name').fill('meena krishnan');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await settled(page);
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toHaveCount(0);
  await logOut(page);
});

test('every screen needs someone to be logged in', async ({ page }) => {
  await openWithSamples(page, '/');
  await logOut(page);
  for (const path of ['/', '/chat', '/documents', '/agents', '/agents/new', '/agents/purchase-checker/review', '/automations', '/sessions?tab=worktrees', '/audit', '/privacy', '/settings', '/nowhere', '/welcome']) {
    await moveTo(page, path);
    await expect(page, path).toHaveURL(/\/login$/);
    await expect(page.getByRole('navigation'), path).toHaveCount(0);
    await expect(page.getByLabel('Password'), path).toBeVisible();
  }
  await moveTo(page, '/sessions?tab=worktrees');
  await expect(page.getByLabel('Your name')).toBeFocused();
  await page.getByLabel('Your name').fill('Meena Krishnan');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sessions\?tab=worktrees$/);
  // Someone who is logged in has nothing to do on the log in screen.
  await moveTo(page, '/login');
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
});

/** Logs out and straight back in. */
async function again(page: Page) {
  await logOut(page);
  await page.getByLabel('Your name').fill('Meena Krishnan');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await settled(page);
}
test('open drawers and drafts are gone after logging out, and the work is not', async ({ page }) => {
  await openState(page, 'Chat: answer ready');
  await page.getByLabel('Your message').fill('A question I did not send');
  await again(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Start a new chat');
  await expect(page.getByLabel('Your request')).toHaveValue('');
  await moveTo(page, '/sessions?completed=1');
  await expect(page.getByRole('main')).toContainText('Inspection report 14');

  await moveTo(page, '/documents?file=boiler');
  await expect(page.getByLabel('Password for this file')).toBeVisible();
  await again(page);
  await expect(page).toHaveURL(/\/documents$/);
  await expect(page.getByLabel('Password for this file')).toHaveCount(0);
});

test('five wrong tries lock logging in for 30 seconds', async ({ page }) => {
  await page.clock.install();
  await openState(page, 'Log in: one person');
  const password = page.getByLabel('Password');
  const button = page.getByRole('button', { name: 'Log in' });
  for (let i = 1; i <= 5; i++) {
    await password.fill('wrong');
    await page.keyboard.press('Enter');
    if (i < 5) await expect(page.getByRole('alert')).toHaveText(WRONG);
    await expect(password).toHaveValue('');
  }
  await expect(page.getByRole('alert')).toHaveText('Too many wrong tries. Logging in is locked for a short time.');
  await expect(page.getByRole('timer')).toHaveText(/^Try again in (30|29|28) seconds\.$/);
  await expect(button).toBeDisabled();
  await check(page, 'locked');
  await page.clock.runFor(10_000);
  await expect(page.getByRole('timer')).toHaveText(/^Try again in (20|1\d) seconds\.$/);
  // Leaving the screen doesn't end the wait.
  await moveTo(page, '/documents');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(button).toBeDisabled();
  await page.clock.runFor(22_000);
  await expect(page.getByRole('timer')).toHaveCount(0);
  await expect(page.getByText('You can try again now.')).toBeAttached();
  await password.fill(PASSWORD);
  await page.keyboard.press('Enter');
  await settled(page);
  await expect(page.locator('.who')).toContainText('Meena Krishnan');
});

test('another person can log in after the first one', async ({ page }) => {
  await openWithSamples(page, '/');
  await logOut(page);
  await page.getByLabel('Your name').fill('Someone Else');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(WRONG);
  await page.getByLabel('Your name').fill('Arun Prakash');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await settled(page);
  await expect(page.locator('.who')).toContainText('Arun PrakashSupervisor');
  await signInAs(page, 'Engineer');
  await expect(page.locator('.who')).toContainText('Meena Krishnan');
});

for (const theme of ['Light', 'Dark'] as const) {
  test(`the log in screen passes the accessibility checks, ${theme}`, async ({ page }) => {
    for (const name of ['Log in: one person', 'Log in: several people']) {
      await openState(page, name, theme);
      await expect(page).toHaveURL(/\/login$/);
      await check(page, `${name}, ${theme}`);
      await page.getByRole('button', { name: 'Log in' }).click();
      await expect(page.getByRole('alert').first()).toBeVisible();
      await check(page, `${name}, errors, ${theme}`);
      const card = (await page.locator('.login-card').boundingBox())!;
      expect(Math.abs(card.x + card.width / 2 - 720)).toBeLessThan(1);
      expect(Math.abs(card.y + card.height / 2 - 450)).toBeLessThan(1);
    }
  });
}
