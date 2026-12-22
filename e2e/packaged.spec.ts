import { expect, test } from './fixtures';

test.use({ baseURL: 'http://localhost:4173' });

test('the packaged app loads only its own files and has no development page', async ({ page }) => {
  const kinds = new Set<string>();
  page.on('request', (r) => kinds.add(r.resourceType()));
  let sockets = 0;
  page.on('websocket', () => sockets++);
  for (const name of ['Chat', 'Documents', 'Agents', 'Privacy', 'Settings']) {
    if (name === 'Chat') await page.goto('/');
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.locator('h1')).toHaveCount(1);
    await page.waitForTimeout(1000);
  }
  expect([...kinds].filter((k) => ['fetch', 'xhr', 'websocket', 'eventsource'].includes(k))).toEqual([]);
  expect(sockets).toBe(0);
  expect(await page.evaluate(() => document.fonts.check('15px "IBM Plex Sans"'))).toBe(true);
  await page.goto('/dev');
  await expect(page.getByRole('heading', { name: 'This screen doesn’t exist' })).toBeVisible();
});
