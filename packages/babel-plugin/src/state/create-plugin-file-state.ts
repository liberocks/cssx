import { createClassNameAllocator } from '@cssxio/compiler';

import { resolveCssxBuildId, scopeClassNameAllocator } from '../classes/class-name-build-scope';
import type { CssxPluginOptions, FileState } from './plugin-types';

/**
 * Creates isolated bookkeeping for one transformed source module.
 *
 * @param options Plugin options that may provide a shared class allocator.
 * @returns Fresh maps and sets with the configured class-name allocator.
 */
export function createPluginFileState(options: CssxPluginOptions): FileState {
  const allocator = options.classNameAllocator ?? createClassNameAllocator(options.className);
  return {
    dev: options.mode === 'development',
    classNameAllocator:
      options.mode === 'development'
        ? allocator
        : scopeClassNameAllocator(allocator, resolveCssxBuildId(options.buildId)),
    styles: new Map(),
    styleCandidates: new Map(),
    styleClasses: new Map(),
    variantRecipes: new Map(),
    classes: new Map(),
    candidateOrigins: new Map(),
    liveCandidates: new Set(),
    composites: new Map(),
    compositionCandidates: new Map(),
    traces: [],
    liveComposites: new Set(),
    liveFallbackClasses: new Set(),
    cssRanges: [],
    diagnostics: [],
    stableClassNameOrdinal: 0,
  };
}
