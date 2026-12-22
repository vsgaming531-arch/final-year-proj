import type { Page } from '@playwright/test';
import { expect, openState, still, test } from './fixtures';

/** The browser itself calls a frame long above 50 ms. Frames come in steps of 16.7 ms, so three of them are just inside. */
const LONG = 51;
const SLOWDOWN = 4;

/** Runs `act` on a processor slowed down four times, and returns the frames that took too long and the slowest one. */
async function frames(page: Page, act: () => Promise<void>) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const w = window as unknown as { gaps: number[]; watching: boolean };
    w.gaps = [];
    w.watching = true;
    let last = performance.now();
    const tick = (now: number) => {
      w.gaps.push(now - last);
      last = now;
      if (w.watching) requestAnimationFrame(tick);
    };
    requestAnimationFrame((now) => { last = now; requestAnimationFrame(tick); });
  });
  await act();
  const gaps = await page.evaluate(() => {
    const w = window as unknown as { gaps: number[]; watching: boolean };
    w.watching = false;
    return w.gaps;
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const sorted = [...gaps].sort((a, b) => a - b);
  return { count: gaps.length, long: gaps.filter((g) => g > LONG).map(Math.round), slowest: Math.round(sorted[sorted.length - 1] ?? 0), typical: Math.round(sorted[Math.floor(sorted.length / 2)] ?? 0) };
}

for (const theme of ['Light', 'Dark'] as const) {
  test(`200 documents scroll and a dialog opens without a long frame, ${theme}`, async ({ page }) => {
    await openState(page, 'Documents: 200 files', theme);
    await expect(page.getByRole('list', { name: 'Your documents' }).getByRole('listitem')).toHaveCount(200);
    await still(page);

    await page.mouse.move(700, 600);
    const scroll = await frames(page, async () => {
      for (let i = 0; i < 40; i++) {
        await page.mouse.wheel(0, i < 25 ? 240 : -240);
        await page.waitForTimeout(40);
      }
    });
    console.log(`${theme}, scrolling:`, JSON.stringify(scroll));
    expect(await page.locator('main').evaluate((e) => e.scrollTop)).toBeGreaterThan(500);

    await page.locator('main').evaluate((e) => e.scrollTo(0, 300));
    // Clicked by position, because looking for a button by its role reads all 200 rows and would be timed too.
    const button = (await page.getByRole('button', { name: 'Remove from Documents' }).boundingBox())!;
    const dialog = await frames(page, async () => {
      await page.mouse.click(button.x + 20, button.y + 20);
      await page.waitForTimeout(800);
    });
    await expect(page.getByRole('alertdialog')).toBeVisible();
    console.log(`${theme}, opening a dialog:`, JSON.stringify(dialog));

    expect.soft(scroll.count).toBeGreaterThan(40);
    expect.soft(scroll.long, 'long frames while scrolling').toEqual([]);
    expect.soft(dialog.long, 'long frames while a dialog opens').toEqual([]);
  });
}
