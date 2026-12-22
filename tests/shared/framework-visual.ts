import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const hmrFixtures = {
  astro: {
    source: 'astro/src/styles.ts',
    from: 'text-slate-900',
    to: 'text-red-500',
    selector: 'main h1',
    property: 'color',
    stateful: false,
  },
  gatsby: {
    source: 'gatsby/src/pages/index.tsx',
    from: 'bg-purple-50',
    to: 'bg-red-500',
    selector: 'main',
    property: 'backgroundColor',
    stateful: true,
  },
  next: {
    source: 'next/app/page.tsx',
    from: 'bg-slate-100',
    to: 'bg-red-500',
    selector: 'main',
    parent: true,
    property: 'backgroundColor',
    stateful: false,
  },
  react: {
    source: 'react/src/App.jsx',
    from: 'bg-slate-950',
    to: 'bg-red-500',
    selector: 'main',
    property: 'backgroundColor',
    stateful: true,
  },
  vite: {
    source: 'vite/src/App.tsx',
    from: 'bg-slate-950',
    to: 'bg-red-500',
    selector: 'main',
    property: 'backgroundColor',
    stateful: true,
  },
  remix: {
    source: 'remix/app/routes/_index.tsx',
    from: 'bg-orange-50',
    to: 'bg-red-500',
    selector: 'main',
    property: 'backgroundColor',
    stateful: true,
  },
  solid: {
    source: 'solid/src/App.tsx',
    from: 'bg-slate-950',
    to: 'bg-red-500',
    selector: 'main',
    property: 'backgroundColor',
    stateful: false,
  },
  'effect-ui': {
    source: 'effect-ui/src/Counter.ts',
    from: 'bg-slate-950',
    to: 'bg-red-500',
    selector: 'main',
    property: 'backgroundColor',
    stateful: false,
  },
} as const;

/** Registers the common smoke and visual assertions for one framework fixture. */
export function frameworkVisualSuite(framework: string): void {
  const mode = process.env.CSSX_VISUAL_MODE ?? 'development';

  test.describe(`${framework} (${mode})`, () => {
    test('serves the CSSX example with an extracted stylesheet', async ({ page }) => {
      test.skip(framework === 'next', 'The dedicated Next fixture checks Next-managed CSS assets.');
      await page.goto('/');
      await expect(page.locator('body')).toBeVisible();
      await expect(page.locator('link[rel="stylesheet"][href*="cssx"]')).toHaveCount(1);

      const stylesheet = page.locator('link[rel="stylesheet"][href*="cssx"]');
      await expect(stylesheet).toHaveAttribute('href', /cssx\.css/);
      const href = await stylesheet.getAttribute('href');
      expect(href).toBeTruthy();
      const response = await page.request.get(new URL(href!, page.url()).href);
      expect(response.ok()).toBe(true);
      const css = await response.text();
      const probeSelector = framework === 'effect-ui' ? 'main' : '[data-cssx-probe]';
      const selectorsByElement = await page.locator(probeSelector).evaluateAll((elements) =>
        elements.map((element) =>
          (element.getAttribute('class') ?? '')
            .split(/\s+/)
            .filter(Boolean)
            .map((className) => `.${CSS.escape(className)}`),
        ),
      );
      const selectors = selectorsByElement.flat();
      expect(selectors.length).toBeGreaterThan(0);
      if (mode === 'development') {
        // Multi-atom utilities retain their authored class and use helper atoms for the CSS declarations.
        for (const elementSelectors of selectorsByElement) {
          expect(elementSelectors.some((selector) => css.includes(selector))).toBe(true);
        }
      } else {
        for (const selector of selectors) {
          expect(css).toContain(selector);
        }
      }

      if (process.env.CSSX_VISUAL_SCREENSHOTS !== '0') {
        await expect(page).toHaveScreenshot(`${framework}-${mode}-home.png`, { fullPage: true });
      }
    });

    test('updates CSSX styles after utility edits', async ({ page }) => {
      test.skip(framework === 'next', 'The dedicated Next fixture checks App Router style updates.');
      test.skip(mode !== 'development', 'Stylesheet HMR only runs during development.');
      const fixture = hmrFixtures[framework as keyof typeof hmrFixtures];
      if (!fixture) {
        throw new Error(`No CSSX HMR fixture is configured for ${framework}.`);
      }
      const sourcePath = resolve(import.meta.dirname, '../../examples', fixture.source);
      const source = await readFile(sourcePath, 'utf8');
      const from = source.includes(fixture.from) ? fixture.from : fixture.to;
      const to = from === fixture.from ? fixture.to : fixture.from;
      if (!source.includes(from)) {
        throw new Error(`Expected a CSSX HMR token in ${sourcePath}.`);
      }

      await page.addInitScript(() => {
        const key = '__cssxDocumentLoads';
        sessionStorage.setItem(key, String(Number(sessionStorage.getItem(key) ?? '0') + 1));
      });
      await page.goto('/');
      if (framework === 'remix') {
        await expect(page.locator('script[data-cssx-vite-hmr]')).toHaveCount(1);
        await expect
          .poll(() =>
            page.evaluate(() => {
              const bridge = (
                globalThis as typeof globalThis & {
                  readonly __cssxViteStylesheetHmr?: { readonly source?: EventSource };
                }
              ).__cssxViteStylesheetHmr;
              return bridge?.source?.readyState ?? -1;
            }),
          )
          .toBe(1);
      }
      const target = fixture.parent ? page.locator(fixture.selector).locator('..') : page.locator(fixture.selector);
      const beforeColor = await target.evaluate(
        (element, property) => getComputedStyle(element)[property as 'backgroundColor' | 'color'],
        fixture.property,
      );
      const beforeClass = await target.getAttribute('class');
      const beforeLoads = await page.evaluate(() => Number(sessionStorage.getItem('__cssxDocumentLoads')));
      const beforeRevision =
        framework === 'remix'
          ? await page.evaluate(() => {
              const bridge = (
                globalThis as typeof globalThis & {
                  readonly __cssxViteStylesheetHmr?: { readonly revision?: number };
                }
              ).__cssxViteStylesheetHmr;
              return bridge?.revision ?? -1;
            })
          : undefined;
      if (fixture.stateful) {
        await page.getByRole('button', { name: /count is 0/i }).click();
        await expect(page.getByRole('button', { name: /count is 1/i })).toBeVisible();
      }

      await writeFile(sourcePath, source.replace(from, to));
      try {
        if (beforeRevision !== undefined) {
          await expect
            .poll(() =>
              page.evaluate(() => {
                const bridge = (
                  globalThis as typeof globalThis & {
                    readonly __cssxViteStylesheetHmr?: { readonly revision?: number };
                  }
                ).__cssxViteStylesheetHmr;
                return bridge?.revision ?? -1;
              }),
            )
            .toBeGreaterThan(beforeRevision);
        }
        await expect
          .poll(() =>
            target.evaluate(
              (element, property) => getComputedStyle(element)[property as 'backgroundColor' | 'color'],
              fixture.property,
            ),
          )
          .not.toBe(beforeColor);
        if (framework !== 'astro' && framework !== 'effect-ui') {
          await expect
            .poll(() => page.evaluate(() => Number(sessionStorage.getItem('__cssxDocumentLoads'))))
            .toBe(beforeLoads);
        }
        if (fixture.stateful) {
          await expect(page.getByRole('button', { name: /count is 1/i })).toBeVisible();
        }
        if (framework === 'astro' || framework === 'effect-ui') {
          await expect(target).toHaveAttribute('class', new RegExp(`(?:^|\\s)${to}(?:\\s|$)`));
          expect(await target.getAttribute('class')).not.toBe(beforeClass);
        }
      } finally {
        await writeFile(sourcePath, source);
      }
    });
  });
}
