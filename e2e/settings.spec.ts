import { expect, openState, openWithSamples, settingsPage, test } from './fixtures';

test('the menu opens one page at a time, and an address opens the same page again', async ({ page }) => {
  await openState(page, 'Settings: administrator');
  const menu = page.getByRole('navigation', { name: 'Settings' });
  const names = await menu.getByRole('link').allInnerTexts();
  expect(names).toEqual(['Profile', 'Appearance', 'Shortcuts', 'Models', 'How agents work', 'Access', 'People and roles', 'Files and storage', 'Backup and transfer']);
  for (const name of names) {
    await settingsPage(page, name);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(name);
    await expect(menu.locator('[aria-current=page]')).toHaveText(name);
    expect(await page.locator('main').evaluate((e) => e.scrollTop)).toBe(0);
  }
  await page.goBack();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Files and storage');
});

test('the search finds a setting by other words and goes to its group', async ({ page }) => {
  await openState(page, 'Settings: administrator');
  const search = page.getByLabel('Search settings');
  const menu = page.getByRole('navigation', { name: 'Settings' });
  await search.fill('output limit');
  await expect(menu.getByRole('link')).toHaveCount(1);
  await search.fill('sleep');
  await menu.getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Power' })).toBeFocused();
  await expect(page.getByLabel('Keep this computer awake')).toBeInViewport();
  await expect(page).toHaveURL(/page=work$/);
  await expect(search).toHaveValue('');
  await search.fill('zebra');
  await expect(menu).toContainText('Nothing found for “zebra”.');
  await search.press('Escape');
  await expect(menu.getByRole('link')).toHaveCount(9);
});

test('a link from another screen still opens its group, and an unknown page opens the first', async ({ page }) => {
  await openWithSamples(page, '/settings?show=folder-access');
  await expect(page.getByRole('heading', { name: 'Folder access' })).toBeFocused();
  // Only administrators have the list of programs, so nobody else finds it.
  await page.getByLabel('Search settings').fill('allowed programs');
  await expect(page.getByRole('navigation', { name: 'Settings' })).toContainText('Nothing found');
  await openWithSamples(page, '/settings?page=nothing');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Profile');
});
