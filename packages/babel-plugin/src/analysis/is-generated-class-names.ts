import type { ClassNameAllocator } from '@cssxio/compiler';

import { isDefaultClassName, wasClassNameGeneratedByCssx } from '../classes/class-name-build-scope';

/** Recognizes class names already emitted by an earlier CSSX transform. */
export function isGeneratedClassNames(
  value: string,
  buildId?: string,
  classNameAllocator?: ClassNameAllocator,
): boolean {
  if (!value) {
    return false;
  }
  const scopedSuffix = buildId ? `-b${buildId}` : undefined;
  return value.split(/\s+/).every((className) => {
    if (wasClassNameGeneratedByCssx(className, classNameAllocator)) {
      return true;
    }
    if (isDefaultClassName(className)) {
      return true;
    }
    if (scopedSuffix !== undefined) {
      return className.endsWith(scopedSuffix) && isDefaultClassName(className.slice(0, -scopedSuffix.length));
    }
    return /^s[0-9A-Za-z]+x-b[A-Za-z0-9_-]{1,64}$|^d[0-9a-z]+x-b[A-Za-z0-9_-]{1,64}$/.test(className);
  });
}
