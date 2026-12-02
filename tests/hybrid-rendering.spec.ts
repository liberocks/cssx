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
    expect(new Set(stylesheetLinks).size).toBe(stylesheetLinks.length);
    const cssResponses = await Promise.all(stylesheetLinks.map((href) => page.request.get(href)));
    expect(cssResponses.every((response) => response.ok())).toBe(true);
    const cssText = (await Promise.all(cssResponses.map((response) => response.text()))).join('\n');
    const scrollAreaMatch = serverHtml.match(/<div\b[^>]*data-testid="custom-utility-scroll-area"[^>]*class="([^"]+)"/);
    expect(scrollAreaMatch).toBeTruthy();
    const scrollAreaClasses = scrollAreaMatch![1]!.split(/\s+/);
    expect(
      scrollAreaClasses.some((className) => cssText.includes(`.${className}::-webkit-scrollbar{display:none}`)),
    ).toBe(true);
    expect(scrollAreaClasses.some((className) => cssText.includes(`.${className}{scrollbar-width:none;`))).toBe(true);
    expect(cssText).toContain('scrollbar-color:var(--color-brand) transparent');
    const serverClassMatch = serverHtml.match(/<main\b[^>]*\bclass="([^"]+)"/);
    expect(serverClassMatch).toBeTruthy();
    for (const className of serverClassMatch![1].split(/\s+/)) expect(cssText).toContain(`.${className}`);

    const noScriptContext = await browser.newContext({ javaScriptEnabled: false });
    try {
      const noScriptPage = await noScriptContext.newPage();
      const stylesheetResponses: number[] = [];
      noScriptPage.on('response', (response) => {
        if (/\/assets\/[^/]+\.css(?:\?|$)/.test(response.url())) stylesheetResponses.push(response.status());
      });
      await noScriptPage.goto('/stocks/ACME');
      await expect(noScriptPage.getByRole('heading', { name: 'ACME stock detail' })).toBeVisible();
      await expect(noScriptPage.locator('dl dd').first()).toHaveText('$184.20');
      await expect(noScriptPage.getByTestId('custom-utility-scroll-area')).toHaveCSS('scrollbar-width', 'none');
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

  test('hydrates the CSR dashboard shell and handles client navigation without reloading', async ({ page }) => {
    const serverResponse = await page.request.get('/dashboard');
    const serverHtml = await serverResponse.text();
    expect(serverResponse.ok()).toBe(true);
    expect(serverHtml).toContain('Dashboard data loads in the browser.');
    expect(serverHtml).not.toContain('ACME position: 24 shares');

    await page.addInitScript(() => {
      const state = window as typeof window & { __cssxHydrationErrors?: string[]; __cssxDocumentLoads?: number };
      state.__cssxHydrationErrors = [];
      state.__cssxDocumentLoads = Number(sessionStorage.getItem('cssx-hybrid-document-loads') ?? '0') + 1;
      sessionStorage.setItem('cssx-hybrid-document-loads', String(state.__cssxDocumentLoads));
    });
    await page.goto('/stocks/ACME');
    await expect(page.getByRole('heading', { name: 'ACME stock detail' })).toBeVisible();
    const stockHtml = await page.request.get('/stocks/ACME').then((response) => response.text());
    const stockStyles = [...stockHtml.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]);
    const dashboardHtml = await page.request.get('/dashboard').then((response) => response.text());
    const dashboardStyles = [...dashboardHtml.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(stockStyles.length).toBeGreaterThan(1);
    expect(dashboardStyles.length).toBeGreaterThan(1);
    expect(new Set(stockStyles).size).toBe(stockStyles.length);
    expect(new Set(dashboardStyles).size).toBe(dashboardStyles.length);
    expect(stockStyles.some((href) => dashboardStyles.includes(href))).toBe(true);
    await page.getByRole('link', { name: 'Orbit detail' }).click();
    await expect(page.getByRole('heading', { name: 'ORBIT stock detail' })).toBeVisible();
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.getByTestId('csr-dashboard')).toContainText('ACME position: 24 shares');
    await expect(page.getByTestId('csr-dashboard')).toContainText('ORBIT position: 12 shares');
    await page.getByRole('link', { name: 'Markets' }).click();
    await expect(page.getByRole('heading', { name: 'ACME stock detail' })).toBeVisible();
    const documentStyles = await page
      .locator('link[rel="stylesheet"]')
      .evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
    expect(new Set(documentStyles).size).toBe(documentStyles.length);
    expect(
      await page.evaluate(() => (window as typeof window & { __cssxDocumentLoads?: number }).__cssxDocumentLoads),
    ).toBe(1);
    expect(
      await page.evaluate(() => (window as typeof window & { __cssxHydrationErrors?: string[] }).__cssxHydrationErrors),
    ).toEqual([]);
  });

  test('serves the prerendered Markdown page with JavaScript disabled and supports client navigation', async ({
    browser,
  }) => {
    const staticPage = await browser.newPage({ javaScriptEnabled: false });
    const stylesheetResponses: number[] = [];
    staticPage.on('response', (response) => {
      if (/\/assets\/[^/]+\.css(?:\?|$)/.test(response.url())) stylesheetResponses.push(response.status());
    });
    const response = await staticPage.goto(`${staticOrigin}/blog/market-notes/`);
    expect(response?.ok()).toBe(true);
    await expect(staticPage.getByRole('heading', { name: 'Market notes' })).toBeVisible();
    await expect(
      staticPage.getByText(
        'Static pages can keep useful content in the HTML response even when JavaScript is disabled.',
      ),
    ).toBeVisible();
    const background = await staticPage
      .locator('main')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).not.toBe('rgba(0, 0, 0, 0)');
    expect(stylesheetResponses).toContain(200);
    await staticPage.close();

    const page = await browser.newPage();
    await page.goto(`${staticOrigin}/blog/market-notes/`);
    await expect(page.getByTestId('blog-page')).toBeVisible();
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.getByTestId('csr-dashboard')).toContainText('ACME position: 24 shares');
    expect(new URL(page.url()).origin).toBe(staticOrigin);
    await page.close();
  });

  test('loads the lazy widget and its split CSS on a cold direct route visit', async ({ page }) => {
    const serverResponse = await page.request.get('/stocks/ACME/widget');
    const serverHtml = await serverResponse.text();
    expect(serverResponse.ok()).toBe(true);
    expect(serverHtml).toContain('Interactive quote widget loads on demand.');
    expect(serverHtml).not.toContain('Live quote widget placeholder');

    const lazyStylesheetResponses: number[] = [];
    const lazyStylesheetUrls: string[] = [];
    page.on('response', (response) => {
      if (/\/assets\/widget-entry-[^/]+\.css(?:\?|$)/.test(response.url())) {
        lazyStylesheetResponses.push(response.status());
        lazyStylesheetUrls.push(response.url());
      }
    });
    await page.goto('/stocks/ACME/widget');
    const widget = page.getByTestId('quote-widget-loaded');
    await expect(widget).toHaveText('Live quote widget placeholder');
    await expect(widget).toHaveCSS('animation-name', 'widget-ready');
    expect(lazyStylesheetResponses).toContain(200);
    expect(lazyStylesheetUrls.every((url) => new URL(url).origin === staticOrigin)).toBe(true);
  });

  test('matches full-bundle reference CSS and reports compressed route and cache costs', async ({ page, request }) => {
    const metricsResponse = await request.get('/__metrics');
    expect(metricsResponse.ok()).toBe(true);
    const metrics = await metricsResponse.json();
    const referenceStockBytes = metrics.references.auto.metrics.initialRouteTotals.brotliBytes.stock;
    // Independent stylesheet compression can outweigh the small raw-size savings on the route that uses most CSS.
    expect(metrics.chunked.initialRouteTotals.brotliBytes.stock).toBeLessThanOrEqual(
      Math.ceil(referenceStockBytes * 1.1),
    );
    expect(metrics.chunked.initialRouteTotals.brotliBytes.dashboard).toBeLessThan(referenceStockBytes);
    expect(metrics.chunked.initialRouteTotals.brotliBytes.marketNotes).toBeLessThan(referenceStockBytes);
    expect(metrics.chunked.cachedAllRoutes.brotliBytes).toBeGreaterThan(0);
    expect(metrics.chunked.lazyStylesheets.length).toBeGreaterThan(0);
    expect(metrics.chunked.routes.stock).not.toContain(metrics.chunked.lazyStylesheets[0]);
    expect(metrics.chunked.cachedIncludingLazyWidget.brotliBytes).toBeGreaterThan(
      metrics.chunked.cachedAllRoutes.brotliBytes,
    );
    expect(metrics.references.auto.metrics.cachedAllRoutes.brotliBytes).toBeGreaterThan(0);

    for (const route of ['/stocks/ACME', '/dashboard']) {
      const styleSnapshot = async (url: string) => {
        const response = await page.goto(url);
        expect(response?.status()).toBe(200);
        return page.locator('main').evaluate((main) => {
          const heading = main.querySelector('h1');
          const link = main.querySelector('nav a');
          const panel = main.querySelector('section, article');
          if (!heading || !link || !panel) throw new Error('The route is missing a parity fixture element.');
          const read = (element: Element) => {
            const style = getComputedStyle(element);
            return {
              color: style.color,
              backgroundColor: style.backgroundColor,
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              letterSpacing: style.letterSpacing,
              display: style.display,
              gap: style.gap,
              padding: style.padding,
              borderRadius: style.borderRadius,
            };
          };
          return { main: read(main), heading: read(heading), link: read(link), panel: read(panel) };
        });
      };
      const optimized = await styleSnapshot(route);
      for (const mode of ['auto', 'atomic', 'composite']) {
        expect(await styleSnapshot(`${route}?cssxReference=${mode}`)).toEqual(optimized);
      }
    }
  });

  test('serving process reports the manifest and runs without the compiler', async ({ request }) => {
    const response = await request.get('/__health');
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual({
      ready: true,
      manifestVersion: 2,
      chunkManifestFormatVersion: 1,
      serverImportsCompiler: false,
    });
  });

  test('rejects inherited reference renderer names', async ({ page }) => {
    const response = await page.request.get('/stocks/ACME?cssxReference=toString');
    expect(response.status()).toBe(400);
    expect(await response.text()).toBe('Unknown CSSX reference mode: toString');
  });
});
