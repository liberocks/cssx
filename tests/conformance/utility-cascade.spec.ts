import { expect, test } from '@playwright/test';

import { createUtilityParityFixture } from '../../benchmarks/scripts/parity-fixture.mjs';
import {
  compileStyleMaps,
  compileStyleRecords,
  compileUtilities,
  createSelectorAliases,
  serializeCss,
} from '../../packages/compiler/src/index';
import { props } from '../../packages/cssx/src/props';

const candidates = [
  'w-full',
  'max-w-sm',
  'rounded-xl',
  'bg-white',
  'p-4',
  'sm:p-6',
  'text-slate-700',
  'dark:bg-slate-900',
  'dark:text-slate-100',
  'hover:opacity-50',
  'focus:bg-blue-100',
  'group-hover:text-blue-600',
  'peer-checked:font-semibold',
  'aria-expanded:bg-green-100',
  'data-[state=open]:underline',
  'has-checked:opacity-75',
];

const comparedProperties = [
  'width',
  'max-width',
  'border-radius',
  'background-color',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'color',
  'opacity',
  'font-weight',
  'text-decoration-line',
];

function expectComputedStylesToMatch(cssxStyles: Record<string, string>, tailwindStyles: Record<string, string>) {
  for (const property of comparedProperties) {
    if (property === 'background-color' || property === 'color') {
      const cssxChannels = cssxStyles[property]?.match(/^rgba?\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
      const tailwindChannels = tailwindStyles[property]?.match(/^rgba?\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
      expect(cssxChannels, `${property} should be a normalized CSS color`).not.toBeNull();
      expect(tailwindChannels, `${property} should be a normalized CSS color`).not.toBeNull();

      // Tailwind emits OKLCH palette tokens; CSSX may emit 8-bit fallback colors.
      for (let index = 1; index <= 3; index++) {
        expect(Math.abs(Number(cssxChannels?.[index]) - Number(tailwindChannels?.[index]))).toBeLessThanOrEqual(1);
      }
      expect(cssxChannels?.[4]).toBe(tailwindChannels?.[4]);
      continue;
    }
    expect(cssxStyles[property], property).toBe(tailwindStyles[property]);
  }
}

test('matches Tailwind across responsive, color-scheme, focus, and relationship states', async ({ page }) => {
  const fixture = await createUtilityParityFixture(candidates);
  const matchingMarkup = (prefix: string, className: string) => `
    <div id="${prefix}-group" class="group">
      <input type="checkbox" class="peer" checked style="display:none" />
      <div id="${prefix}-target" class="target ${className}" tabindex="0" role="button" aria-expanded="false" data-state="closed">
        <input type="checkbox" checked style="display:none" />
      </div>
    </div>
    <div id="${prefix}-unmatched" class="target ${className}" tabindex="0" role="button" aria-expanded="false" data-state="closed"></div>
  `;
  await page.setContent(`
    <style>html,body{margin:0}.target{display:block}</style>
    <style>${fixture.cssx.css}</style>
    <style>${fixture.tailwind.css}</style>
    <main style="width:100%">
      ${matchingMarkup('cssx', fixture.cssx.className)}
      ${matchingMarkup('tailwind', fixture.tailwind.className)}
    </main>
  `);

  const readStyles = (selector: string) =>
    page.locator(selector).evaluate((element, properties) => {
      const styles = getComputedStyle(element);
      const colorProperties = new Set(['background-color', 'color']);
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('A 2D canvas context is required to compare computed colors.');
      }

      return Object.fromEntries(
        properties.map((property) => {
          const value = styles.getPropertyValue(property);
          if (!colorProperties.has(property)) {
            return [property, value];
          }

          context.clearRect(0, 0, 1, 1);
          context.fillStyle = value;
          context.fillRect(0, 0, 1, 1);
          const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
          return [property, `rgba(${red}, ${green}, ${blue}, ${alpha / 255})`];
        }),
      );
    }, comparedProperties);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: 'light' });
  const cssxMobile = await readStyles('#cssx-target');
  const tailwindMobile = await readStyles('#tailwind-target');
  expectComputedStylesToMatch(cssxMobile, tailwindMobile);
  expect(cssxMobile['padding-left']).toBe('16px');
  expect(cssxMobile.opacity).toBe('0.75');
  expect(cssxMobile['font-weight']).toBe('600');

  const cssxUnmatched = await readStyles('#cssx-unmatched');
  const tailwindUnmatched = await readStyles('#tailwind-unmatched');
  expectComputedStylesToMatch(cssxUnmatched, tailwindUnmatched);
  expect(cssxUnmatched.opacity).toBe('1');
  expect(cssxUnmatched['font-weight']).not.toBe('600');

  await page.setViewportSize({ width: 1024, height: 768 });
  expectComputedStylesToMatch(await readStyles('#cssx-target'), await readStyles('#tailwind-target'));
  expect((await readStyles('#cssx-target'))['padding-left']).toBe('24px');

  await page.emulateMedia({ colorScheme: 'dark' });
  const cssxDark = await readStyles('#cssx-target');
  const tailwindDark = await readStyles('#tailwind-target');
  expectComputedStylesToMatch(cssxDark, tailwindDark);
  expect(cssxDark['background-color']).not.toBe(cssxMobile['background-color']);

  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('#cssx-unmatched').hover();
  const cssxHovered = await readStyles('#cssx-unmatched');
  await page.locator('#tailwind-unmatched').hover();
  const tailwindHovered = await readStyles('#tailwind-unmatched');
  expectComputedStylesToMatch(cssxHovered, tailwindHovered);
  expect(cssxHovered.opacity).toBe('0.5');

  await page.mouse.move(1400, 1050);
  const cssxAfterHover = await readStyles('#cssx-unmatched');
  const tailwindAfterHover = await readStyles('#tailwind-unmatched');
  expectComputedStylesToMatch(cssxAfterHover, tailwindAfterHover);
  expect(cssxAfterHover.opacity).toBe('1');

  await page.locator('#cssx-target').focus();
  const cssxFocused = await readStyles('#cssx-target');
  await page.locator('#tailwind-target').focus();
  const tailwindFocused = await readStyles('#tailwind-target');
  expectComputedStylesToMatch(cssxFocused, tailwindFocused);
  expect(cssxFocused['background-color']).not.toBe(cssxMobile['background-color']);

  await page.locator('#cssx-target').evaluate((element) => (element as HTMLElement).blur());
  await page.locator('#tailwind-target').evaluate((element) => (element as HTMLElement).blur());
  await page.locator('#cssx-target').evaluate((element) => {
    element.setAttribute('aria-expanded', 'true');
    element.setAttribute('data-state', 'open');
  });
  await page.locator('#tailwind-target').evaluate((element) => {
    element.setAttribute('aria-expanded', 'true');
    element.setAttribute('data-state', 'open');
  });
  const cssxOpen = await readStyles('#cssx-target');
  const tailwindOpen = await readStyles('#tailwind-target');
  expectComputedStylesToMatch(cssxOpen, tailwindOpen);
  expect(cssxOpen['text-decoration-line']).toContain('underline');
  expect(cssxOpen['background-color']).not.toBe(cssxMobile['background-color']);
});

test('preserves CSSX input-order composition where a Tailwind class string follows stylesheet order', async ({
  page,
}) => {
  const fixture = await createUtilityParityFixture(['p-4', 'px-2', 'text-slate-700']);
  const records = compileStyleRecords({ padding: 'p-4 text-slate-700', horizontal: 'px-2' });
  const padding = records.styles.padding;
  const horizontal = records.styles.horizontal;
  if (!padding || !horizontal) {
    throw new Error('Expected padding and horizontal compiled styles.');
  }
  const compiledCssx = await compileUtilities(
    Object.keys(records.classes),
    (candidate) => records.classes[candidate] ?? candidate,
    '',
    createSelectorAliases(records.composites),
    new Set(Object.values(records.composites).flat()),
  );
  const cssxForward = props(padding, horizontal).className;
  const chooseStyle = (useHorizontal: boolean) => (useHorizontal ? horizontal : padding);
  const cssxRuntimeSelected = props(padding, chooseStyle(true)).className;
  const cssxReverse = props(horizontal, padding).className;
  await page.setContent(`
    <style>${compiledCssx.css}</style>
    <style>${fixture.tailwind.css}</style>
    <div id="cssx-forward" class="${cssxForward}"></div>
    <div id="cssx-runtime-selected" class="${cssxRuntimeSelected}"></div>
    <div id="cssx-reverse" class="${cssxReverse}"></div>
    <div id="tailwind-forward" class="px-2 p-4 text-slate-700"></div>
    <div id="tailwind-reverse" class="p-4 px-2 text-slate-700"></div>
  `);

  const readPadding = (selector: string) =>
    page.locator(selector).evaluate((element) => {
      const styles = getComputedStyle(element);
      return ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'].map((property) =>
        styles.getPropertyValue(property),
      );
    });

  const cssxForwardPadding = await readPadding('#cssx-forward');
  const tailwindForwardPadding = await readPadding('#tailwind-forward');
  const cssxRuntimeSelectedPadding = await readPadding('#cssx-runtime-selected');
  expect(cssxForwardPadding).toEqual(tailwindForwardPadding);
  expect(cssxForwardPadding).toEqual(['16px', '8px', '16px', '8px']);
  expect(cssxRuntimeSelectedPadding).toEqual(cssxForwardPadding);
  expect(await readPadding('#cssx-reverse')).toEqual(['16px', '16px', '16px', '16px']);
  expect(await readPadding('#tailwind-reverse')).toEqual(tailwindForwardPadding);
});

test('adaptive shared fragments match atomic and complete-composite references in Chromium', async ({ page }) => {
  const shared =
    'flex items-center justify-center bg-red-500 text-slate-700 hover:bg-blue-500 focus:bg-green-500 dark:text-white sm:text-lg group-hover:underline';
  const styleMaps = {
    routeA: {
      first: `${shared} p-4 px-2`,
      repeated: `${shared} p-4 px-2`,
      reverse: `${shared} px-2 p-4`,
      override: `${shared} p-4 px-2 p-6`,
    },
    routeB: {
      crossRoute: `${shared} p-4 px-2`,
    },
  };
  const modes = [
    { name: 'adaptive', budget: 'auto' as const, prefix: 'opt-adaptive-' },
    { name: 'composite', budget: 0, prefix: 'opt-composite-' },
    { name: 'atomic', budget: 100, prefix: 'opt-atomic-' },
  ];
  const outputs = await Promise.all(
    modes.map(async (mode) => ({
      ...mode,
      result: await compileStyleMaps(styleMaps, {
        className: { variant: 'serial', prefix: mode.prefix, suffix: '-x' },
        reusabilityBudget: mode.budget,
      }),
    })),
  );
  const readStyles = (selector: string) =>
    page.locator(selector).evaluate((element) => {
      const styles = getComputedStyle(element);
      return Object.fromEntries(
        [
          'display',
          'padding-top',
          'padding-right',
          'padding-bottom',
          'padding-left',
          'background-color',
          'color',
          'font-size',
          'text-decoration-line',
        ].map((property) => [property, styles.getPropertyValue(property)]),
      );
    });
  const modeSnapshots = [];
  for (const { result } of outputs) {
    const styles = result.styleMaps.routeA!.classNames;
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setContent(`
      <style>html,body{margin:0}</style>
      <style>${serializeCss(result.rules)}</style>
      <div class="group">
        <div id="first" tabindex="0" class="${styles.first}"></div>
        <div id="reverse" tabindex="0" class="${styles.reverse}"></div>
        <div id="override" tabindex="0" class="${styles.override}"></div>
      </div>
    `);

    const initial = {
      first: await readStyles('#first'),
      reverse: await readStyles('#reverse'),
      override: await readStyles('#override'),
    };
    expect(initial.first).toMatchObject({
      'padding-top': '16px',
      'padding-right': '8px',
      'padding-bottom': '16px',
      'padding-left': '8px',
    });
    expect(initial.reverse).toMatchObject({
      'padding-top': '16px',
      'padding-right': '16px',
      'padding-bottom': '16px',
      'padding-left': '16px',
    });
    expect(initial.override).toMatchObject({
      'padding-top': '24px',
      'padding-right': '24px',
      'padding-bottom': '24px',
      'padding-left': '24px',
    });

    await page.locator('#first').hover();
    const hovered = await readStyles('#first');
    expect(hovered['background-color']).not.toBe(initial.first['background-color']);
    await page.mouse.move(1000, 900);
    await page.locator('#first').focus();
    const focused = await readStyles('#first');
    expect(focused['background-color']).not.toBe(hovered['background-color']);
    await page.mouse.move(1000, 900);
    await page.locator('.group').hover();
    const groupHovered = await readStyles('#first');
    expect(groupHovered['text-decoration-line']).toContain('underline');
    await page.mouse.move(1000, 900);
    await page.emulateMedia({ colorScheme: 'dark' });
    const dark = await readStyles('#first');
    expect(dark.color).toBe('rgb(255, 255, 255)');
    await page.setViewportSize({ width: 1024, height: 768 });
    const responsive = await readStyles('#first');
    expect(responsive['font-size']).toBe('18px');
    modeSnapshots.push({ initial, hovered, focused, groupHovered, dark, responsive });
  }

  expect(modeSnapshots[1]).toEqual(modeSnapshots[0]);
  expect(modeSnapshots[2]).toEqual(modeSnapshots[0]);
});
