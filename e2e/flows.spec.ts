import { expect, openState, PASSWORD, settled, signInAs, test } from './fixtures';

test('first run, then summarise the sample and save the note', async ({ page }) => {
  await openState(page, 'First run: new computer');
  await expect(page).toHaveURL(/welcome/);
  await page.getByLabel('Your name').fill('Meena Krishnan');
  await page.getByLabel('Choose a password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create my account' }).click();
  await page.getByRole('button', { name: 'Download General assistant' }).click();
  await expect(page.getByRole('button', { name: 'Continue when ready' })).toBeDisabled();
  await expect(page.getByText('3.0 of 4.7 GB, about 4 minutes left. This is the only time Orchestrator goes online, and nothing of yours is sent.')).toBeVisible();
  await expect(page.getByText('General assistant is on this computer and has answered a test question. You are offline again.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Summarise the sample' }).click();

  await expect(page.getByRole('heading', { name: 'Working on your note' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toBeVisible();
  // Work carries on while another screen is open.
  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  await page.getByRole('link', { name: 'Chat', exact: true }).click();
  await expect(page.getByText('Two items need action.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Save Inspection-note-14.docx' }).click();
  await expect(page.getByText('Saved in Documents')).toBeVisible();
  await page.getByRole('link', { name: 'Inspection-report-14.pdf, p.3' }).click();
  await expect(page.getByRole('complementary', { name: 'Preview' })).toContainText('Bearing temperature 82 °C');
});

test('approve a file move, then undo it, also after a new chat', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Organise my files/ }).click();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { name: 'The File agent wants to move 12 files' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Files to move' }).getByRole('listitem')).toHaveCount(12);
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('heading', { name: 'Moved 12 files' })).toBeVisible();
  await page.getByRole('button', { name: 'New chat' }).click();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('link', { name: 'Open Moved 12 files' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('Undone. 12 files are back where they were.');
});

test('change sends the request back to the message box', async ({ page }) => {
  await openState(page, 'Chat: preview changes');
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(page.getByLabel('Your message')).toHaveValue('Sort the files in Reports into folders by month.');
  await expect(page.getByText('Cancelled. Nothing was changed.')).toBeVisible();
});

test('run a program once', async ({ page }) => {
  await openState(page, 'Chat: run a program');
  await expect(page.getByText('Runs in a sealed test area with no internet')).toBeVisible();
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect(page.getByText('Total hours: 1,284')).toBeVisible();
});

test('a system change needs an administrator password', async ({ page }) => {
  await openState(page, 'Chat: system change');
  const dialog = page.getByRole('dialog', { name: /Keep this computer awake/ });
  await dialog.getByLabel('Enter your password to change this setting').fill('short');
  await dialog.getByRole('button', { name: 'Change this setting' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Nothing was changed');
  await dialog.getByLabel('Enter your password to change this setting').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Change this setting' }).click();
  await expect(page.getByRole('heading', { name: 'The setting is changed' })).toBeVisible();
});

test('an unreadable page can be left out', async ({ page }) => {
  await openState(page, 'Chat: error');
  await expect(page.getByRole('alert')).toContainText('Page 3 is too dark to read');
  await expect(page.getByText('Your request and the file are kept. Nothing was lost.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue without it' }).click();
  await expect(page.getByText('Page 3 was left out')).toBeVisible();
});

test('blocked by policy', async ({ page }) => {
  await openState(page, 'Chat: blocked');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Your workspace rules don’t allow this');
  await expect(alert).toContainText('nothing was sent');
  await expect(page.getByText('ask Arun Prakash, your supervisor')).toBeVisible();
  await page.getByRole('button', { name: 'Save the note' }).click();
  await expect(page.getByText('Saved in Documents')).toBeVisible();
  await page.getByRole('link', { name: 'See the rule' }).click();
  await expect(page.getByRole('tab', { name: 'Access' })).toHaveAttribute('aria-selected', 'true');
});

test('stop all activity', async ({ page }) => {
  await openState(page, 'Chat: working');
  await page.getByRole('button', { name: 'Stop all activity' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Stop all activity' }).click();
  await expect(page.getByText('Stopped. Nothing was saved or changed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toHaveCount(0);
});

test('create an agent, then approve it as another person', async ({ page }) => {
  await page.goto('/agents/new');
  await page.getByLabel('What should this agent do?').fill('Read the shift log and write a handover note.');
  await page.getByRole('checkbox', { name: 'Shift logs' }).check();
  await expect(page.getByRole('checkbox', { name: 'Look at files' })).toBeChecked();
  await page.getByRole('switch', { name: 'Advanced' }).click();
  await page.getByRole('button', { name: 'Write the draft' }).click();
  await expect(page.getByText('Nothing runs yet.')).toBeVisible();
  await expect(page.getByText('agent/shift-handover-writer')).toBeVisible();
  await page.getByRole('button', { name: /^What it can access/ }).click();
  await expect(page.getByText('Can look at files in Shift logs')).toBeVisible();
  for (const part of ['What it does', 'Instructions', 'What it can access']) await page.getByRole('checkbox', { name: `${part}: checked` }).check();
  await page.getByRole('button', { name: 'Continue to testing' }).click();
  await page.getByRole('button', { name: 'Run the test' }).click();
  await page.getByRole('button', { name: 'Continue to approval' }).click();
  await page.getByLabel('Message for the approver').fill('Please check the folder.');
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('Sent to Arun Prakash.')).toBeVisible();
  await expect(page.getByText('You’ll see it on Home when it is decided.')).toBeVisible();

  await signInAs(page, 'Supervisor');
  await page.getByRole('link', { name: 'Review Shift handover writer' }).click();
  await expect(page.getByText('Can now look at files in Shift logs. It could not before.')).toBeVisible();
  await expect(page.getByText('This exact agent, model and tool versions. A change to any of them needs a new review.')).toBeVisible();
  await page.getByRole('button', { name: 'Approve and make live' }).click();
  await page.getByLabel('Enter your password to approve').fill(PASSWORD);
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and make live' }).click();
  await expect(page.getByRole('heading', { name: 'Approved and live' })).toBeVisible();

  await signInAs(page, 'Engineer');
  await expect(page.getByRole('listitem').filter({ hasText: 'Shift handover writer' })).toContainText('Done');
});

test('a failed test blocks sending', async ({ page }) => {
  await openState(page, 'Create an agent: test fails');
  for (const part of ['What it does', 'Instructions', 'What it can access']) await page.getByRole('checkbox', { name: `${part}: checked` }).check();
  await page.getByRole('button', { name: 'Continue to testing' }).click();
  await page.getByRole('button', { name: 'Run the test' }).click();
  await expect(page.getByRole('alert')).toContainText('It tried to open the Confidential folder');
  await expect(page.getByRole('button', { name: 'Continue to approval' })).toBeDisabled();
});

test('nobody approves their own agent, or one that failed a security test', async ({ page }) => {
  await openState(page, 'Review: your own agent');
  await expect(page.getByText('You can’t approve your own agent.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve and make live' })).toHaveCount(0);
  await openState(page, 'Review: failed security test');
  await expect(page.getByRole('button', { name: 'Approve and make live' })).toBeDisabled();
});

test('medium risk needs the folder name', async ({ page }) => {
  await openState(page, 'Review: medium risk');
  await page.getByRole('button', { name: 'Approve and make live' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Enter your password to approve').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Approve and make live' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Type Reports to continue.');
  await dialog.getByLabel(/Type the folder name/).fill('Reports');
  await dialog.getByRole('button', { name: 'Approve and make live' }).click();
  await expect(page.getByRole('heading', { name: 'Approved and live' })).toBeVisible();
});

test('high risk shows both approvals', async ({ page }) => {
  await openState(page, 'Review: high risk');
  await expect(page.getByText('1 of 2 approved')).toBeVisible();
  await expect(page.getByText('Confidential folder, 214 files')).toBeVisible();
});

test('roll back an agent and undo it', async ({ page }) => {
  await openState(page, 'Agents: agent opened');
  await page.getByRole('button', { name: 'Go back to this version, version 2' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Go back to version 2 of Scan summariser?' });
  await expect(dialog).toContainText('Version 3 stops running.');
  await dialog.getByRole('button', { name: 'Go back to version 2' }).click();
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('Everyone now uses version 2 of Scan summariser.');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('Version 3 of Scan summariser is back in use.');
});

test('approve a safe update for all agents', async ({ page }) => {
  await openState(page, 'Agents: updates waiting');
  await expect(page.getByText('A newer reading tool is ready. 3 agents use it.')).toBeVisible();
  await page.getByRole('button', { name: 'Approve for all 3 agents' }).click();
  await expect(page.getByText('A newer reading tool is ready.')).toHaveCount(0);
});

test('suggestions appear on an agent as a draft', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('switch', { name: 'Let agents suggest better instructions' }).click();
  await page.getByRole('link', { name: 'Agents', exact: true }).click();
  await page.getByRole('link', { name: 'Open Scan summariser' }).click();
  await page.getByRole('button', { name: 'Look at the draft' }).click();
  await expect(page.getByRole('heading', { name: 'Scan summariser', level: 1 })).toBeVisible();
  await expect(page.getByText('Nothing runs yet.')).toBeVisible();
});

test('unlock a document, and add a new one', async ({ page }) => {
  await openState(page, 'Documents: locked file');
  await page.getByLabel('Password for this file').fill('boiler-2026');
  await page.getByRole('button', { name: 'Unlock and add' }).click();
  await expect(page.getByLabel('Password for this file')).toHaveCount(0);
  await page.locator('input[type=file]').first().setInputFiles({ name: 'New-log.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  const row = page.getByRole('listitem').filter({ hasText: 'New-log.pdf' });
  await expect(row).toContainText('Reading page');
  await expect(row).toContainText('Ready');
});

test('keyboard only: skip link, palette and focus return', async ({ page }) => {
  await page.goto('/');
  await settled(page);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await page.getByRole('button', { name: /Find anything/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Find anything/ })).toBeFocused();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('storage');
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Storage' })).toBeFocused();
  await page.getByRole('link', { name: 'Privacy', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

test('reduce motion turns off animation', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('switch', { name: 'Reduce motion' }).click();
  await page.getByRole('link', { name: 'Agents', exact: true }).click();
  await page.getByRole('link', { name: 'Open Scan summariser' }).click();
  expect(await page.locator('.drawer').evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
});
