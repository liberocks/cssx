import { expect, it } from 'vitest';

import { createCssSourceMap } from './create-css-source-map';

it('sorts source names and maps only utility entries with known origins', () => {
  expect(createCssSourceMap('', [{ candidate: 'missing', css: '.missing{}' }], new Map())).toBeUndefined();

  const map = createCssSourceMap(
    '.reset{}\n',
    [
      { candidate: 'first', css: '.first{}' },
      { candidate: 'missing', css: '.missing{}' },
      { candidate: 'second', css: '.second{}' },
    ],
    new Map([
      ['first', { id: '/z.ts', line: 2, column: 4 }],
      ['second', { id: '/a.ts', line: 5, column: 1 }],
    ]),
  );

  expect(map).toMatchObject({ version: 3, sources: ['<external>/a.ts', '<external>/z.ts'], names: [] });
  expect(map?.mappings).not.toBe('');
});

it('maps a shared generated fragment to every contributing origin without absolute paths', () => {
  const map = createCssSourceMap(
    '',
    [{ candidate: 'p-4', css: '.shared{padding:1rem}' }],
    new Map([
      [
        'p-4',
        [
          { id: `${process.cwd()}/src/first.tsx`, line: 3, column: 8 },
          { id: `${process.cwd()}/packages/ui/card.tsx`, line: 7, column: 4 },
        ],
      ],
    ]),
  );

  expect(map?.sources).toEqual(['packages/ui/card.tsx', 'src/first.tsx']);
  expect(map?.sources.every((source) => !source.startsWith('/'))).toBe(true);
  expect(map?.mappings.split(',')).toHaveLength(2);
});

it('normalizes Windows absolute source identifiers on non-Windows hosts', () => {
  const map = createCssSourceMap(
    '',
    [{ candidate: 'card', css: '.card{}' }],
    new Map([['card', { id: 'C:\\Users\\dev\\project\\src\\Card.tsx', line: 0, column: 0 }]]),
  );

  expect(map?.sources).toEqual(['<external>/Card.tsx']);
  expect(JSON.stringify(map)).not.toContain('C:\\Users');
});

it('normalizes Vite filesystem-prefixed source identifiers relative to the project root', () => {
  const root = process.cwd();
  const map = createCssSourceMap(
    '',
    [{ candidate: 'card', css: '.card{}' }],
    new Map([['card', { id: `/@fs/${root}/src/Card.tsx`, line: 0, column: 0 }]]),
    root,
  );

  expect(map?.sources).toEqual(['src/Card.tsx']);
});
