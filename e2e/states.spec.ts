import { check, expect, openState, PASSWORD, settled, still, test } from './fixtures';

const SHARDS = 9;
for (const theme of ['Light', 'Dark'] as const) {
  for (let shard = 0; shard < SHARDS; shard++) {
    test(`every state passes the accessibility checks, ${theme}, part ${shard + 1}`, async ({ page }) => {
      await page.goto('/dev');
      const states = page.getByRole('heading', { name: 'Open a state' }).locator('..').getByRole('button');
      await expect(states.first()).toBeVisible();
      const names = await states.allInnerTexts();
      expect(names.length).toBeGreaterThan(35);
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
    await page.getByLabel('Your name').fill('Meena Krishnan');
    await page.getByLabel('Choose a password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create my account' }).click();
    await expect(page.getByRole('heading', { name: 'Choose a model' })).toBeVisible();
    await check(page, 'choose a model');
    await page.getByRole('button', { name: 'Download General assistant' }).click();
    await check(page, 'downloading');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await check(page, 'sample');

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
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Edit when it runs' }).click();
    await check(page, 'schedule dialog');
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
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('option').first()).toBeVisible();
    await check(page, 'palette');
    await openState(page, 'Privacy: normal', theme);
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByText('History is complete')).toBeVisible();
    await check(page, 'verified');
    await openState(page, 'Settings: administrator', theme);
    await page.getByRole('button', { name: 'Empty now' }).click();
    await check(page, 'empty recycle folder');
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
    for (const name of ['Home: approver', 'Chat: answer ready', 'Chat: preview changes', 'Documents: normal', 'Agents: updates waiting', 'Agents: agent opened', 'Review: high risk', 'Privacy: normal', 'Privacy: access, administrator', 'Settings: administrator', 'Create an agent: normal']) {
      await openState(page, name);
      await settled(page, name);
      await still(page);
      const cut = await page.evaluate(() => {
        const wide = [...document.querySelectorAll<HTMLElement>('main *, .top *, .nav *, [role=dialog] *')]
          .filter((e) => e.offsetParent && !e.closest('.sr,.cut,.scroll,svg') && e.getBoundingClientRect().right > innerWidth + 1);
        return wide.slice(0, 3).map((e) => `${e.tagName}.${e.className} ${e.textContent?.slice(0, 30)}`);
      });
      expect.soft(cut, name).toEqual([]);
    }
  });
}
