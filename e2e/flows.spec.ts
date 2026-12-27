import { expect, firstRun, openState, openWithSamples, PASSWORD, settled, signInAs, test, settingsPage } from './fixtures';

test('first run makes one administrator and ends on an empty Home', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page.getByText('Give your workspace a name.')).toBeVisible();
  await page.getByLabel('Your name').fill('Test Person');
  await page.getByLabel('Workspace name').fill('Test Team');
  await page.getByLabel('Choose a password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create my account' }).click();
  await page.getByRole('button', { name: 'Download General assistant' }).click();
  await expect(page.getByRole('button', { name: 'Continue when ready' })).toBeDisabled();
  await expect(page.getByText(/^\d\.\d of 4\.7 GB\. This is the only time Orchestrator goes online/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toContainText('Test Team');
  await expect(page.getByRole('banner')).toHaveCount(0);
  await expect(page.locator('.who')).toContainText('Test Person');
  await expect(page.locator('.who')).toContainText('Administrator');
  // The account is there now, so the first run can't be done twice.
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  // Nothing is kept: a refresh starts again.
  await page.reload();
  await expect(page).toHaveURL(/\/welcome$/);
});

test('work a person adds shows up, and nothing is made up', async ({ page }) => {
  await page.goto('/');
  await firstRun(page);
  const nav = async (name: string) => {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText({ Chat: 'Start a new chat', Agents: 'Your agents' }[name] ?? name);
  };
  // Folder access is needed before an agent can open a folder.
  await nav('Settings');
  await settingsPage(page, 'Access');
  await page.getByRole('button', { name: 'Add a folder' }).click();
  await page.getByLabel('Folder name').fill('Plans');
  await page.getByRole('button', { name: 'Add this folder' }).click();
  await expect(page.getByRole('heading', { name: 'Plans' })).toBeVisible();

  await nav('Documents');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'My-plan.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(2_000_000) });
  const row = page.getByRole('list', { name: 'Your documents' }).getByRole('listitem').filter({ hasText: 'My-plan.pdf' });
  await expect(row).toContainText('Ready');
  await expect(row).toContainText('2.0 MB, added today');
  await expect(row).not.toContainText('page');

  await nav('Agents');
  await page.getByRole('link', { name: 'Create an agent' }).click();
  await page.getByLabel('What should this agent do?').fill('Read the plans and list what is due.');
  await page.getByRole('checkbox', { name: 'Plans' }).check();
  await page.getByRole('button', { name: 'Write the draft' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Plan reader');
  for (const part of ['What it does', 'Instructions', 'What it can access']) await page.getByRole('checkbox', { name: `${part}: checked` }).check();
  await page.getByRole('button', { name: 'Continue to testing' }).click();
  await page.getByRole('button', { name: 'Run the test' }).click();
  await expect(page.getByRole('alert')).toContainText('isn’t connected yet. Nothing was run, and your draft is saved.');
  await expect(page.getByRole('button', { name: 'Continue to approval' })).toBeDisabled();
  await nav('Agents');
  await expect(page.getByRole('list', { name: 'Your agents' }).getByRole('button')).toHaveCount(1);

  await nav('Automations');
  await page.getByRole('button', { name: 'New automation' }).click();
  await expect(page.getByRole('dialog')).toContainText('No agent is live yet');
  await page.keyboard.press('Escape');

  await nav('Chat');
  await page.getByLabel('Your request').fill('What is due this week?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('alert')).toContainText('isn’t connected to its engine yet');
  await nav('Sessions');
  await page.getByRole('button', { name: 'Delete What is due this week?' }).click();
  await expect(page.getByText('No sessions yet.')).toBeVisible();

  await nav('Home');
  await expect(page.getByRole('link', { name: /Documents ready/ })).toContainText('1');
  await nav('Audit log');
  await expect(page.getByRole('list', { name: 'History' })).toContainText('Added My-plan.pdf');
  await expect(page.getByRole('list', { name: 'History' })).toContainText('Account created');
});

test('approve a file move, then undo it, also after a new chat', async ({ page }) => {
  await openWithSamples(page, '/chat');
  await page.getByLabel('Your request').fill('Sort the files in Reports into folders by month.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { name: 'The File agent wants to move 12 files' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Files to move' }).getByRole('listitem')).toHaveCount(12);
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('heading', { name: 'Moved 12 files' })).toBeVisible();
  await page.getByRole('button', { name: 'New chat' }).click();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('link', { name: 'Open Sort the Reports folder' }).first().click();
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
  await expect(page.getByRole('heading', { name: 'Folder access' })).toBeInViewport();
});

test('stop all activity', async ({ page }) => {
  await openState(page, 'Chat: working');
  await page.getByRole('button', { name: 'Stop all activity' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Stop all activity' }).click();
  await expect(page.getByText('Stopped. Nothing was saved or changed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toHaveCount(0);
});

test('create an agent, then approve it as another person', async ({ page }) => {
  await openWithSamples(page, '/agents/new');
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
  await expect(page.getByText('You’ll see it in Agents when it is decided.')).toBeVisible();

  await signInAs(page, 'Supervisor');
  await page.getByRole('link', { name: 'Review: Shift handover writer' }).click();
  await expect(page.getByText('Can now look at files in Shift logs. It could not before.')).toBeVisible();
  await expect(page.getByText('This exact agent, model and tool versions. A change to any of them needs a new review.')).toBeVisible();
  await page.getByRole('button', { name: 'Approve and make live' }).click();
  await page.getByLabel('Enter your password to approve').fill(PASSWORD);
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and make live' }).click();
  await expect(page.getByRole('heading', { name: 'Approved and live' })).toBeVisible();

  await signInAs(page, 'Engineer');
  await page.getByRole('link', { name: 'Agents', exact: true }).click();
  await expect(page.locator('main')).toContainText('Shift handover writer');
  await page.getByRole('button', { name: /^Shift handover writer/ }).click();
  await expect(page.getByRole('dialog', { name: 'Shift handover writer' })).toContainText('Live');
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
  await openWithSamples(page, '/settings');
  await settingsPage(page, 'How agents work');
  await page.getByRole('switch', { name: 'Let agents suggest better instructions' }).click();
  await page.getByRole('link', { name: 'Agents', exact: true }).click();
  await page.getByRole('button', { name: /^Scan summariser/ }).click();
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
  await expect(row).toContainText(/Reading|Indexing/);
  await expect(row).toContainText('Ready');
});

test('keyboard only: skip link, popover, focus after moving, and no Ctrl K', async ({ page }) => {
  await openWithSamples(page, '/');
  await settled(page);
  // It is the first thing on the page that takes focus.
  await page.locator('a[href], button, input, select').first().focus();
  await expect(page.getByRole('link', { name: 'Skip to the main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.locator('#main')).toBeFocused();
  await page.getByRole('link', { name: 'Sessions', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await page.getByRole('button', { name: 'Options' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('switch', { name: 'Show completed' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('switch', { name: 'Show completed' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Options' })).toBeFocused();
});

test('the removed parts are gone from every screen', async ({ page }) => {
  await openWithSamples(page, '/');
  for (const name of ['Home', 'Chat', 'Documents', 'Agents', 'Automations', 'Sessions', 'Audit log', 'Settings']) {
    await page.getByRole('link', { name, exact: true }).click();
    await settled(page);
    await expect(page.locator('body')).not.toContainText(/Offline - private|Ctrl K|Find anything|Good morning/i);
    await expect(page.getByRole('link', { name: 'Privacy', exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText(['Home', 'Chat', 'Documents', 'Agents', 'Automations', 'Sessions', 'Audit log', 'Settings']);
  await openWithSamples(page, '/privacy');
  await expect(page).toHaveURL(/\/audit$/);
});

test('Home shows the system and the dashboard', async ({ page }) => {
  await openState(page, 'Home: approver');
  const system = page.getByRole('region', { name: 'System' });
  await expect(system.getByRole('heading', { name: 'akaza' })).toBeVisible();
  await expect(system).toContainText('182 GB available of 447 GB');
  await expect(system).toContainText(/\d+\.\d GB used of 15\.8 GB/);
  await expect(system).toContainText('General assistant, 4.7 GB');
  // The numbers are read again every 3 seconds.
  const before = await system.locator('.meters').innerText();
  await expect.poll(() => system.locator('.meters').innerText(), { timeout: 15_000 }).not.toBe(before);
  const dashboard = page.getByRole('region', { name: 'Dashboard' });
  await expect(dashboard.getByRole('link', { name: /Waiting for approval/ })).toContainText('3');
  await expect(dashboard.getByRole('link', { name: 'Fix: Vendor-invoice-scan.pdf' })).toBeVisible();
  await dashboard.getByRole('link', { name: /Blocked today/ }).click();
  await expect(page.getByLabel('Type')).toHaveValue('Blocked');
});

test('copy the machine details', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openWithSamples(page, '/');
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('Machine details copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Processor: Intel Core i7-12650H');
});

test('system details that can’t be read can be tried again', async ({ page }) => {
  await openState(page, 'Home: system error');
  await expect(page.getByText('Can’t read system details')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Agents live/ })).toBeVisible();
});

test('create an automation for a live agent and run it now', async ({ page }) => {
  await openWithSamples(page, '/automations');
  await page.getByRole('button', { name: 'New automation' }).click();
  const dialog = page.getByRole('dialog', { name: 'New automation' });
  await dialog.getByRole('button', { name: 'Save automation' }).click();
  await expect(dialog.getByText('Choose an agent.')).toBeVisible();
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await expect(dialog.getByRole('option', { name: 'Purchase checker' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Morning inspection digest' }).click();
  await expect(dialog.getByLabel('Name')).toHaveValue('Morning inspection digest');
  await dialog.getByLabel('Agent').selectOption('Scan summariser');
  await dialog.getByLabel('Repeats').selectOption('Weekdays');
  await dialog.getByLabel('Time', { exact: true }).fill('06:15');
  await expect(dialog.getByRole('checkbox', { name: /If the computer was off/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Save automation' }).click();
  const row = page.getByRole('list', { name: 'Automations' }).locator('> li').filter({ hasText: 'Morning inspection digest' });
  await expect(row).toContainText('Scan summariser, weekdays at 06:15');
  await expect(row).toContainText('It hasn’t run yet.');
  await row.getByRole('button', { name: 'Run now' }).click();
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('Morning inspection digest is done.');
  await expect(page.getByRole('button', { name: 'Stop all activity' })).toHaveCount(0);
  await row.getByRole('link', { name: /^Open the run from today/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Morning inspection digest' })).toBeVisible();
});

test('an agent that isn’t approved to run on its own blocks Save until someone approves it', async ({ page }) => {
  await openWithSamples(page, '/automations');
  const choose = async () => {
    await page.getByRole('button', { name: 'New automation' }).click();
    await page.getByRole('dialog').getByLabel('Agent').selectOption('Pump history');
  };
  await choose();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('This agent isn’t approved to run on its own yet')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save automation' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Send for approval' }).click();
  await expect(dialog.getByText('Waiting for approval')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save automation' })).toBeDisabled();

  await signInAs(page, 'Supervisor');
  await page.getByRole('link', { name: 'Review: Pump history, running on its own' }).click();
  await page.getByRole('button', { name: 'Approve automatic runs' }).click();
  await page.getByLabel('Enter your password to approve').fill(PASSWORD);
  await page.getByRole('dialog').getByRole('button', { name: 'Approve automatic runs' }).click();
  await expect(page.getByRole('heading', { name: 'Approved to run on its own' })).toBeVisible();

  await signInAs(page, 'Engineer');
  await page.getByRole('link', { name: 'Automations', exact: true }).click();
  await choose();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Save automation' })).toBeEnabled();
});

test('a failing automation, the scheduler, pause and delete', async ({ page }) => {
  await openWithSamples(page, '/automations');
  await page.getByRole('button', { name: /^Failing/ }).click();
  const list = page.getByRole('list', { name: 'Automations' }).locator('> li');
  await expect(list).toHaveCount(1);
  await list.getByRole('button', { name: /Weekly vendor invoice check/ }).click();
  await expect(list).toContainText('The total in Vendor-invoice-scan.pdf is blurred');
  await list.getByRole('button', { name: 'Try again' }).click();
  await expect(list.getByRole('button', { name: 'Run now' })).toBeEnabled();
  await expect(list).toContainText('The last run failed');
  await list.getByRole('button', { name: 'Pause' }).click();
  await expect(list.getByRole('button', { name: 'Resume' })).toBeVisible();
  await page.getByRole('switch', { name: 'Scheduler' }).click();
  await expect(page.getByRole('heading', { name: 'The scheduler is off' })).toBeVisible();
  await list.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete this automation' }).click();
  await expect(page.getByText('Nothing is failing.')).toBeVisible();
});

test('a file attached in Chat is kept in Documents, can be removed, and comes back', async ({ page }) => {
  await openWithSamples(page, '/chat');
  await page.getByRole('button', { name: 'Attach a file' }).click();
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'Valve-check.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.getByLabel('Your request').fill('Summarise this file');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Saved to Documents so you can ask about it later.')).toBeVisible();
  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  const row = page.getByRole('list', { name: 'Your documents' }).getByRole('listitem').filter({ hasText: 'Valve-check.pdf' });
  await expect(row).toContainText('From chat');
  await expect(row).toContainText('Ready');
  await row.getByRole('button').click();
  await page.getByRole('button', { name: 'Remove from Documents' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Questions can no longer use it. Undo for 30 days');
  await dialog.getByRole('button', { name: 'Remove from Documents' }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(row).toContainText('Ready');
  // The answer that used it is listed with the document.
  await expect(page.getByRole('complementary', { name: 'Preview' })).toBeVisible();
});

test('Don’t keep removes a file from Documents straight from Chat', async ({ page }) => {
  await openWithSamples(page, '/chat');
  await page.getByRole('button', { name: 'Attach a file' }).click();
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'Valve-check.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.getByLabel('Your request').fill('Summarise this file');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByRole('button', { name: 'Don’t keep' }).click();
  await expect(page.getByText('Not kept in Documents.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Saved to Documents so you can ask about it later.')).toBeVisible();
});

test('choose which documents an answer uses', async ({ page }) => {
  await openWithSamples(page, '/chat');
  await page.getByRole('button', { name: /Using: All documents \(24\)/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'Only the ones I choose' }).check();
  await dialog.getByRole('button', { name: 'Use these documents' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Tick at least one document');
  await dialog.getByLabel('Filter by name').fill('shift-log-20');
  await dialog.getByRole('checkbox', { name: 'Shift-log-20-Dec.docx' }).check();
  await dialog.getByRole('button', { name: 'Use these documents' }).click();
  await expect(page.getByRole('button', { name: /Using: Shift-log-20-Dec.docx/ })).toBeVisible();
  await page.getByLabel('Your request').fill('What happened on this shift?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('link', { name: /^Shift-log-20-Dec.docx, p\./ }).first()).toBeVisible();
});

test('a duplicate can replace the old copy', async ({ page }) => {
  await openState(page, 'Documents: duplicate');
  await expect(page.getByRole('complementary', { name: 'Preview' })).toContainText('Already in Documents');
  await page.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('is replaced with the new copy');
  await expect(page.getByRole('list', { name: 'Your documents' }).getByRole('listitem').filter({ hasText: 'Inspection-report-14.pdf' })).toHaveCount(1);
});

test('archive a session, restore it, and undo a delete', async ({ page }) => {
  await openWithSamples(page, '/sessions');
  const name = 'Compare the October and November boiler logs';
  const row = page.locator('.session').filter({ hasText: name });
  await expect(page.getByText(/^Showing 3 of \d+\. Completed, background and unrouted hidden\. Change in Options\.$/)).toBeVisible();
  await page.getByRole('button', { name: `Archive ${name}` }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Archived', exact: true }).click();
  await expect(row).toContainText('Archived');
  await page.getByRole('button', { name: `Restore ${name}` }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: 'Current', exact: true }).click();
  await expect(row).toContainText('Failed');
  await page.getByRole('button', { name: `Delete ${name}` }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole('region', { name: 'Messages' }).locator('.toast').filter({ hasText: 'recycle folder' }).getByRole('button', { name: 'Undo' }).click();
  await expect(row).toHaveCount(1);
});

test('hidden completed sessions can be shown', async ({ page }) => {
  await openState(page, 'Sessions: hidden completed');
  await expect(page.getByText(/^No sessions in progress\. \d+ completed sessions are hidden\.$/)).toBeVisible();
  await page.getByRole('button', { name: 'Show completed' }).click();
  await expect(page.locator('.session').first()).toBeVisible();
});

test('review a worktree, send it for approval, and merge it as another person', async ({ page }) => {
  await openState(page, 'Worktrees: with changes');
  await page.getByRole('button', { name: 'Review changes in Add pump numbers to reports' }).click();
  const drawer = page.getByRole('dialog', { name: 'Add pump numbers to reports', exact: true });
  await expect(drawer).toContainText('Pump: P-204');
  await drawer.getByRole('button', { name: /^Merge/ }).click();
  await expect(drawer).toContainText('Sent for approval');
  await expect(drawer.getByRole('button', { name: /^Merge/ })).toHaveCount(0);

  await signInAs(page, 'Supervisor');
  await page.getByRole('link', { name: 'Review: Add pump numbers to reports' }).click();
  await drawer.getByRole('button', { name: /^Merge/ }).click();
  const approve = page.getByRole('dialog', { name: 'Merge Add pump numbers to reports into Reports?' });
  await approve.getByLabel('Enter your password to approve').fill('short');
  await approve.getByRole('button', { name: 'Approve and merge' }).click();
  await expect(approve.getByRole('alert')).toContainText('Nothing was merged');
  await approve.getByLabel('Enter your password to approve').fill(PASSWORD);
  await approve.getByRole('button', { name: 'Approve and merge' }).click();
  await expect(drawer).toContainText('Merged');
});

test('discard a worktree', async ({ page }) => {
  await openState(page, 'Worktrees: with changes');
  await page.getByRole('button', { name: 'Discard Tidy the shift logs' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Discard these changes?' })).toContainText('The real files aren’t touched.');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByRole('list', { name: 'Worktrees' })).not.toContainText('Tidy the shift logs');
});

test('filter the audit log, verify it and save a report', async ({ page }) => {
  await openWithSamples(page, '/audit');
  const history = page.getByRole('list', { name: 'History' });
  await expect(history).toContainText('Added Pump-P204-manual.pdf');
  await page.getByLabel('Type').selectOption('Blocked');
  await expect(history).not.toContainText('Added Pump-P204-manual.pdf');
  await expect(history).toContainText('Stopped a request to send an email');
  await page.getByLabel('Person').selectOption('Orchestrator');
  await expect(history).not.toContainText('Stopped a request to send an email');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'History is complete' })).toContainText('Checked just now.');
  await history.getByRole('button').first().click();
  await expect(history).not.toContainText('Full fingerprint');
  await page.getByRole('switch', { name: 'Advanced' }).click();
  await expect(history).toContainText('Full fingerprint');
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save report' }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toMatch(/^Audit-log-\d{4}-\d\d-\d\d\.txt$/);
  const text = await (await import('node:fs/promises')).readFile(await download.path(), 'utf8');
  expect(text).toContain('The history is complete.');
  expect(text).not.toContain('Added Pump-P204-manual.pdf');
});

test('tampering is named and the entry is marked', async ({ page }) => {
  await openState(page, 'Audit log: tampered');
  await expect(page.getByRole('alert')).toContainText('Tampering detected');
  await expect(page.getByRole('list', { name: 'History' }).getByRole('listitem').filter({ hasText: 'Changed later' })).toHaveCount(1);
});

test('only administrators can change folder access', async ({ page }) => {
  await openState(page, 'Settings: normal');
  await settingsPage(page, 'Access');
  await expect(page.getByRole('heading', { name: 'Shift logs 412 files' })).toBeVisible();
  await expect(page.getByLabel('Sensitivity of Shift logs')).toHaveCount(0);
  await openState(page, 'Settings: administrator');
  await settingsPage(page, 'Access');
  await page.getByLabel('Sensitivity of Shift logs').selectOption('Confidential');
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('Access for Shift logs is changed.');
});

test('reduce motion turns off animation', async ({ page }) => {
  await openWithSamples(page, '/settings');
  await settingsPage(page, 'Appearance');
  await page.getByRole('switch', { name: 'Reduce motion' }).click();
  await page.getByRole('link', { name: 'Agents', exact: true }).click();
  await page.getByRole('button', { name: /^Scan summariser/ }).click();
  expect(await page.locator('.drawer').evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
});
