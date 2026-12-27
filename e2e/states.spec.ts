import { check, expect, openState, PASSWORD, settled, still, test, settingsPage } from './fixtures';

const SHARDS = 9;
for (const theme of ['Light', 'Dark'] as const) {
  for (let shard = 0; shard < SHARDS; shard++) {
    test(`every state passes the accessibility checks, ${theme}, part ${shard + 1}`, async ({ page }) => {
      await page.goto('/dev');
      const states = page.getByRole('heading', { name: 'Open a state' }).locator('..').getByRole('button');
      await expect(states.first()).toBeVisible();
      const names = await states.allInnerTexts();
      expect(names.length).toBeGreaterThan(60);
      for (const name of names.filter((_, i) => i % SHARDS === shard)) {
        await openState(page, name, theme);
        await check(page, `${name}, ${theme}`);
      }
    });
  }

  test(`first run and create screens, ${theme}`, async ({ page }) => {
    await openState(page, 'First run: new computer', theme);
    await page.getByRole('button', { name: 'Create my account' }).click();
    await check(page, 'account errors');
    await page.getByLabel('Your name').fill('Test Person');
    await page.getByLabel('Workspace name').fill('Test Team');
    await page.getByLabel('Choose a password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create my account' }).click();
    await expect(page.getByRole('heading', { name: 'Choose a model' })).toBeVisible();
    await check(page, 'choose a model');
    await page.getByRole('button', { name: 'Download General assistant' }).click();
    await check(page, 'downloading');
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
    await check(page, 'model added');

    await openState(page, 'Create an agent: normal', theme);
    await page.getByRole('button', { name: 'Use this' }).first().click();
    await page.getByRole('checkbox', { name: 'Reports', exact: true }).check();
    await check(page, 'describe');
    await page.getByRole('button', { name: 'Write the draft' }).click();
    for (const part of ['What it does', 'Instructions', 'What it can access']) {
      await page.getByRole('button', { name: new RegExp(`^${part}`) }).click();
      await check(page, `draft: ${part}`);
      await page.getByRole('checkbox', { name: `${part}: checked` }).check();
    }
    await page.getByRole('button', { name: 'Continue to testing' }).click();
    await page.getByRole('button', { name: 'Run the test' }).click();
    await expect(page.getByText('All tests passed')).toBeVisible();
    await check(page, 'test');
    await page.getByRole('button', { name: 'Continue to approval' }).click();
    await expect(page.getByLabel('Who should approve it?')).toBeVisible();
    await check(page, 'send');
  });

  test(`dialogs and open panels, ${theme}`, async ({ page }) => {
    await openState(page, 'Agents: agent opened', theme);
    await page.getByRole('button', { name: 'Go back to this version, version 2' }).click();
    await check(page, 'go back dialog');
    await openState(page, 'Review: medium risk', theme);
    await page.getByRole('button', { name: 'Request changes' }).click();
    await page.getByRole('button', { name: 'Send to Meena' }).click();
    await check(page, 'request changes');
    await page.getByRole('button', { name: 'Approve and make live' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Approve and make live' }).click();
    await check(page, 'approve dialog');
    await openState(page, 'Chat: answer ready', theme);
    await page.getByRole('switch', { name: 'Details' }).click();
    await check(page, 'details');
    await page.getByRole('button', { name: /^Open Inspection/ }).click();
    await check(page, 'open note');
    await openState(page, 'Chat: empty', theme);
    await page.getByRole('button', { name: 'Attach a file' }).click();
    await expect(page.getByRole('dialog').getByText('Inspection-report-14.pdf')).toBeVisible();
    await check(page, 'attach');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Using:/ }).click();
    await page.getByRole('dialog').getByRole('radio', { name: 'Only the ones I choose' }).check();
    await check(page, 'choose documents');
    await openState(page, 'Audit log: normal', theme);
    await page.getByRole('list', { name: 'History' }).getByRole('button').first().click();
    await page.getByRole('switch', { name: 'Advanced' }).click();
    await check(page, 'fingerprints');
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByText('History is complete')).toBeVisible();
    await check(page, 'verified');
    await openState(page, 'Settings: administrator', theme);
    await settingsPage(page, 'Files and storage');
    await page.getByRole('button', { name: 'Empty now' }).click();
    await check(page, 'empty recycle folder');
    await page.keyboard.press('Escape');
    await settingsPage(page, 'Access');
    await page.getByRole('button', { name: 'Add a folder' }).click();
    await page.getByRole('button', { name: 'Add this folder' }).click();
    await check(page, 'add a folder');
  });

  test(`automation, session and document dialogs, ${theme}`, async ({ page }) => {
    await openState(page, 'Automations: normal', theme);
    await page.getByRole('button', { name: 'New automation' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Save automation' }).click();
    await check(page, 'automation errors');
    await dialog.getByLabel('Agent').selectOption('Pump history');
    await dialog.getByLabel('Repeats').selectOption('Weekly');
    await check(page, 'agent not approved');
    await dialog.getByRole('button', { name: 'Send for approval' }).click();
    await expect(dialog.getByText('Waiting for approval')).toBeVisible();
    await check(page, 'agent waiting for approval');
    await dialog.getByLabel('Agent').selectOption('Code writer');
    await dialog.getByLabel('Repeats').selectOption('Every few hours');
    await check(page, 'agent that can’t run on its own');
    await openState(page, 'Automations: failing', theme);
    await page.getByRole('button', { name: /^Failing/ }).click();
    await check(page, 'failing only');
    await page.getByRole('button', { name: 'Delete' }).click();
    await check(page, 'delete automation');
    await openState(page, 'Sessions: normal', theme);
    await page.getByRole('button', { name: 'Options' }).click();
    await check(page, 'session options');
    await openState(page, 'Worktrees: waiting for approval', theme);
    await page.getByRole('button', { name: /^Merge to real files: Tidy/ }).click();
    await check(page, 'merge');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Discard Tidy/ }).click();
    await check(page, 'discard');
    await openState(page, 'Documents: saved from chat', theme);
    await page.getByRole('button', { name: 'Remove from Documents' }).click();
    await check(page, 'remove document');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove from Documents' }).click();
    await page.getByLabel('Status').selectOption('Removed');
    await expect(page.getByRole('button', { name: 'Put back Inspection-report-16.pdf' })).toBeVisible();
    await check(page, 'removed documents');
    await openState(page, 'Documents: normal', theme);
    await page.getByRole('button', { name: 'Grid' }).click();
    await check(page, 'document grid');
  });
}

test('component page', async ({ page }) => {
  for (const theme of ['Light', 'Dark'] as const) {
    await page.goto('/dev');
    await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: theme }).click();
    await page.getByRole('button', { name: 'Show a toast' }).click();
    await check(page, `kitchen sink, ${theme}`);
  }
});

// Zooming the 1024px minimum window to 200% leaves 512px for the layout.
for (const [label, width, height] of [['at the minimum size', 1024, 700], ['at 200% zoom', 512, 350]] as const) {
  test(`nothing is cut off ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const name of ['Home: approver', 'Chat: answer ready', 'Chat: preview changes', 'Documents: normal', 'Documents: duplicate', 'Automations: normal', 'Automations: failing', 'Sessions: every kind', 'Worktrees: waiting for approval', 'Worktrees: changes opened', 'Agents: updates waiting', 'Agents: agent opened', 'Review: high risk', 'Audit log: normal', 'Audit log: tampered', 'Settings: administrator', 'Settings: Models', 'Settings: How agents work', 'Settings: Access', 'Settings: Backup and transfer', 'Create an agent: normal', 'Chat: activity shown', 'Chat: program for an administrator', 'Skills: suggested', 'Skills: draft', 'Technical logs: normal']) {
      await openState(page, name);
      await settled(page, name);
      if (name === 'Skills: suggested') await expect(page.getByRole('button', { name: 'Suggested' })).toBeVisible();
      await still(page);
      const cut = await page.evaluate(() => {
        const wide = [...document.querySelectorAll<HTMLElement>('main *, .nav *, [role=dialog] *')]
          .filter((e) => e.offsetParent && !e.closest('.sr,.cut,.scroll,svg') && e.getBoundingClientRect().right > innerWidth + 1);
        return wide.slice(0, 3).map((e) => `${e.tagName}.${e.className} ${e.textContent?.slice(0, 30)}`);
      });
      expect.soft(cut, name).toEqual([]);
    }
  });
}
