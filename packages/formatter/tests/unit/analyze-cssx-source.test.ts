import { describe, expect, it } from 'vitest';

import { analyzeCssxSource } from '../../src/format-source';

describe('analyzeCssxSource', () => {
  it('finds candidates from aliased and namespace sx imports with source ranges', () => {
    const source = [
      "import { sx as style } from '@cssxio/cssx';",
      "import * as cssx from '@cssxio/cssx';",
      "style('p-4 hover:bg-blue-500');",
      'cssx.sx(`text-white`);',
      'const ordinary = (sx: (value: string) => string) => sx("not-cssx");',
    ].join('\n');

    const result = analyzeCssxSource(source, { filename: 'src/Button.tsx' });
    expect(result.diagnostics).toEqual([]);
    expect(result.candidates.map(({ candidate }) => candidate)).toEqual([
      'p-4',
      'hover:bg-blue-500',
      'text-white',
    ]);
    for (const found of result.candidates) {
      expect(source.slice(found.start, found.end)).toBe(found.candidate);
    }
  });

  it('only reads literal branches and leaves escaped candidates with a safe containing range', () => {
    const source = [
      "import { sx } from '@cssxio/cssx';",
      'sx(["p-2", ready ? "bg-white" : `text-black`]);',
      'sx(`p-\\x34`);',
      'sx(`dynamic-${value}`);',
    ].join('\n');

    const result = analyzeCssxSource(source, { filename: 'src/Card.tsx' });
    expect(result.candidates.map(({ candidate }) => candidate)).toEqual(['p-2', 'bg-white', 'text-black', 'p-4']);
    const escaped = result.candidates.at(-1)!;
    expect(source.slice(escaped.start, escaped.end)).toBe('p-\\x34');
  });

  it('reports malformed source and invalid static utility-list syntax without editing input', () => {
    const malformed = analyzeCssxSource("import { sx } from '@cssxio/cssx'; sx('p-4';", {
      filename: 'src/Broken.tsx',
    });
    expect(malformed.candidates).toEqual([]);
    expect(malformed.diagnostics[0]).toMatchObject({ message: expect.any(String), start: expect.any(Number) });

    const invalidList = analyzeCssxSource("import { sx } from '@cssxio/cssx'; sx('p-[broken');", {
      filename: 'src/Broken.tsx',
    });
    expect(invalidList.candidates).toEqual([]);
    expect(invalidList.diagnostics[0]?.message).toContain('Invalid utility list');
  });
});
