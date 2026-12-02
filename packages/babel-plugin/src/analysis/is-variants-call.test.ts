import * as types from '@babel/types';
import { expect, it } from 'vitest';

import { inspectCalls } from './ast-test-paths';
import { isVariantsCall } from './is-variants-call';

it('recognizes direct and aliased variants imports', () => {
  expect(
    inspectCalls(
      `import { variants as recipe } from '@cssxio/cssx'; import * as cssx from '@cssxio/cssx'; recipe({}); cssx.variants({});`,
      (path) => isVariantsCall(path, types, '@cssxio/cssx'),
    ),
  ).toEqual([true, true]);
});
