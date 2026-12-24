import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ context }) => {
  await context.route('https://ipapi.co/**', route => route.fulfill({
    json: { ip: '192.0.2.1', city: 'Example', latitude: 0, longitude: 0 },
  }));
  // Avoid waiting for system voice lists to load on each visit.
  await context.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: { getVoices: () => [{ name: sessionStorage.getItem('voice') || 'Example voice', lang: 'en' }] },
    });
  });
});

async function ready(page: Page) {
  await expect(page.locator('#fp-stability')).not.toHaveText('Checking…', { timeout: 15000 });
}

test('activity stays in the page, counts copy events and keeps peak scroll depth', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await ready(page);
  const local = await page.evaluate(() => ({ ...localStorage }));
  await page.locator('a[href="#activity"]').click();
  await expect(page.locator('#click-count')).toHaveText('1');
  await page.evaluate(() => document.dispatchEvent(new Event('copy')));
  await expect(page.locator('#copy-count')).toHaveText('1');
  await page.mouse.move(100, 100);
  await expect(page.locator('#heatmap-note')).toContainText('areas visited');
  await expect(page.locator('#elapsed')).not.toHaveText('0:00');
  await expect(page.locator('#longest-section')).toContainText(' · ');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.locator('#scroll-depth')).toHaveText('100%');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('#scroll-depth')).toHaveText('100%');

  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#hidden-count')).toHaveText('1');
  const leader = await page.locator('#longest-section').textContent();
  await page.clock.fastForward(10000);
  await expect(page.locator('#longest-section')).toHaveText(leader!);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#longest-section')).toHaveText(leader!);
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual(local);
  await page.reload();
  for (const id of ['click-count', 'copy-count', 'hidden-count']) {
    await expect(page.locator(`#${id}`)).toHaveText('0');
  }
});

test('compares individual signals and keeps local history when only the cookie resets', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  await expect(page.locator('#changes')).toContainText('starting point');
  await expect(page.locator('#visit-count')).toHaveText('1 visit');
  await expect(page.locator('#local-count')).toHaveText('1 visit');
  const baseline = await page.evaluate(() => JSON.parse(localStorage.getItem('whoami:comparison')!));
  for (const hash of Object.values(baseline)) expect(hash).toMatch(/^[a-f0-9]{64}$/);
  expect(baseline.ip).toBeTruthy();
  expect(baseline.voices).toBeTruthy();

  await page.route('https://ipapi.co/**', route => route.fulfill({ json: { ip: '192.0.2.2' } }));
  await page.setViewportSize({ width: 800, height: 640 });
  await page.evaluate(() => sessionStorage.setItem('voice', 'New voice'));
  await page.reload();
  await ready(page);
  const changed = page.locator('#changes .changed');
  await expect(changed).toContainText('IP address');
  await expect(changed).toContainText('Window size');
  await expect(changed).toContainText('Voices');
  await expect(changed).toContainText('Combined fingerprint');
  await expect(page.locator('#changes .unchanged')).toContainText('User agent');
  await expect(page.locator('#visit-count')).toHaveText('2 visits');
  await page.evaluate(() => { document.cookie = 'other=preserved; path=/'; });
  await page.unroute('https://ipapi.co/**');
  await page.route('https://ipapi.co/**', route => route.abort());
  await Promise.all([page.waitForEvent('load'), page.locator('#reset-cookie').click()]);
  await ready(page);
  await expect(page.locator('#visit-count')).toHaveText('1 visit');
  await expect(page.locator('#local-count')).toHaveText('3 visits');
  await expect(page.locator('#changes .lost')).toContainText('IP address');
  await expect(page.locator('#changes .unchanged')).toContainText('Voices');
  expect(await page.evaluate(() => document.cookie)).toContain('other=preserved');
});

test('reports device hints, screen changes, and the current tab history length', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgentData', {
      value: { getHighEntropyValues: async (hints: string[]) => ({
        model: hints.includes('model') ? 'Example phone' : '',
      }) },
    });
    Object.defineProperty(screen, 'isExtended', { configurable: true, value: true });
  });
  await page.goto('/');
  await expect(page.locator('#device-model')).toHaveText('Example phone');
  await expect(page.locator('#extended')).toHaveText('Multiple displays detected');
  await page.evaluate(() => {
    Object.defineProperty(screen, 'isExtended', { value: false });
    if (screen.dispatchEvent) screen.dispatchEvent(new Event('change'));
    else window.dispatchEvent(new Event('resize'));
    window.location.hash = 'visits';
  });
  await expect(page.locator('#extended')).toHaveText('No additional display reported');
  const length = await page.evaluate(() => history.length);
  await expect(page.locator('#history-length')).toHaveText(`${length} ${length === 1 ? 'entry' : 'entries'}`);
});

test('recognizes another copy of this page and removes it after navigation', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('#other-tabs')).toHaveText('0 responding');
  const opened = context.waitForEvent('page');
  await page.locator('#new-tab').click();
  const other = await opened;
  await expect(other.locator('#other-tabs')).toHaveText('1 responding');
  await expect(page.locator('#other-tabs')).toHaveText('1 responding');
  await other.goto('about:blank');
  await expect(page.locator('#other-tabs')).toHaveText('0 responding');
  await other.goto('/');
  await expect(page.locator('#other-tabs')).toHaveText('1 responding');
  await other.close();
  await page.bringToFront();
  await expect(page.locator('#other-tabs')).toHaveText('0 responding', { timeout: 8000 });
});

test('handles unavailable features without blocking the page', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('Blocked'); } });
    Object.defineProperty(document, 'cookie', { get() { return ''; }, set() {} });
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
    Object.defineProperty(screen, 'isExtended', { value: undefined });
    Object.defineProperty(navigator, 'userAgentData', { value: undefined });
  });
  await page.goto('/');
  await ready(page);
  await expect(page.locator('#fp-stability')).toContainText('Local storage unavailable');
  await expect(page.locator('#local-count')).toContainText('Local storage unavailable');
  await expect(page.locator('#reset-cookie')).toBeDisabled();
  await expect(page.locator('#visit-count')).toHaveText('Cookie unavailable');
  await expect(page.locator('#other-tabs')).toHaveText('Tab discovery unavailable');
  await expect(page.locator('#extended')).toHaveText('Not supported');
  await expect(page.locator('#device-model')).toHaveText('Not reported');
  await expect(page.locator('#fp-hash')).not.toHaveText('Computing…');
});
