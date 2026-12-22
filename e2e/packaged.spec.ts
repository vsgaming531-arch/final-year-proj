import { readdirSync, readFileSync } from 'node:fs';
import { expect, firstRun, test } from './fixtures';

test.use({ baseURL: 'http://localhost:4173' });

test('the packaged app loads only its own files, starts empty and has no development page', async ({ page }) => {
  const kinds = new Set<string>();
  page.on('request', (r) => kinds.add(r.resourceType()));
  let sockets = 0;
  page.on('websocket', () => sockets++);
  await page.goto('/');
  await firstRun(page);
  for (const name of ['Chat', 'Documents', 'Agents', 'Automations', 'Sessions', 'Audit log', 'Settings', 'Home']) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.locator('h1')).toHaveCount(1);
    await page.waitForTimeout(1000);
  }
  expect([...kinds].filter((k) => ['fetch', 'xhr', 'websocket', 'eventsource'].includes(k))).toEqual([]);
  expect(sockets).toBe(0);
  expect(await page.evaluate(() => document.fonts.check('15px "IBM Plex Sans"'))).toBe(true);
  // There is no /dev page, so the address is treated like any other before the first run.
  await page.goto('/dev');
  await expect(page).toHaveURL(/\/welcome$/);
});

test('the packaged files contain no sample data', () => {
  const files = readdirSync('dist/assets').filter((f) => /\.(js|css)$/.test(f));
  expect(files.length).toBeGreaterThan(0);
  const all = files.map((f) => readFileSync(`dist/assets/${f}`, 'utf8')).join('\n');
  expect(all.match(/akaza|Pump House|Meena|Arun|Kavitha|Inspection-report|Scan summariser|Shift handover|P-204|Development states/gi)).toBeNull();
});
