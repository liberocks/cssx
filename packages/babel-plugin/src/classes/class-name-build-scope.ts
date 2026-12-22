import type { ClassNameAllocator } from '@cssxio/compiler';
import { randomBytes } from 'node:crypto';

/** Validation pattern for CSS-safe build identifiers. */
const BUILD_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
/** Shared global slot used by CSSX packages in one process. */
const BUILD_ID_KEY = Symbol.for('@cssxio/cssx/production-build-id');
/** Allocator marker used to avoid applying the same build scope twice. */
const ALLOCATOR_BUILD_ID_KEY = Symbol.for('@cssxio/cssx/class-name-build-id');
/** Names emitted by a scoped allocator, shared by the Babel and unplugin packages. */
const ALLOCATOR_GENERATED_CLASS_NAMES_KEY = Symbol.for('@cssxio/cssx/scoped-class-names');

/** Resolves one CSS-safe build identifier shared by CSSX packages in this process. */
export function resolveCssxBuildId(buildId?: string): string {
  const configured = buildId ?? process.env.CSSX_BUILD_ID;
  if (configured !== undefined) {
    if (!BUILD_ID_PATTERN.test(configured)) {
      throw new Error('CSSX buildId must contain 1 through 64 letters, digits, underscores, or hyphens.');
    }
    return configured;
  }

  const existing = Reflect.get(globalThis, BUILD_ID_KEY) as unknown;
  if (typeof existing === 'string') {
    return existing;
  }
  const generated = randomBytes(9).toString('base64url');
  Reflect.set(globalThis, BUILD_ID_KEY, generated);
  return generated;
}

/** Adds the build identifier to one CSSX-generated class name. */
export function scopeClassName(className: string, buildId: string): string {
  return `${className}-b${buildId}`;
}

/** Adds one build identifier to each class returned by a shared allocator. */
export function scopeClassNameAllocator(allocator: ClassNameAllocator, buildId: string): ClassNameAllocator {
  const currentBuildId = Reflect.get(allocator, ALLOCATOR_BUILD_ID_KEY) as unknown;
  if (currentBuildId === buildId) {
    return allocator;
  }
  if (currentBuildId !== undefined) {
    throw new Error('CSSX class-name allocator cannot be shared by different production build IDs.');
  }

  const generatedClassNames = new Set<string>();
  const scoped: ClassNameAllocator = {
    allocate(identities) {
      return new Map(
        [...allocator.allocate(identities)].map(([identity, className]) => {
          const scopedName = scopeClassName(className, buildId);
          generatedClassNames.add(scopedName);
          return [identity, scopedName] as const;
        }),
      );
    },
    reserve(classNames) {
      const suffix = `-b${buildId}`;
      allocator.reserve(
        classNames.map((className) => {
          const unscopedName = className.slice(0, -suffix.length);
          return className.endsWith(suffix) && (generatedClassNames.has(className) || isDefaultClassName(unscopedName))
            ? unscopedName
            : className;
        }),
      );
    },
  };
  Reflect.set(scoped, ALLOCATOR_BUILD_ID_KEY, buildId);
  Reflect.set(scoped, ALLOCATOR_GENERATED_CLASS_NAMES_KEY, generatedClassNames);
  return scoped;
}

/** Reports whether a class name was returned by a CSSX allocator in this process. */
export function wasClassNameGeneratedByCssx(className: string, allocator?: ClassNameAllocator): boolean {
  if (!allocator) {
    return false;
  }
  const generatedClassNames = Reflect.get(allocator, ALLOCATOR_GENERATED_CLASS_NAMES_KEY) as unknown;
  return generatedClassNames instanceof Set && generatedClassNames.has(className);
}

/** Checks the built-in serial and source-addressed naming shapes. */
export function isDefaultClassName(className: string): boolean {
  return /^(?:s[0-9A-Za-z]+x|d[0-9a-z]+x)$/.test(className);
}
