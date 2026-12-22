import { describe, expect, it } from 'vitest';

import { compileSourceUtilities } from '../compiler/compile-source-utilities';
import { compileStyleRecordMaps } from './compiled-style-record-maps';
import { encodeSourceCandidate } from './encode-source-candidate';
import { sourceClassNameFor } from './source-class-name-for';

describe('development utility class names', () => {
  it('keeps authored names and deduplicates winning atoms from the same utility', () => {
    const result = compileStyleRecordMaps(
      { controls: { label: 'p-2 p-4', box: 'size-4 w-2', interactive: 'group hover:p-2' } },
      { sourceClassNames: true },
    );
    const { styleMaps, composites } = result;
    expect(styleMaps.controls?.classNames.label).toBe('p-4');
    expect(styleMaps.controls?.classNames.interactive).toBe('hover:p-2 group');
    expect(styleMaps.controls?.classNames.box).toContain('size-4');
    expect(styleMaps.controls?.classNames.box).toContain('w-2');
    expect(styleMaps.controls?.classNames.box).toContain('cssx-dev-atom-');
    expect(styleMaps.controls?.classNames.box).not.toBe('size-4 w-2');
    const sizeAtoms = result.classes['size-4']!.split(' ');
    const boxClasses = new Set(styleMaps.controls?.classNames.box!.split(' '));
    expect(sizeAtoms).toHaveLength(2);
    expect(boxClasses.has(sizeAtoms[0]!)).toBe(false);
    expect(boxClasses.has(sizeAtoms[1]!)).toBe(true);
    expect(styleMaps.controls?.styles.box?._).toEqual([
      [sizeAtoms[0], '', 'width', 'width'],
      [sizeAtoms[1], '', 'height', 'height'],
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

  it('encodes source names inside the reserved development alias namespace', () => {
    const sourceCandidate = 'grid-cols-[a b]';
    const alias = sourceClassNameFor(sourceCandidate);
    const collidingSourceCandidate = `cssx-dev-${encodeSourceCandidate(sourceCandidate)}`;

    expect(sourceClassNameFor(collidingSourceCandidate)).not.toBe(collidingSourceCandidate);
    expect(sourceClassNameFor(collidingSourceCandidate)).not.toBe(alias);
  });
});
