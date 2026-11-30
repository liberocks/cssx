import { COMPILER_ABI } from '../compiler/compiler-abi';
import { normalizeClassNameOptions } from '../compiler/normalize-class-name-options';
import type { ClassNameAllocator, ClassNameAllocatorSnapshot } from './class-name';
import { createClassNameAllocator } from './class-name-allocator';
import { classNameAllocatorStates } from './class-name-allocator-state';

/**
 * Recreates a built-in allocator from a previously saved snapshot.
 *
 * @param snapshot JSON-safe allocator state.
 * @returns A usable allocator that retains every saved assignment.
 */
export function restoreClassNameAllocator(snapshot: ClassNameAllocatorSnapshot): ClassNameAllocator {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('CSSX class-name allocator manifest has an unsupported or invalid format.');
  }
  if (snapshot.version !== 1 && snapshot.version !== 2) {
    throw new Error('CSSX class-name allocator manifest has an unsupported or invalid format.');
  }
  if (snapshot.version === 2 && snapshot.compilerAbi !== COMPILER_ABI) {
    throw new Error(
      `CSSX class-name allocator manifest uses incompatible compiler ABI "${String(snapshot.compilerAbi)}"; current ABI is "${COMPILER_ABI}".`,
    );
  }
  if (
    !Number.isSafeInteger(snapshot.serialCounter) ||
    snapshot.serialCounter < 0 ||
    !snapshot.options ||
    typeof snapshot.options !== 'object' ||
    Array.isArray(snapshot.options) ||
    !Array.isArray(snapshot.assignments) ||
    !Array.isArray(snapshot.reserved)
  ) {
    throw new Error('CSSX class-name allocator manifest has an unsupported or invalid format.');
  }
  if (Object.keys(snapshot.options).some((key) => !['variant', 'prefix', 'suffix', 'length'].includes(key))) {
    throw new Error('CSSX class-name allocator manifest contains unsupported naming options.');
  }
  let naming: ReturnType<typeof normalizeClassNameOptions>;
  try {
    naming = normalizeClassNameOptions(snapshot.options);
  } catch {
    throw new Error('CSSX class-name allocator manifest contains invalid naming options.');
  }
  const allocator = createClassNameAllocator(naming);
  const state = classNameAllocatorStates.get(allocator)!;
  const identities = new Set<string>();
  for (const assignment of snapshot.assignments) {
    if (!Array.isArray(assignment) || assignment.length !== 2) {
      throw new Error('CSSX class-name allocator manifest contains duplicate or invalid assignments.');
    }
    const [identity, className] = assignment;
    if (
      typeof identity !== 'string' ||
      typeof className !== 'string' ||
      className.length === 0 ||
      identities.has(identity) ||
      state.allocated.has(className)
    ) {
      throw new Error('CSSX class-name allocator manifest contains duplicate or invalid assignments.');
    }
    identities.add(identity);
    state.classNames.set(identity, className);
    state.allocated.add(className);
  }
  for (const name of snapshot.reserved) {
    if (typeof name !== 'string' || name.length === 0 || state.allocated.has(name)) {
      throw new Error('CSSX class-name allocator manifest contains duplicate or invalid reserved names.');
    }
    state.allocated.add(name);
  }
  state.serialCounter = snapshot.serialCounter;
  return allocator;
}
