import { describe, expect, it } from 'vitest';

import { compileSourceUtilities } from '../compiler/compile-source-utilities';
import { compileStyleRecordMaps } from './compiled-style-record-maps';

describe('development utility class names', () => {
  it('keeps authored names and deduplicates winning atoms from the same utility', () => {
    const { styleMaps, composites } = compileStyleRecordMaps(
      { controls: { label: 'p-2 p-4', box: 'size-4 w-2', interactive: 'group hover:p-2' } },
      { sourceClassNames: true },
    );
    expect(styleMaps.controls?.classNames).toEqual({
      label: 'p-4',
      box: 'size-4 w-2',
      interactive: 'group hover:p-2',
    });
    expect(styleMaps.controls?.styles.box?._).toEqual([
      ['size-4', '', 'width', 'width'],
      ['size-4', '', 'height', 'height'],
      ['w-2', '', 'width', 'width'],
    ]);
    expect(composites).toEqual({});
  });

  it('uses the same deterministic alias in development markup and CSS for literal whitespace', async () => {
    const utility = 'grid-cols-[13rem minmax(0,1fr)]';
    const result = compileStyleRecordMaps({ app: { grid: utility } }, { sourceClassNames: true });
    const className = result.styleMaps.app!.classNames.grid!;
    expect(className).toMatch(/^cssx-dev-[0-9a-f-]+$/);
    expect(result.classes[utility]).toBe(className);
    const { css } = await compileSourceUtilities([utility], '', {}, result.classes);
    expect(css).toContain(`.${className}{grid-template-columns:13rem minmax(0,1fr);}`);
  });
});
