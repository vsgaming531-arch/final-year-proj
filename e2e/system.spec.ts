import { readFileSync } from 'node:fs';
import { check, expect, firstRun, moveTo, openState, openWithSamples, PASSWORD, settled, test, settingsPage } from './fixtures';

const BACKUP_PASSWORD = 'backup-password-1';

for (const theme of ['Light', 'Dark'] as const) {
  test(`the settings for work, backup and configuration pass the accessibility checks, ${theme}`, async ({ page }) => {
    await openState(page, 'Settings: a model can’t run', theme);
    await page.getByRole('button', { name: 'Check now' }).click();
    await expect(page.getByText('1 of 6 checks found a problem.')).toBeVisible();
    await page.getByRole('switch', { name: 'Use a backup model' }).click();
    await expect(page.getByLabel('Backup model', { exact: true })).toBeVisible();
    await check(page, 'settings');
    await settingsPage(page, 'Backup and transfer');
    await page.getByRole('button', { name: 'Make a backup' }).click();
    await page.getByRole('button', { name: 'Save the backup' }).click();
    await expect(page.getByText('Use at least 10 characters.')).toBeVisible();
    await check(page, 'make a backup');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+Shift+Space');
    await expect(page.getByLabel('Your request')).toBeFocused();
    await check(page, 'quick entry');
  });
}

test('the backup model takes over in Chat', async ({ page }) => {
  await openState(page, 'Settings: a model can’t run');
  await page.getByRole('switch', { name: 'Use a backup model' }).click();
  await page.getByLabel('Backup model', { exact: true }).selectOption('Checker');
  await expect(page.getByText('Checker is the backup model.')).toBeVisible();
  await moveTo(page, '/chat');
  await page.getByLabel('Your request').fill('Summarise the report.');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByRole('switch', { name: 'Details' }).click();
  await expect(page.locator('.facts')).toContainText('Checker');
});

test('quick entry sends a request from any screen, and can be turned off', async ({ page }) => {
  await openWithSamples(page, '/documents');
  await page.keyboard.press('Control+Shift+Space');
  await page.keyboard.type('Summarise the report.');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByText('Two items need action.', { exact: false }).first()).toBeVisible({ timeout: 15_000 });
  await moveTo(page, '/settings');
  await settingsPage(page, 'Shortcuts');
  await page.getByLabel('Keys for quick entry').selectOption('Alt+Q');
  await expect(page.getByText('Press Alt+Q to use quick entry.')).toBeVisible();
  // Every screen reads the new keys a moment after they are saved.
  await page.waitForTimeout(1200);
  await page.keyboard.press('Control+Shift+Space');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Alt+q');
  await expect(page.getByRole('dialog', { name: 'Quick entry' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('switch', { name: 'Quick entry' }).click();
  await page.waitForTimeout(1200);
  await expect(page.getByLabel('Keys for quick entry')).toHaveCount(0);
  await page.keyboard.press('Alt+q');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the computer is really asked to stay awake', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = { asked: 0, released: 0 };
    Object.assign(window, { seen });
    const ask = navigator.wakeLock.request.bind(navigator.wakeLock);
    navigator.wakeLock.request = async (type) => {
      const lock = await ask(type);
      seen.asked++;
      lock.addEventListener('release', () => seen.released++);
      return lock;
    };
  });
  const seen = () => page.evaluate(() => (window as unknown as { seen: object }).seen);
  await openWithSamples(page, '/settings');
  await settingsPage(page, 'How agents work');
  const choice = page.getByLabel('Keep this computer awake');
  await choice.selectOption('Always');
  await expect(page.getByText('It is being kept awake now.')).toBeVisible();
  await moveTo(page, '/documents');
  await settled(page);
  expect(await seen()).toEqual({ asked: 1, released: 0 });
  await moveTo(page, '/settings');
  await settingsPage(page, 'How agents work');
  await choice.selectOption('While agents work');
  await expect.poll(seen).toEqual({ asked: 1, released: 1 });
  await openState(page, 'Chat: working');
});

test('a backup moves everything to a new computer', async ({ page, browser }) => {
  await openState(page, 'Settings: administrator');
  await settingsPage(page, 'Backup and transfer');
  await page.getByRole('button', { name: 'Make a backup' }).click();
  await page.getByLabel('Password for this backup').fill(BACKUP_PASSWORD);
  await page.getByLabel('The same password again').fill(BACKUP_PASSWORD);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save the backup' }).click()]);
  const path = await file.path();
  expect(readFileSync(path, 'utf8')).not.toMatch(/Meena|Pump/);

  const other = await (await browser.newContext()).newPage();
  await other.goto('/');
  await other.locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: readFileSync(path) });
  await other.getByLabel('Password of this backup').fill('not-the-password');
  await other.keyboard.press('Enter');
  await expect(other.getByText('That password doesn’t open this backup', { exact: false })).toBeVisible();
  await other.getByLabel('Password of this backup').fill(BACKUP_PASSWORD);
  await other.keyboard.press('Enter');
  await expect(other.getByRole('dialog', { name: 'Use this backup?' })).toContainText('Pump House Maintenance');
  await check(other, 'use this backup');
  await other.getByRole('button', { name: 'Use this backup' }).click();
  await expect(other).toHaveURL(/\/login$/);
  await other.getByLabel('Your name').fill('Meena Krishnan');
  await other.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await other.keyboard.press('Enter');
  await settled(other);
  await moveTo(other, '/documents');
  await expect(other.getByText('Inspection-report-14.pdf').first()).toBeVisible();
});

test('a configuration file shows its changes before they are made', async ({ page }) => {
  await page.goto('/');
  await firstRun(page);
  await moveTo(page, '/settings');
  await settingsPage(page, 'How agents work');
  await page.getByLabel('Agents at the same time').selectOption('2 agents');
  await expect(page.getByText('At most 2 agents can work at the same time.')).toBeVisible();
  await settingsPage(page, 'Backup and transfer');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()]);
  const text = readFileSync(await file.path(), 'utf8');
  const use = (body: string) => page.locator('input[type=file][accept=".json"]').last().setInputFiles({ name: 'config.json', mimeType: 'application/json', buffer: Buffer.from(body) });
  await use(text);
  await expect(page.getByRole('dialog', { name: 'Nothing to change' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await use('{"format":"other"}');
  await expect(page.getByText('This isn’t a configuration file.', { exact: false })).toBeVisible();
  await use(text.replace('"agents": 2', '"agents": 5'));
  const dialog = page.getByRole('dialog', { name: 'Make 1 change?' });
  await expect(dialog).toContainText('Agents at the same time: 5 agents');
  await check(page, 'import');
  await dialog.getByLabel('Your password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Make these changes' }).click();
  await settingsPage(page, 'How agents work');
  await expect(page.getByLabel('Agents at the same time')).toHaveValue('5');
});
