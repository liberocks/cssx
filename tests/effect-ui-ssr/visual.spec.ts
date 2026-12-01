import { expect, test } from '@playwright/test';

const staticOrigin = 'http://127.0.0.1:4322';

test.describe('Effect UI split-origin SSR fixture', () => {
  test('serves styled server HTML with JavaScript disabled', async ({ browser, page }) => {
    const response = await page.request.get('/stocks/ACME');
    expect(response.ok()).toBe(true);
    const html = await response.text();
    expect(html).toContain('ACME stock detail');
    expect(html).toContain('Public market data is rendered on the server');
    expect(html).toContain(`${staticOrigin}/cssx.css`);

    const noScript = await browser.newPage({ javaScriptEnabled: false });
    try {
      const cssResponses: number[] = [];
      noScript.on('response', (asset) => {
        if (asset.url() === `${staticOrigin}/cssx.css`) cssResponses.push(asset.status());
      });
      await noScript.goto('/stocks/ACME');
      await expect(noScript.getByRole('heading', { name: 'ACME stock detail' })).toBeVisible();
      await expect(noScript.getByText('$184.20')).toBeVisible();
      const background = await noScript.locator('main').evaluate((node) => getComputedStyle(node).backgroundColor);
      expect(background).not.toBe('rgba(0, 0, 0, 0)');
      expect(cssResponses).toContain(200);
    } finally {
      await noScript.close();
    }
  });

  test('hydrates matching markup, handles a click, and navigates without reloading', async ({ page }) => {
    const serverResponse = await page.request.get('/stocks/ACME');
    const serverHtml = await serverResponse.text();
    const serverClassMatch = serverHtml.match(/<main\b[^>]*\bclass="([^"]+)"/);
    expect(serverClassMatch).toBeTruthy();
    await page.addInitScript(() => {
      const browserState = window as typeof window & {
        __effectDocumentLoads?: number;
        __effectFirstPaintBackground?: string;
      };
      browserState.__effectDocumentLoads = Number(sessionStorage.getItem('effect-ui-document-loads') ?? '0') + 1;
      sessionStorage.setItem('effect-ui-document-loads', String(browserState.__effectDocumentLoads));
      const observer = new PerformanceObserver((entries) => {
        if (!entries.getEntries().some((entry) => entry.name === 'first-contentful-paint')) return;
        const main = document.querySelector('main[data-testid="stock-page"]');
        if (main && browserState.__effectFirstPaintBackground === undefined) {
          browserState.__effectFirstPaintBackground = getComputedStyle(main).backgroundColor;
        }
      });
      observer.observe({ type: 'paint', buffered: true });
    });
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/stocks/ACME');
    await expect(page.getByRole('heading', { name: 'ACME stock detail' })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => (window as typeof window & { __effectUiHydrated?: boolean }).__effectUiHydrated))
      .toBe(true);
    const main = page.locator('main[data-testid="stock-page"]');
    expect(await main.getAttribute('class')).toBe(serverClassMatch![1]);
    const background = await main.evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(background).not.toBe('rgba(0, 0, 0, 0)');
    expect(
      await page.evaluate(
        () => (window as typeof window & { __effectFirstPaintBackground?: string }).__effectFirstPaintBackground,
      ),
    ).toBe(background);
    await page.getByTestId('hydration-counter').click();
    await expect(page.getByTestId('hydration-counter')).toHaveText('Hydration counter: 1');
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.getByTestId('dashboard-data')).toContainText('ACME position: 24 shares');
    expect(new URL(page.url()).origin).toBe('http://127.0.0.1:4321');
    expect(
      await page.evaluate(() => (window as typeof window & { __effectDocumentLoads?: number }).__effectDocumentLoads),
    ).toBe(1);
    expect(pageErrors).toEqual([]);
  });

  test('renders a CSR dashboard placeholder on the server then loads data in the browser', async ({ page }) => {
    const response = await page.request.get('/dashboard');
    const html = await response.text();
    expect(response.ok()).toBe(true);
    expect(html).toContain('Dashboard data loads in the browser.');
    expect(html).not.toContain('ACME position: 24 shares');

    await page.goto('/dashboard');
    await expect(page.getByTestId('dashboard-data')).toContainText('ACME position: 24 shares');
    await expect(page.getByTestId('dashboard-data')).toContainText('ORBIT position: 12 shares');
  });

  test('serves the prerendered Markdown page from static hosting without JavaScript', async ({ browser }) => {
    const page = await browser.newPage({ javaScriptEnabled: false });
    try {
      const cssResponses: number[] = [];
      page.on('response', (response) => {
        if (response.url() === `${staticOrigin}/cssx.css`) cssResponses.push(response.status());
      });
      const response = await page.goto(`${staticOrigin}/blog/market-notes/`);
      expect(response?.ok()).toBe(true);
      await expect(page.getByRole('heading', { name: 'Market notes' })).toBeVisible();
      await expect(
        page.getByText('Static pages can keep useful content in the HTML response even when JavaScript is disabled.'),
      ).toBeVisible();
      const background = await page.locator('main').evaluate((node) => getComputedStyle(node).backgroundColor);
      expect(background).not.toBe('rgba(0, 0, 0, 0)');
      expect(cssResponses).toContain(200);
    } finally {
      await page.close();
    }
  });

  test('exposes a compiler-free production handler and a prerender manifest', async ({ request }) => {
    const response = await request.get('/__health');
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual({
      ready: true,
      manifestVersion: 1,
      prerenderedPages: ['/blog/market-notes'],
      serverImportsCompiler: false,
    });
  });
});
