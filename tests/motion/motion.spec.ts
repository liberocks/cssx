import { expect, test } from '@playwright/test';

import { compileStyleMap, compileUtilities, serializeCss } from '../../packages/compiler/src/index';
import { props, variants } from '../../packages/cssx/src/index';
import type { VariantRecipeDefinition } from '../../packages/cssx/src/types';

type ButtonRecipeAxes = {
  readonly intent: { readonly outline: string };
  readonly disabled: { readonly true: string; readonly false: null };
};

/** Creates deterministic class names for browser motion fixtures. */
function className(candidate: string): string {
  let hash = 5381;
  for (const character of candidate) {
    hash = (hash * 33) ^ character.charCodeAt(0);
  }
  return `m${(hash >>> 0).toString(36)}`;
}

test.describe('CSSX native motion', () => {
  test('matches static styles with a dynamically selected typed recipe', async ({ page }) => {
    const compiled = await compileStyleMap({
      base: 'inline-flex rounded-md px-4 py-2 bg-white text-slate-900',
      outline: 'border border-slate-300 bg-white',
      disabled: 'opacity-50 pointer-events-none',
      outlineDisabled: 'border-2 ring-2',
    });
    const button = variants({
      base: compiled.styles.base,
      variants: {
        intent: { outline: compiled.styles.outline },
        disabled: { true: compiled.styles.disabled, false: null },
      },
      defaultVariants: { intent: 'outline', disabled: false },
      compoundVariants: [{ intent: 'outline', disabled: true, class: compiled.styles.outlineDisabled }],
    } as unknown as VariantRecipeDefinition<ButtonRecipeAxes>);
    const staticClassName = props(
      compiled.styles.base,
      compiled.styles.outline,
      compiled.styles.disabled,
      compiled.styles.outlineDisabled,
      'app-button',
    ).className;

    await page.setContent(`
      <style>${serializeCss(compiled.rules)}</style>
      <style>.app-button { border-radius: 0; }</style>
      <button id="static" disabled class="${staticClassName}">Static selection</button>
      <button id="runtime" data-intent="outline" disabled class="pending">Runtime selection</button>
    `);

    const selection = await page.locator('#runtime').evaluate((element) => ({
      intent: (element as HTMLElement).dataset.intent as 'outline',
      disabled: (element as HTMLButtonElement).disabled,
      className: 'app-button',
    }));
    const runtimeClassName = props(button(selection)).className;
    await page
      .locator('#runtime')
      .evaluate((element, className) => element.setAttribute('class', className), runtimeClassName);
    const readStyles = async (selector: string) =>
      page.locator(selector).evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          display: style.display,
          borderTopWidth: style.borderTopWidth,
          paddingLeft: style.paddingLeft,
          opacity: style.opacity,
          backgroundColor: style.backgroundColor,
          borderRadius: style.borderRadius,
        };
      });

    expect(runtimeClassName).toBe(staticClassName);
    await expect.poll(() => readStyles('#runtime')).toEqual(await readStyles('#static'));
  });

  test('matches custom open state, built-in state, direction, dark, group, and peer selectors', async ({ page }) => {
    const candidates = [
      'data-open:text-red-500',
      'data-closed:text-blue-500',
      'disabled:text-gray-500',
      'focus:text-green-500',
      'dark:text-purple-500',
      'rtl:text-orange-500',
      'group-data-open:text-pink-500',
      'peer-data-open:text-yellow-500',
    ];
    const theme = `
      @custom-variant data-open (&:where([data-state="open"]));
      @custom-variant data-closed (&:where([data-state="closed"]));
    `;
    const compilation = await compileUtilities(candidates, className, theme, {}, undefined, { darkMode: 'class' });
    const classFor = (candidate: string): string => compilation.classes[candidate]!;
    await page.setContent(`
      <style>${compilation.css}</style>
      <main class="dark">
        <div id="open" data-state="open" class="${classFor('data-open:text-red-500')} ${classFor('data-closed:text-blue-500')}">Open</div>
        <div id="closed" data-state="closed" class="${classFor('data-open:text-red-500')} ${classFor('data-closed:text-blue-500')}">Closed</div>
        <button id="disabled" disabled class="${classFor('disabled:text-gray-500')}">Disabled</button>
        <button id="enabled" class="${classFor('disabled:text-gray-500')}">Enabled</button>
        <button id="focus" class="${classFor('focus:text-green-500')}">Focus</button>
        <button id="unfocused" class="${classFor('focus:text-green-500')}">Unfocused</button>
        <div id="dark" class="${classFor('dark:text-purple-500')}">Dark</div>
        <div id="rtl" dir="rtl" class="${classFor('rtl:text-orange-500')}">RTL</div>
        <div class="group" data-state="open"><span id="group-target" class="${classFor('group-data-open:text-pink-500')}">Group</span></div>
        <div class="peer" data-state="open"></div><span id="peer-target" class="${classFor('peer-data-open:text-yellow-500')}">Peer</span>
      </main>
    `);

    const initialOpenColor = await page.locator('#open').evaluate((element) => getComputedStyle(element).color);
    const initialClosedColor = await page.locator('#closed').evaluate((element) => getComputedStyle(element).color);
    expect(initialOpenColor).not.toBe(initialClosedColor);
    await page.locator('#open').evaluate((element) => element.setAttribute('data-state', 'closed'));
    await page.locator('#closed').evaluate((element) => element.setAttribute('data-state', 'open'));
    await expect
      .poll(() => page.locator('#open').evaluate((element) => getComputedStyle(element).color))
      .toBe(initialClosedColor);
    await expect
      .poll(() => page.locator('#closed').evaluate((element) => getComputedStyle(element).color))
      .toBe(initialOpenColor);

    const disabledColor = await page.locator('#disabled').evaluate((element) => getComputedStyle(element).color);
    const enabledColor = await page.locator('#enabled').evaluate((element) => getComputedStyle(element).color);
    expect(disabledColor).not.toBe(enabledColor);
    await page.locator('#focus').focus();
    const focusColor = await page.locator('#focus').evaluate((element) => getComputedStyle(element).color);
    const unfocusedColor = await page.locator('#unfocused').evaluate((element) => getComputedStyle(element).color);
    expect(focusColor).not.toBe(unfocusedColor);

    const darkColor = await page.locator('#dark').evaluate((element) => getComputedStyle(element).color);
    await page.locator('main').evaluate((element) => element.classList.remove('dark'));
    await expect
      .poll(() => page.locator('#dark').evaluate((element) => getComputedStyle(element).color))
      .not.toBe(darkColor);

    const rtlColor = await page.locator('#rtl').evaluate((element) => getComputedStyle(element).color);
    await page.locator('#rtl').evaluate((element) => element.removeAttribute('dir'));
    await expect
      .poll(() => page.locator('#rtl').evaluate((element) => getComputedStyle(element).color))
      .not.toBe(rtlColor);

    const groupTarget = page.locator('#group-target');
    const openGroupColor = await groupTarget.evaluate((element) => getComputedStyle(element).color);
    await page.locator('.group').evaluate((element) => element.setAttribute('data-state', 'closed'));
    await expect
      .poll(() => groupTarget.evaluate((element) => getComputedStyle(element).color))
      .not.toBe(openGroupColor);

    const peerTarget = page.locator('#peer-target');
    const openPeerColor = await peerTarget.evaluate((element) => getComputedStyle(element).color);
    await page.locator('.peer').evaluate((element) => element.setAttribute('data-state', 'closed'));
    await expect.poll(() => peerTarget.evaluate((element) => getComputedStyle(element).color)).not.toBe(openPeerColor);
  });

  test('composes custom selectors with container query conditions', async ({ page }) => {
    const candidate = '[@container sidebar (width >= 20rem)]:data-open:text-red-500';
    const theme = '@custom-variant data-open (&:where([data-state="open"]));';
    const compilation = await compileUtilities([candidate], className, theme);
    const selector = compilation.classes[candidate]!;
    await page.setContent(`
      <style>${compilation.css}</style>
      <div id="container" style="container: sidebar / inline-size; width: 400px">
        <div id="target" data-state="open" class="${selector}">Target</div>
      </div>
    `);

    const openColor = await page.locator('#target').evaluate((element) => getComputedStyle(element).color);
    await page.locator('#target').evaluate((element) => element.setAttribute('data-state', 'closed'));
    await expect
      .poll(() => page.locator('#target').evaluate((element) => getComputedStyle(element).color))
      .not.toBe(openColor);
    await page.locator('#target').evaluate((element) => element.setAttribute('data-state', 'open'));
    await page.locator('#container').evaluate((element) => ((element as HTMLElement).style.width = '200px'));
    await expect
      .poll(() => page.locator('#target').evaluate((element) => getComputedStyle(element).color))
      .not.toBe(openColor);
  });

  test('preserves custom selector specificity and permits explicit low-specificity selectors', async ({ page }) => {
    const candidates = ['low-specificity:text-red-500', 'high-specificity:text-blue-500'];
    const theme = `
      @custom-variant low-specificity (&:where([data-state="open"]));
      @custom-variant high-specificity (&[data-state="open"]);
    `;
    const compilation = await compileUtilities(candidates, className, theme);
    await page.setContent(`
      <style>${compilation.css}</style>
      <style>.override { color: rgb(1, 2, 3); }</style>
      <div id="low" data-state="open" class="${compilation.classes['low-specificity:text-red-500']} override">Low</div>
      <div id="high" data-state="open" class="${compilation.classes['high-specificity:text-blue-500']} override">High</div>
    `);

    await expect
      .poll(() => page.locator('#low').evaluate((element) => getComputedStyle(element).color))
      .toBe('rgb(1, 2, 3)');
    const highColor = await page.locator('#high').evaluate((element) => getComputedStyle(element).color);
    expect(highColor).not.toBe('rgb(1, 2, 3)');
  });

  test('runs a referenced keyframe animation without a motion runtime', async ({ page }) => {
    const compilation = await compileUtilities(['animate-fade-in'], className);
    await page.setContent(
      `<style>${compilation.css}</style><div id="target" class="${compilation.classes['animate-fade-in']}">Visible</div>`,
    );

    await expect
      .poll(() => page.locator('#target').evaluate((element) => getComputedStyle(element).animationName))
      .toBe('fade-in');
    await expect.poll(() => page.locator('#target').evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
  });

  test('honors the reduced-motion environment variant', async ({ page }) => {
    const compilation = await compileUtilities(
      ['transition-opacity', 'duration-slow', 'motion-reduce:duration-instant'],
      className,
    );
    const classes = Object.values(compilation.classes).join(' ');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setContent(`<style>${compilation.css}</style><div id="target" class="${classes}">Reduced</div>`);

    await expect
      .poll(() => page.locator('#target').evaluate((element) => getComputedStyle(element).transitionDuration))
      .toBe('0s');
  });

  test('keeps timeline enhancements static when unsupported', async ({ page }) => {
    const compilation = await compileUtilities(
      ['animation-name-fade-in', 'animation-timeline-view-block', 'animation-range-entry'],
      className,
    );
    const classes = Object.values(compilation.classes).join(' ');
    await page.setContent(`<style>${compilation.css}</style><div id="target" class="${classes}">Timeline</div>`);

    await expect
      .poll(() => page.locator('#target').evaluate((element) => getComputedStyle(element).animationName))
      .toBe('fade-in');
    expect(compilation.css).toContain('@supports (animation-timeline: scroll())');
    expect(compilation.css).toContain('@supports (animation-range: normal)');
  });

  test('styles an externally initiated View Transition snapshot', async ({ page }) => {
    const compilation = await compileUtilities(['view-transition-name-[hero]', 'vt-old-[hero]:opacity-0'], className);
    await page.setContent(
      `<style>${compilation.css}</style><div id="target" class="${compilation.classes['view-transition-name-[hero]']}">Before</div>`,
    );
    const supported = await page.evaluate(() => typeof document.startViewTransition === 'function');
    test.skip(!supported, 'View Transitions are not available in this browser.');

    const opacity = await page.evaluate(async (pseudoClass) => {
      document.documentElement.className = pseudoClass;
      const target = document.querySelector('#target');
      const transition = document.startViewTransition(() => {
        if (target) target.textContent = 'After';
      });
      await transition.ready;
      const value = getComputedStyle(document.documentElement, '::view-transition-old(hero)').opacity;
      await transition.finished;
      return value;
    }, compilation.classes['vt-old-[hero]:opacity-0'] ?? '');
    expect(opacity).toBe('0');
  });
});
