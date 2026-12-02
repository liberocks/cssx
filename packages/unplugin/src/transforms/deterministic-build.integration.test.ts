import { createClassNameAllocator } from '@cssxio/compiler';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import { resolveCssFileName } from '../core/options';
import { compileCssxStylesheet } from '../native/stylesheet';
import type { CssxSourceModule } from '../native/stylesheet-types';
import { transformCssxModule } from './transform';

const moduleFixtures = [
  { fileName: 'src/alert.tsx', utility: 'p-4 bg-red-500 text-white' },
  { fileName: 'src/card.tsx', utility: 'rounded-xl shadow-md hover:shadow-lg' },
] as const;

it('keeps hash names and CSS asset identity stable across roots and shuffled module traversal', async () => {
  const roots = await Promise.all([
    mkdtemp(join(tmpdir(), 'cssx-deterministic-build-a-')),
    mkdtemp(join(tmpdir(), 'cssx-deterministic-build-b-')),
  ]);
  try {
    const build = async (root: string, order: readonly (typeof moduleFixtures)[number][]) => {
      const allocator = createClassNameAllocator({ variant: 'random' });
      const modules: CssxSourceModule[] = [];
      const mappings: Record<string, string> = {};
      for (const fixture of order) {
        const id = join(root, fixture.fileName);
        const result = await transformCssxModule(
          `import { sx } from '@cssxio/cssx'; export const className = sx('${fixture.utility}');`,
          id,
          { classNameAllocator: allocator },
          undefined,
          { compileCss: false },
        );
        if (!result) {
          throw new Error(`Expected CSSX transform for ${fixture.fileName}.`);
        }
        Object.assign(mappings, result.candidates);
        Object.assign(
          mappings,
          Object.fromEntries(Object.entries(result.composites).map(([key, value]) => [key, value.join(' ')])),
        );
        modules.push({
          id,
          candidates: result.candidates,
          composites: result.composites,
          atomicClasses: result.atomicClasses,
        });
      }

      const stylesheet = await compileCssxStylesheet(modules, undefined, undefined, false, undefined, false);
      return {
        mappings: Object.fromEntries(Object.entries(mappings).sort(([left], [right]) => left.localeCompare(right))),
        css: stylesheet.css,
        asset: resolveCssFileName('assets/cssx-[hash].css', stylesheet.css),
      };
    };

    const first = await build(roots[0]!, moduleFixtures);
    const second = await build(roots[1]!, [...moduleFixtures].reverse());

    expect(second).toEqual(first);
  } finally {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  }
});

it('changes generated class mappings and the CSS asset hash when style semantics change', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cssx-deterministic-build-semantic-change-'));
  try {
    const build = async (utility: string) => {
      const result = await transformCssxModule(
        `import { sx } from '@cssxio/cssx'; export const className = sx('${utility}');`,
        join(root, 'src', 'button.tsx'),
        { classNameAllocator: createClassNameAllocator({ variant: 'random' }) },
        undefined,
        { compileCss: false },
      );
      if (!result) {
        throw new Error('Expected CSSX transform for the style fixture.');
      }
      const stylesheet = await compileCssxStylesheet(
        [
          {
            id: 'src/button.tsx',
            candidates: result.candidates,
            composites: result.composites,
            atomicClasses: result.atomicClasses,
          },
        ],
        undefined,
        undefined,
        false,
        undefined,
        false,
      );
      return {
        className: Object.keys(result.composites)[0],
        css: stylesheet.css,
        asset: resolveCssFileName('assets/cssx-[hash].css', stylesheet.css),
      };
    };

    const first = await build('p-4 bg-blue-500');
    expect(await build('p-4 bg-blue-500')).toEqual(first);
    const changed = await build('p-8 bg-blue-500');

    expect(changed.className).not.toBe(first.className);
    expect(changed.css).not.toBe(first.css);
    expect(changed.asset).not.toBe(first.asset);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
