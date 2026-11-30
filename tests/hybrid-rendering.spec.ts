import { expect, test } from '@playwright/test';

const staticOrigin = 'http://127.0.0.1:4320';

test.describe('Vite hybrid SSR deployment fixture', () => {
  test('serves styled stock HTML when JavaScript is disabled', async ({ browser, page }) => {
    const serverResponse = await page.request.get('/stocks/ACME');
    expect(serverResponse.ok()).toBe(true);
    const serverHtml = await serverResponse.text();
    expect(serverHtml).toContain('ACME');
    expect(serverHtml).toContain('stock detail');
    expect(serverHtml).toContain('Public market data is rendered on the server');

    const stylesheetLinks = [...serverHtml.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]);
    expect(stylesheetLinks.length).toBeGreaterThan(0);
    expect(stylesheetLinks.every((href) => href.startsWith(`${staticOrigin}/`))).toBe(true);
    const cssxHref = stylesheetLinks.find((href) => href.includes('/cssx.'));
    expect(cssxHref).toBeTruthy();
    const cssResponse = await page.request.get(cssxHref!);
    expect(cssResponse.ok()).toBe(true);
    const cssText = await cssResponse.text();
    const serverClassMatch = serverHtml.match(/<main\b[^>]*\bclass="([^"]+)"/);
    expect(serverClassMatch).toBeTruthy();
    for (const className of serverClassMatch![1].split(/\s+/)) expect(cssText).toContain(`.${className}`);

    const noScriptContext = await browser.newContext({ javaScriptEnabled: false });
    try {
      const noScriptPage = await noScriptContext.newPage();
      const stylesheetResponses: number[] = [];
      noScriptPage.on('response', (response) => {
        if (response.url().includes('/assets/cssx.')) stylesheetResponses.push(response.status());
      });
      await noScriptPage.goto('/stocks/ACME');
      await expect(noScriptPage.getByRole('heading', { name: 'ACME stock detail' })).toBeVisible();
      await expect(noScriptPage.locator('dl dd').first()).toHaveText('$184.20');
      const background = await noScriptPage
        .locator('main')
        .evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(background).not.toBe('rgba(0, 0, 0, 0)');
      expect(stylesheetResponses).toContain(200);
    } finally {
      await noScriptContext.close();
    }
  });

  test('hydrates server markup without a class mismatch or unstyled first render', async ({ page }) => {
    const response = await page.request.get('/stocks/ACME');
    const serverHtml = await response.text();
    const classMatch = serverHtml.match(/<main\b[^>]*\bclass="([^"]+)"/);
    expect(classMatch).toBeTruthy();

    await page.addInitScript(() => {
      const state = window as typeof window & { __cssxFirstPaintBackground?: string; __cssxHydrationErrors?: string[] };
      const observer = new PerformanceObserver((entries) => {
        if (!entries.getEntries().some((entry) => entry.name === 'first-contentful-paint')) return;
        const main = document.querySelector('main[data-testid="stock-page"]');
        if (main && state.__cssxFirstPaintBackground === undefined) {
          state.__cssxFirstPaintBackground = getComputedStyle(main).backgroundColor;
        }
      });
      observer.observe({ type: 'paint', buffered: true });
      state.__cssxHydrationErrors = [];
    });

    const browserErrors: string[] = [];
    page.on('pageerror', (error) => browserErrors.push(error.message));
    const assetOrigins = new Set<string>();
    page.on('request', (request) => {
      if (request.url().includes('/assets/')) assetOrigins.add(new URL(request.url()).origin);
    });

    await page.goto('/stocks/ACME');
    const main = page.locator('main[data-testid="stock-page"]');
    await expect(main).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
    const background = await main.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).not.toBe('rgba(0, 0, 0, 0)');
    expect(await main.getAttribute('class')).toBe(classMatch![1]);
    expect(
      await page.evaluate(() => (window as typeof window & { __cssxHydrationErrors?: string[] }).__cssxHydrationErrors),
    ).toEqual([]);
    const firstPaintBackground = await page.evaluate(
      () => (window as typeof window & { __cssxFirstPaintBackground?: string }).__cssxFirstPaintBackground,
    );
    expect(firstPaintBackground).toBeDefined();
    expect(firstPaintBackground).not.toBe('rgba(0, 0, 0, 0)');
    expect(firstPaintBackground).toBe(background);
    expect(browserErrors).toEqual([]);
    expect([...assetOrigins]).toEqual([staticOrigin]);
  });

  test('serving process reports the manifest and runs without the compiler', async ({ request }) => {
    const response = await request.get('/__health');
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual({ ready: true, manifestVersion: 1, serverImportsCompiler: false });
  });
});
