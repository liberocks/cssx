import { describe, expect, it } from 'vitest';

import { parseCandidate } from '../../candidates/candidate';
import { compileStyleRecords } from '../../composition/compile-style-records';
import { mergeCompiledStyles } from '../../composition/merge-compiled-styles';

describe('CSSX candidate, cascade, and composition regressions', () => {
  it('parses valid variant and important syntax, then rejects malformed separators', () => {
    expect(parseCandidate('sm:hover:!p-4')).toMatchObject({ utility: 'p-4', important: true, negative: false });
    expect(() => parseCandidate('sm::hover:p-4')).toThrow('Invalid utility');
    expect(() => parseCandidate('!!p-4')).toThrow('Invalid utility');
  });

  it('keeps independent declarations while a later narrow padding write replaces only overlapping sides', () => {
    const result = compileStyleRecords({ base: 'p-4 text-slate-700', horizontal: 'px-2' });
    const base = result.styles.base;
    const horizontal = result.styles.horizontal;
    if (!base || !horizontal) {
      throw new Error('Expected base and horizontal compiled styles.');
    }

    expect(mergeCompiledStyles([base, horizontal]).split(' ')).toEqual([
      result.classes['p-4'],
      result.classes['text-slate-700'],
      ...result.classes['px-2']!.split(' '),
    ]);
    expect(mergeCompiledStyles([horizontal, base]).split(' ')).toEqual([
      result.classes['p-4'],
      result.classes['text-slate-700'],
    ]);
  });

  it('keeps responsive, focus, and dark writes in separate cascade scopes', () => {
    const result = compileStyleRecords({
      base: 'p-2',
      responsive: 'sm:p-4',
      focus: 'focus:p-6',
      dark: 'dark:p-8',
    });
    const styles = Object.values(result.styles);
    const classNames = Object.values(result.classes);

    expect(mergeCompiledStyles(styles).split(' ').sort()).toEqual(
      classNames.flatMap((value) => value.split(' ')).sort(),
    );
  });

  it('keeps important claims separate from normal writes and resolves later important claims', () => {
    const result = compileStyleRecords({
      normal: 'p-4',
      importantNarrow: '!px-2',
      laterNormal: 'p-8',
      laterImportantNarrow: '!px-4',
    });
    const normal = result.styles.normal;
    const importantNarrow = result.styles.importantNarrow;
    const laterNormal = result.styles.laterNormal;
    const laterImportantNarrow = result.styles.laterImportantNarrow;
    if (!normal || !importantNarrow || !laterNormal || !laterImportantNarrow) {
      throw new Error('Expected normal and important compiled styles.');
    }

    expect(mergeCompiledStyles([normal, importantNarrow, laterNormal, laterImportantNarrow])).toBe(
      `${result.classes['p-8']} ${result.classes['!px-4']}`,
    );
    expect(importantNarrow._.filter((record) => record[0] !== null).every((record) => record[1] === '!')).toBe(true);
  });
});
