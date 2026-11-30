import { expect, test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createParityFixture } from '../benchmarks/scripts/parity-fixture.mjs';

const comparedProperties = [
  'width',
  'display',
  'align-items',
  'justify-content',
  'gap',
  'border-radius',
  'background-color',
  'padding-left',
  'padding-right',
  'padding-top',
  'padding-bottom',
  'font-size',
  'line-height',
  'font-weight',
  'color',
  'box-shadow',
  'opacity',
];

test('CSSX and Tailwind smoke cards have matching computed styles before benchmarking', async ({ page }) => {
  const fixture = await createParityFixture();
  await page.setContent(`
    <style>${fixture.cssx.css}</style>
    <style>${fixture.tailwind.css}</style>
    <div id="cssx-card" class="${fixture.cssx.className}">CSSX parity card</div>
    <div id="tailwind-card" class="${fixture.tailwind.className}">Tailwind parity card</div>
  `);

  const readStyles = (selector: string) =>
    page.locator(selector).evaluate((element, properties) => {
      const styles = getComputedStyle(element);
      return Object.fromEntries(properties.map((property) => [property, styles.getPropertyValue(property)]));
    }, comparedProperties);

  const cssxInitialStyles = await readStyles('#cssx-card');
  const tailwindInitialStyles = await readStyles('#tailwind-card');
  expect(cssxInitialStyles).toEqual(tailwindInitialStyles);
  expect(cssxInitialStyles.width).toBe('160px');
  expect(cssxInitialStyles.opacity).toBe('0.5');

  await page.locator('#cssx-card').hover();
  const cssxHoveredStyles = await readStyles('#cssx-card');
  await page.locator('#tailwind-card').hover();
  const tailwindHoveredStyles = await readStyles('#tailwind-card');
  expect(cssxHoveredStyles).toEqual(tailwindHoveredStyles);
  expect(cssxHoveredStyles.opacity).toBe('1');

  const browser = page.context().browser();
  if (!browser) {
    throw new Error('The benchmark parity test requires a Playwright browser.');
  }
  const parityPath = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/roadmap/benchmark-parity.json');
  await mkdir(dirname(parityPath), { recursive: true });
  await writeFile(
    parityPath,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        status: 'passed',
        fixture: 'small canonical CSSX and Tailwind cards',
        comparedProperties,
        hoverProperty: 'opacity',
        browser: { name: browser.browserType().name(), version: browser.version() },
        completedAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
  );
});
