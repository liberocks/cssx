import { expect, it } from 'vitest';

import { readCssxUtilityBlock } from './read-cssx-utility-block';

it('reads nested braces while preserving brace characters in comments and quoted strings', () => {
  const source = '{ /* ignored } */ content: "{ escaped \\"}"; &::before { content: "}"; } }';
  const block = readCssxUtilityBlock(source, 0, source, 'literal');

  expect(block.content).toBe(' /* ignored } */ content: "{ escaped \\"}"; &::before { content: "}"; } ');
  expect(block.end).toBe(source.length);
});

it('reports unterminated comments and blocks with the utility name', () => {
  expect(() => readCssxUtilityBlock('{ /* unfinished', 0, '{ /* unfinished', 'example')).toThrow(
    'CSSX @utility "example" at 1:3: contains an unterminated comment.',
  );
  expect(() => readCssxUtilityBlock('{ content: "unfinished', 0, '{ content: "unfinished', 'example')).toThrow(
    'has an unterminated block',
  );
});
