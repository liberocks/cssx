import { expect, test } from '@playwright/test';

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
});
