import { expect, test } from '@playwright/test';

import { createClassNameAllocator, compileStyleRecords } from '../../packages/compiler/src/index';
import { compileCssxStylesheet } from '../../packages/unplugin/src/native/stylesheet';
import { resolveCssFileName } from '../../packages/unplugin/src/transforms/resolve-css-file-name';

async function buildPage(utility: string) {
  const records = compileStyleRecords(
    { root: utility },
    { classNameAllocator: createClassNameAllocator({ variant: 'random' }) },
  );
  const className = records.classNames.root;
  if (!className) {
    throw new Error(`Expected a generated composite class for "${utility}".`);
  }
  const stylesheet = await compileCssxStylesheet(
    [
      {
        id: 'src/page.tsx',
        candidates: records.classes,
        composites: records.composites,
        atomicClasses: Object.values(records.classes),
      },
    ],
    undefined,
    undefined,
    false,
    undefined,
    false,
  );
  return {
    className,
    css: stylesheet.css,
    asset: `/${resolveCssFileName('assets/cssx-[hash].css', stylesheet.css)}`,
  };
}

test('old SSR markup keeps loading its immutable CSS asset while a new build rolls out', async ({ page }) => {
  const oldBuild = await buildPage('p-4 bg-red-500');
  const oldClientBuild = await buildPage('p-4 bg-red-500');
  const newBuild = await buildPage('p-8 bg-blue-500');
  expect(oldClientBuild.className).toBe(oldBuild.className);
  expect(newBuild.asset).not.toBe(oldBuild.asset);

  const assets = new Map([
    [oldBuild.asset, oldBuild.css],
    [newBuild.asset, newBuild.css],
  ]);
  await page.route('http://cssx-rollout.test/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const build = pathname === '/old' ? oldBuild : pathname === '/new' ? newBuild : undefined;
    if (build) {
      await route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><html><head><link rel="stylesheet" href="${build.asset}"></head><body><main id="target" class="${build.className}"></main></body></html>`,
      });
      return;
    }
    const css = assets.get(pathname);
    await route.fulfill(
      css === undefined
        ? { status: 404, body: 'Asset not retained' }
        : { status: 200, contentType: 'text/css', body: css },
    );
  });

  const readBackgroundColor = () =>
    page.locator('#target').evaluate((element) => {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('A 2D canvas context is required to normalize the computed color.');
      }
      context.fillStyle = getComputedStyle(element).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
      return `rgb(${red}, ${green}, ${blue})`;
    });

  const oldAssetResponse = page.waitForResponse((response) => new URL(response.url()).pathname === oldBuild.asset);
  await page.goto('http://cssx-rollout.test/old');
  const oldResponse = await oldAssetResponse;
  expect(oldResponse.ok()).toBe(true);
  expect(await oldResponse.text()).toBe(oldBuild.css);
  const oldBackgroundColor = await readBackgroundColor();
  expect(oldBackgroundColor).not.toBe('rgb(0, 0, 0)');
  await expect(page.locator('#target')).toHaveCSS('padding-top', '16px');

  const newAssetResponse = page.waitForResponse((response) => new URL(response.url()).pathname === newBuild.asset);
  await page.goto('http://cssx-rollout.test/new');
  const newResponse = await newAssetResponse;
  expect(newResponse.ok()).toBe(true);
  expect(await newResponse.text()).toBe(newBuild.css);
  expect(await readBackgroundColor()).not.toBe(oldBackgroundColor);
  await expect(page.locator('#target')).toHaveCSS('padding-top', '32px');
});
