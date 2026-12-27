import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { check, expect, moveTo, openState, openWithSamples, PASSWORD, settled, signInAs, still, test, settingsPage } from './fixtures';

/** What the sample report says. None of it may appear where the work of an agent is listed. */
const CONTENTS = /82|75 °C|bearing|coupling|bolts|running hot|needs? action/i;
const messages = (page: Page) => page.getByRole('region', { name: 'Messages' });
const cards = (page: Page) => page.getByRole('list', { name: 'What the agent did' });
const session = (page: Page, name: string) => page.locator('.session').filter({ hasText: name });
const nav = async (page: Page, name: string) => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click();
  await settled(page);
};
const summarise = async (page: Page) => {
  await page.getByLabel('Your request').fill('Summarise the inspection report.');
  await page.getByRole('button', { name: 'Send' }).click();
};

test('tool cards appear while the agent works and never show what a file says', async ({ page }) => {
  await openWithSamples(page, '/chat');
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await summarise(page);
  const card = cards(page).getByRole('listitem');
  await expect(card).toHaveCount(1);
  await expect(card.first()).toContainText('Reading Inspection-report-14.pdf, page 1');
  await expect(card.first()).toContainText('Inspection reports');
  await expect(card.first()).toContainText('Allowed');
  await expect.poll(() => card.count()).toBeGreaterThan(2);
  await card.first().getByRole('button').click();
  await expect(card.first()).toContainText(/File\s*Inspection-report-14\.pdf\s*Page\s*1 of 6/);
  expect(await cards(page).innerText()).not.toMatch(CONTENTS);
  // Once the answer is there, the cards fold away. The panel still has them, the newest first.
  await expect(page.getByText('Two items need action.')).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  const panel = page.getByRole('complementary', { name: 'Activity' });
  await expect(panel.getByRole('listitem').first()).toContainText('Writing Inspection-note-14.docx');
  await expect(panel.getByRole('listitem').last()).toContainText('Reading Inspection-report-14.pdf, page 1');
  expect(await panel.innerText()).not.toMatch(CONTENTS);
  // With details on, every card stays and is open.
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('switch', { name: 'Show details' }).click();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(await panel.getByRole('listitem').count());
  await expect(cards(page).getByRole('button', { expanded: false })).toHaveCount(0);
  expect(await cards(page).innerText()).not.toMatch(CONTENTS);
});

test('the Activity panel is remembered and can be filtered', async ({ page }) => {
  await openState(page, 'Chat: blocked');
  const panel = page.getByRole('complementary', { name: 'Activity' });
  await expect(panel).toHaveCount(0);
  await expect(cards(page)).toContainText('Sending Inspection-note-14.docx by email');
  await expect(cards(page)).toContainText('Blocked');
  await page.getByRole('button', { name: 'Activity', exact: true }).click();
  await panel.getByRole('button', { name: 'Needs approval' }).click();
  await expect(panel).toContainText('Nothing needs your approval.');
  await panel.getByRole('button', { name: 'Blocked' }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await nav(page, 'Home');
  await nav(page, 'Chat');
  await expect(panel).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('orchestrator-preferences')!).state.activity)).toBe(true);
  await panel.getByRole('button', { name: 'Hide activity' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Activity', exact: true })).toBeFocused();
});

test('Stop ends this run and leaves the others working', async ({ page }) => {
  await openState(page, 'Chat: working');
  await nav(page, 'Automations');
  const row = page.getByRole('list', { name: 'Automations' }).locator('> li').filter({ hasText: 'Daily inspection digest' });
  await row.getByRole('button').first().click();
  await row.getByRole('button', { name: 'Run now' }).click();
  await nav(page, 'Chat');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByText('Stopped. Nothing was saved or changed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
  await expect(messages(page)).toContainText('Daily inspection digest is done.');
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toHaveCount(0);
});

test('small changes go ahead only when the person chose that', async ({ page }) => {
  await openWithSamples(page, '/chat');
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByLabel('Ask before changes').selectOption('Only for big changes');
  await page.getByLabel('Model').selectOption('Checker');
  await page.keyboard.press('Escape');
  await page.getByLabel('Your request').fill('Sort the first three files in Reports.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { name: 'Moved 3 files' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' }).first()).toBeVisible();
  await page.getByLabel('Your message').fill('Sort the files in Reports into folders by month.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { name: 'The File agent wants to move 12 files' })).toBeVisible();
});

test('Resume brings back the whole conversation and keeps going in it', async ({ page }) => {
  await openWithSamples(page, '/sessions?completed=1');
  await expect(session(page, 'Inspection report 14')).toBeVisible();
  const before = await page.locator('.session').count();
  await page.getByRole('link', { name: 'Resume Inspection report 14' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Inspection report 14' })).toBeVisible();
  await expect(page.getByText('Pump P-204 is running hot.')).toBeVisible();
  await expect(page.getByLabel('Your message')).toBeFocused();
  await page.keyboard.type('List what else needs a check.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Two items need action.')).toHaveCount(2);
  await expect(page.locator('.asked')).toHaveCount(2);
  await moveTo(page, '/sessions?completed=1');
  await expect(session(page, 'Inspection report 14')).toContainText('just now');
  await expect(page.locator('.session')).toHaveCount(before);
});

test('pin, rename and group sessions', async ({ page }) => {
  await openWithSamples(page, '/sessions?completed=1');
  const headings = page.getByRole('main').getByRole('heading', { level: 2 });
  await expect(headings.first()).toHaveText('Pinned');
  await expect(session(page, 'Inspection report 14')).toContainText('41s');
  await expect(session(page, 'Inspection report 14')).toContainText('2,193 words used');
  await page.getByRole('button', { name: 'Pin Inspection report 14' }).click();
  await expect(page.getByRole('list', { name: 'Pinned' }).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Rename Inspection report 14' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename this session' });
  await dialog.getByLabel('Name').fill(' ');
  await dialog.getByRole('button', { name: 'Save the name' }).click();
  await expect(dialog.getByText('Enter a name to continue.')).toBeVisible();
  await dialog.getByLabel('Name').fill('Pump check');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Pinned' })).toContainText('Pump check');
  await page.getByRole('button', { name: 'Unpin Pump check' }).click();
  await expect(page.getByRole('list', { name: 'Pinned' })).not.toContainText('Pump check');
  await page.getByRole('group', { name: 'Group by' }).getByRole('button', { name: 'Agent' }).click();
  await expect(headings.filter({ hasText: 'Scan summariser' })).toHaveCount(1);
  await expect(headings.filter({ hasText: 'Today' })).toHaveCount(0);
});

test('schedule presets, and an advanced schedule that is checked while typing', async ({ page }) => {
  await openWithSamples(page, '/automations');
  await page.getByRole('button', { name: 'New automation' }).click();
  const dialog = page.getByRole('dialog', { name: 'New automation' });
  const preset = (name: string) => dialog.getByRole('button', { name, exact: true });
  for (const [name, repeats] of [['Every weekday', 'weekday'], ['Every Monday', 'week'], ['Every hour', 'hours'], ['Nightly', 'day'], ['Every morning', 'day']] as const) {
    await preset(name).click();
    await expect(preset(name)).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByLabel('Repeats')).toHaveValue(repeats);
  }
  await dialog.getByLabel('Repeats').selectOption('Advanced schedule');
  const field = dialog.getByRole('textbox', { name: 'Advanced schedule' });
  await field.fill('61 7 * * *');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByText('Next runs')).toHaveCount(0);
  await check(page, 'a schedule that can’t work');
  await field.fill('30 7 * * 1-5');
  await expect(dialog.getByText('Next runs')).toBeVisible();
  await expect(field).not.toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByRole('status').getByRole('listitem')).toHaveCount(3);
  await expect(dialog.getByRole('status').getByRole('listitem').first()).toHaveText(/, 07:30$/);
  await dialog.getByRole('button', { name: 'Morning inspection digest' }).click();
  await dialog.getByLabel('Agent').selectOption('Scan summariser');
  await dialog.getByRole('button', { name: 'Save automation' }).click();
  await expect(page.getByRole('list', { name: 'Automations' })).toContainText('Scan summariser, on the schedule 30 7 * * 1-5');
});

test('an imported skill is a draft until its tests pass and someone approves it', async ({ page }) => {
  await openWithSamples(page, '/agents?tab=skills');
  await page.locator('input[type=file]').setInputFiles({ name: 'List-high-readings.md', mimeType: 'text/markdown', buffer: Buffer.from('steps') });
  const name = 'List high readings';
  const drawer = page.getByRole('dialog', { name });
  await expect(drawer).toContainText('Needs setup');
  await expect(drawer).toContainText('No approved version yet.');
  await expect(drawer.getByRole('button', { name: 'Enable' })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
  await drawer.getByRole('button', { name: 'Run the tests' }).click();
  await expect(drawer.getByRole('list', { name: 'Tests' }).getByRole('listitem')).toHaveCount(4);
  await check(page, 'skill tests');
  await drawer.getByRole('button', { name: 'Send for approval' }).click();
  await expect(drawer).toContainText('Waiting for approval');
  await page.keyboard.press('Escape');
  const row = page.getByRole('list', { name: 'Skills' }).getByRole('listitem').filter({ hasText: name });
  await expect(row).toContainText('Draft');
  await expect(row.getByRole('button', { name: `Enable ${name}` })).toHaveCount(0);

  await signInAs(page, 'Supervisor');
  await page.getByRole('link', { name: `Review: The skill ${name}` }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`${name}, a skill`);
  await page.getByRole('button', { name: 'Approve this skill' }).click();
  await page.getByLabel('Enter your password to approve').fill(PASSWORD);
  await page.getByRole('dialog').getByRole('button', { name: 'Approve this skill' }).click();
  await expect(page.locator('.permit')).toContainText('once someone enables it in Skills');
  await check(page, 'skill approved');
  await page.getByRole('link', { name: 'Go to Skills' }).click();
  await expect(row).toContainText('Disabled');
  await row.getByRole('button', { name: `Enable ${name}` }).click();
  await expect(row).toContainText('Ready');
});

test('a skill that needs more access goes to the review before it is enabled', async ({ page }) => {
  await openWithSamples(page, '/agents?tab=skills');
  await page.getByRole('button', { name: 'Enable Sort reports by pump' }).click();
  await expect(page).toHaveURL(/\/review$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Sort reports by pump, a skill');
  await expect(messages(page)).toContainText('needs more access than before');
  await nav(page, 'Agents');
  await page.getByRole('tab', { name: 'Skills' }).click();
  await expect(page.getByRole('list', { name: 'Skills' }).getByRole('listitem').filter({ hasText: 'Sort reports by pump' })).toContainText('Disabled');
});

test('filter, disable, remove and suggested skills', async ({ page }) => {
  await openWithSamples(page, '/agents?tab=skills');
  const status = page.getByRole('group', { name: 'Status' });
  const list = page.getByRole('list', { name: 'Skills' }).getByRole('listitem');
  await expect(list).toHaveCount(5);
  await expect(status.getByRole('button', { name: 'Suggested' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Disable Read a scanned report' }).click();
  await status.getByRole('button', { name: 'Disabled' }).click();
  await expect(list).toHaveCount(3);
  await page.getByRole('button', { name: /^Read a scanned report/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove this skill' }).click();
  await expect(list).toHaveCount(2);

  await openState(page, 'Skills: suggested');
  await expect(list).toHaveCount(5);
  await status.getByRole('button', { name: 'Suggested' }).click();
  await expect(list).toHaveCount(1);
  await expect(list.getByRole('button', { name: /^Enable/ })).toHaveCount(0);
  await list.getByRole('button').first().click();
  await expect(page.getByRole('dialog')).toContainText('It isn’t active.');
  await check(page, 'suggested skill');
  await page.getByRole('button', { name: 'Start a draft' }).click();
  await expect(page.getByRole('dialog')).toContainText('It has to pass its tests.');
});

test('the usage chart, by range, by pointer and by keyboard', async ({ page }) => {
  await openState(page, 'Home: normal');
  const usage = page.getByRole('region', { name: /^Activity, last/ });
  const bars = usage.locator('.chart-bar');
  const days = usage.getByRole('row');
  await expect(usage).toHaveAccessibleName('Activity, last 14 days');
  await expect(days).toHaveCount(15);
  await expect(usage.locator('.usage-facts')).toContainText(/Words used\s*[\d,]+\s*Average run time\s*\d+s\s*Busiest agent\s*Document helper/);
  await expect(usage).not.toContainText(/cost|price|₹|\$|€/i);
  for (const range of [7, 30, 14]) {
    await usage.getByRole('button', { name: `${range} days` }).click();
    await expect(usage).toHaveAccessibleName(`Activity, last ${range} days`);
    await expect(days).toHaveCount(range + 1);
    await still(page);
    const box = (await usage.locator('.chart').boundingBox())!;
    for (const b of await bars.all()) {
      const r = (await b.boundingBox())!;
      expect(r.width).toBeLessThanOrEqual(24.5);
      expect(r.x >= box.x - 1 && r.x + r.width <= box.x + box.width + 1).toBe(true);
    }
  }
  const chart = usage.getByRole('group', { name: /^Runs per day/ });
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(usage.locator('.chart-tip')).toContainText('Today');
  await expect(usage.getByRole('status')).toHaveText(/^Today: \d+ runs?$/);
  await check(page, 'a day in the chart');
  await page.keyboard.press('Home');
  await expect(usage.locator('.chart-tip')).not.toContainText('Today');
  await page.keyboard.press('Escape');
  await expect(usage.locator('.chart-tip')).toHaveCount(0);
  await usage.locator('svg g').last().hover();
  await expect(usage.locator('.chart-tip')).toContainText('Today');

  await openState(page, 'Home: activity: empty');
  await expect(usage).toContainText('No activity yet.');
  await expect(bars).toHaveCount(0);
});

test('technical logs are redacted, filtered, paused and exported', async ({ page }) => {
  await openState(page, 'Technical logs: normal');
  const logs = page.getByRole('list', { name: 'Technical logs' });
  const lines = logs.getByRole('listitem');
  const SECRET = /82 °C|Bearing temperature|boiler-2026/;
  await expect(page.getByText('Logs never include document contents.')).toBeVisible();
  await expect(logs).toContainText('[removed]');
  expect(await logs.innerText()).not.toMatch(SECRET);
  // New lines arrive by themselves, and wait while the list is paused.
  const before = await lines.count();
  await expect.poll(() => lines.count(), { timeout: 15_000 }).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Pause' }).click();
  const held = await lines.count();
  await expect(page.getByText(/^\d+ new lines? waiting$/)).toBeVisible({ timeout: 15_000 });
  expect(await lines.count()).toBe(held);
  await check(page, 'logs paused');
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(() => lines.count()).toBeGreaterThan(held);
  await page.getByRole('group', { name: 'Level' }).getByRole('button', { name: 'Error' }).click();
  await expect(lines).toHaveCount(2);
  await expect(logs.locator('.badge')).toHaveText(['Error', 'Error']);
  await page.getByLabel('Filter by text').fill('boiler');
  await expect(lines).toHaveCount(1);
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const text = await readFile(await (await saved).path(), 'utf8');
  expect(text).toContain('Boiler-log-Nov.xlsx');
  expect(text).not.toContain('Checked the model');
  expect(text).not.toMatch(SECRET);
  await page.getByLabel('Filter by text').fill('zebra');
  await expect(page.getByText('No line matches these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear the filters' }).click();
  await expect(logs).toContainText('Info');

  await signInAs(page, 'Supervisor');
  await moveTo(page, '/audit?tab=logs');
  await settled(page);
  await expect(page.getByRole('list', { name: 'History' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
});

test('the rule for programs decides whether Chat asks', async ({ page }) => {
  const ask = async () => {
    await nav(page, 'Chat');
    await expect(page.getByRole('button', { name: 'Activity', exact: true })).toBeVisible();
    const again = page.getByRole('button', { name: 'New chat' });
    if (await again.count()) await again.click();
    await page.getByLabel('Your request').fill('Write a small program that totals the Hours column.');
    await page.getByRole('button', { name: 'Send' }).click();
  };
  await openState(page, 'Chat: program for an administrator');
  await page.getByRole('button', { name: 'Always allow this' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a program' });
  await expect(dialog.getByLabel('Program', { exact: true })).toHaveValue('total_column.py');
  await expect(dialog.getByLabel('Folder it may run in')).toHaveValue('Reports');
  await dialog.getByRole('button', { name: 'Add this program' }).click();
  await expect(dialog.getByText('Enter your password to continue.')).toBeVisible();
  await check(page, 'add a program');
  await dialog.getByLabel('Your password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Add this program' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect(page.getByText('Total hours: 1,284')).toBeVisible();
  // On the list now, so it runs without a question.
  await ask();
  await expect(page.getByText('Total hours: 1,284')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Allow once' })).toHaveCount(0);

  await nav(page, 'Settings');
  await settingsPage(page, 'Access');
  await page.getByLabel('When an agent wants to run a program').selectOption('Never allow');
  await expect(messages(page)).toContainText('Agents can’t run programs any more.');
  await ask();
  await expect(cards(page)).toContainText('Blocked');
  await expect(page.getByRole('button', { name: 'Allow once' })).toHaveCount(0);

  // Everyone else sees the card without the link, and has no list in Settings.
  await openState(page, 'Chat: run a program');
  await expect(page.getByRole('button', { name: 'Allow once' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Always allow this' })).toHaveCount(0);
  await nav(page, 'Settings');
  await settingsPage(page, 'Access');
  await expect(page.getByRole('heading', { name: 'Folder access' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Allowed programs' })).toHaveCount(0);
});

const CHANGED = 'This changed while you were editing.';
test('an automation someone else changed isn’t overwritten', async ({ page }) => {
  await openState(page, 'Automations: changed by someone else');
  const list = page.getByRole('list', { name: 'Automations' });
  await page.getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Every Monday' }).click();
  await dialog.getByRole('button', { name: 'Save automation' }).click();
  await expect(dialog.getByRole('alert')).toContainText(CHANGED);
  await expect(dialog.getByRole('alert')).toContainText('Reload to see the latest, or keep your version as a copy.');
  await expect(dialog.getByRole('button', { name: 'Reload' })).toBeInViewport();
  await check(page, 'stale automation');
  await dialog.getByRole('button', { name: 'Keep mine as a copy' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(list).toContainText('Daily inspection digest copy');
  await expect(list).toContainText('every Monday at 09:00');
  await expect(list).toContainText('every day at 06:45');

  await openState(page, 'Automations: changed by someone else');
  await page.getByRole('button', { name: 'Edit' }).click();
  await dialog.getByRole('button', { name: 'Every Monday' }).click();
  await dialog.getByRole('button', { name: 'Save automation' }).click();
  await dialog.getByRole('button', { name: 'Reload' }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByLabel('Time', { exact: true })).toHaveValue('06:45');
  await dialog.getByLabel('Time', { exact: true }).fill('08:00');
  await dialog.getByRole('button', { name: 'Save automation' }).click();
  await expect(list).toContainText('every day at 08:00');
});

test('a draft someone else changed isn’t overwritten', async ({ page }) => {
  const edit = async () => {
    await openState(page, 'Create an agent: changed by someone else');
    await page.getByRole('button', { name: /^Instructions/ }).click();
    await page.getByRole('textbox', { name: 'Instructions' }).fill('1. My own rule.');
    for (const part of ['What it does', 'Instructions', 'What it can access']) await page.getByRole('checkbox', { name: `${part}: checked` }).check();
    await page.getByRole('button', { name: 'Continue to testing' }).click();
    await expect(page.getByRole('alert')).toContainText(CHANGED);
  };
  await edit();
  await check(page, 'stale draft');
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: /^Instructions/ }).click();
  await expect(page.getByRole('textbox', { name: 'Instructions' })).toHaveValue(/6\. Write the date at the top\.$/);
  await edit();
  await page.getByRole('button', { name: 'Keep mine as a copy' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Shift handover writer copy');
  await page.getByRole('button', { name: /^Instructions/ }).click();
  await expect(page.getByRole('textbox', { name: 'Instructions' })).toHaveValue('1. My own rule.');
});

test('a setting someone else changed isn’t overwritten', async ({ page }) => {
  await openState(page, 'Settings: changed by someone else');
  await settingsPage(page, 'Files and storage');
  const suggest = page.getByRole('switch', { name: 'Let agents suggest better instructions' });
  const keep = page.getByRole('switch', { name: 'Save files from Chat' });
  const was = await keep.isChecked();
  await keep.click();
  const dialog = page.getByRole('alertdialog', { name: CHANGED });
  await check(page, 'stale setting');
  const saved = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Keep mine as a copy' }).click();
  expect(await readFile(await (await saved).path(), 'utf8')).toContain(`Save files from Chat: ${was ? 'Off' : 'On'}`);
  // The other change is there, and this one isn't.
  await expect(keep).toBeChecked({ checked: was });
  await settingsPage(page, 'How agents work');
  await expect(suggest).toBeChecked();
  await settingsPage(page, 'Files and storage');
  await keep.click();
  await expect(keep).toBeChecked({ checked: !was });
});

test('a name and a picture are shown on messages and in the history', async ({ page }) => {
  await openWithSamples(page, '/settings');
  const profile = page.getByRole('region', { name: 'Profile' });
  await profile.getByLabel('Display name').fill('');
  await expect(profile.getByRole('button', { name: 'Save profile' })).toBeEnabled();
  await profile.getByRole('button', { name: 'Save profile' }).click();
  await expect(profile).toContainText('Enter the name others should see.');
  await profile.getByLabel('Display name').fill('Meena K');
  await profile.getByRole('radio', { name: 'Face 5' }).check();
  await profile.getByRole('button', { name: 'Save profile' }).click();
  await expect(messages(page)).toContainText('Your profile is saved.');
  await expect(page.locator('.who')).toContainText('Meena K');
  const face = await page.locator('.who .avatar-face').innerHTML();
  await nav(page, 'Chat');
  await summarise(page);
  await expect(page.locator('.asked')).toContainText('Meena K');
  expect(await page.locator('.asked .avatar-face').innerHTML()).toBe(face);
  await nav(page, 'Audit log');
  const entry = page.getByRole('list', { name: 'History' }).getByRole('listitem').filter({ hasText: 'Meena K' }).first();
  expect(await entry.locator('.avatar-face').innerHTML()).toBe(face);
});

for (const theme of ['Light', 'Dark'] as const) {
  test(`the new panels and dialogs pass the accessibility checks, ${theme}`, async ({ page }) => {
    await openState(page, 'Chat: working', theme);
    await page.getByRole('button', { name: 'Activity', exact: true }).click();
    await cards(page).getByRole('button').first().click();
    await check(page, 'working, with Activity');
    await page.getByRole('button', { name: 'Options' }).click();
    await check(page, 'chat options');
    await openState(page, 'Sessions: normal', theme);
    await page.getByRole('button', { name: /^Rename / }).first().click();
    await check(page, 'rename a session');
    await openState(page, 'Skills: skill opened', theme);
    await page.getByRole('button', { name: 'Remove' }).click();
    await check(page, 'remove a skill');
    await openState(page, 'Skills: draft', theme);
    await page.getByRole('button', { name: 'Run the tests' }).click();
    await expect(page.getByRole('dialog').getByText('It passed its tests.')).toBeVisible();
    await check(page, 'skill tested');
    await openState(page, 'Settings: administrator', theme);
    await page.getByRole('radio', { name: 'Face 3' }).check();
    await settingsPage(page, 'Access');
    await page.getByRole('button', { name: 'Add a program' }).click();
    await page.getByRole('button', { name: 'Add this program' }).click();
    await check(page, 'add a program');
    await openState(page, 'Automations: normal', theme);
    await page.getByRole('button', { name: 'New automation' }).click();
    await page.getByLabel('Repeats').selectOption('Advanced schedule');
    await page.getByRole('textbox', { name: 'Advanced schedule' }).fill('0 6 1 * *');
    await expect(page.getByText('Next runs')).toBeVisible();
    await check(page, 'advanced schedule');
    await openState(page, 'Home: normal', theme);
    await page.locator('.chart svg g').nth(12).hover();
    await check(page, 'a day in the chart');
  });
}
