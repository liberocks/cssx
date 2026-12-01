import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { createUtilityParityFixture } from '../../benchmarks/scripts/parity-fixture.mjs';
import { migrateSource } from '../../packages/formatter/src/migrate';
import { shadcnTheme, shadcnUtilityFixtures } from './shadcn-reference';

test('migrated shadcn Button utility branches keep Tailwind browser parity', async ({ page }) => {
  const source = await readFile(
    new URL('../../packages/formatter/tests/fixtures/shadcn-button.before.tsx', import.meta.url),
    'utf8',
  );
  const migrated = migrateSource(source, { filename: 'shadcn-button.tsx' });
  expect(migrated.changed).toBe(true);
  expect(migrated.diagnostics).toEqual([]);
  expect(migrated.code).toContain('cssxMigrate.variants({ base:');
  expect(migrated.code).toContain('cssxMigrate.props(buttonVariants({');

  const groups = [shadcnUtilityFixtures.button[0], shadcnUtilityFixtures.button[1], 'h-9 px-4 py-2'];
  const candidates = [...new Set(groups.flatMap((group) => group.split(/\s+/)))];
  const fixture = await createUtilityParityFixture(candidates, shadcnTheme);
  const classesFor = (engine: 'cssx' | 'tailwind') =>
    groups
      .flatMap((group) => group.split(/\s+/))
      .map((candidate) => (engine === 'cssx' ? fixture.cssx.classNames[candidate] : candidate))
      .join(' ');
  await page.setContent(
    `<style>${fixture.cssx.css}</style><style>${fixture.tailwind.css}</style>
    <button id="cssx" type="button" disabled data-testid="migrated-button" class="${classesFor('cssx')}">Save changes</button>
    <button id="tailwind" type="button" disabled class="${classesFor('tailwind')}">Save changes</button>`,
  );

  const migratedButton = page.locator('#cssx');
  const tailwindButton = page.locator('#tailwind');
  await expect(migratedButton).toBeDisabled();
  await expect(migratedButton).toHaveAttribute('data-testid', 'migrated-button');
  for (const property of [
    'display',
    'background-color',
    'color',
    'border-radius',
    'padding',
    'box-shadow',
    'opacity',
  ]) {
    await expect(migratedButton).toHaveCSS(
      property,
      await tailwindButton.evaluate(
        (element, propertyName) => getComputedStyle(element).getPropertyValue(propertyName),
        property,
      ),
    );
  }
});
