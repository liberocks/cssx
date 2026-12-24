import { assertCssxPolicy, resolveCssxExtensions } from '@cssxio/compiler';

import type { CssxPluginOptions } from './options';
import { validateCssFileName } from './validate-css-file-name';

/**
 * Checks options that affect generated CSS and output paths.
 *
 * @param options Adapter options to validate.
 * @returns Nothing.
 */
export function assertPluginOptions(options: CssxPluginOptions): void {
  assertCssxPolicy(options.policy);
  resolveCssxExtensions(options.extensions === undefined ? [] : options.extensions);
  if (options.mode !== undefined && options.mode !== 'development' && options.mode !== 'production') {
    throw new Error('CSSX mode must be "development" or "production".');
  }
  if (options.buildId !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(options.buildId)) {
    throw new Error('CSSX buildId must contain 1 through 64 letters, digits, underscores, or hyphens.');
  }
  if (
    options.compactClassNameLength !== undefined &&
    (!Number.isSafeInteger(options.compactClassNameLength) ||
      options.compactClassNameLength < 2 ||
      options.compactClassNameLength > 32)
  ) {
    throw new Error('CSSX compactClassNameLength must be an integer from 2 through 32.');
  }
  if (options.cssExtraction !== undefined && options.cssExtraction !== 'bundle' && options.cssExtraction !== 'chunks') {
    throw new Error('CSSX cssExtraction must be "bundle" or "chunks".');
  }
  if (
    options.stableClassNameStrategy !== undefined &&
    options.stableClassNameStrategy !== 'source-location' &&
    options.stableClassNameStrategy !== 'module-order'
  ) {
    throw new Error('CSSX stableClassNameStrategy must be "source-location" or "module-order".');
  }
  if (options.sourceRoots && options.sourceRoots.some((root) => typeof root !== 'string' || !root.trim())) {
    throw new Error('CSSX sourceRoots must contain non-empty file-system paths.');
  }
  if (
    options.packageStyles &&
    (!Array.isArray(options.packageStyles) ||
      options.packageStyles.some(
        (name) => typeof name !== 'string' || !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(name),
      ))
  ) {
    throw new Error('CSSX packageStyles must contain valid package names.');
  }
  if (options.persistentCache !== undefined && typeof options.persistentCache !== 'boolean') {
    throw new Error('CSSX persistentCache must be a boolean.');
  }
  if (
    options.cacheDirectory !== undefined &&
    (typeof options.cacheDirectory !== 'string' || !options.cacheDirectory.trim())
  ) {
    throw new Error('CSSX cacheDirectory must be a non-empty file-system path.');
  }
  const debug = options.debug as CssxPluginOptions['debug'] | null;
  if (
    debug === null ||
    (debug !== undefined &&
      typeof debug !== 'boolean' &&
      (typeof debug !== 'object' || typeof debug.reportFile !== 'string' || !debug.reportFile))
  ) {
    throw new Error('CSSX debug must be a boolean or an object with a reportFile path.');
  }
  if (options.naming !== undefined && !['serial', 'hash', 'source'].includes(options.naming)) {
    throw new Error('CSSX naming must be "serial", "hash", or "source".');
  }
  if (options.coordination !== undefined && !['memory', 'manifest'].includes(options.coordination)) {
    throw new Error('CSSX coordination must be "memory" or "manifest".');
  }
  if (options.stableClassNames && options.naming && options.naming !== 'source') {
    throw new Error('CSSX stableClassNames selects source naming and conflicts with naming. Use naming: "source".');
  }
  if (options.stableClassNames && options.coordination === 'manifest') {
    throw new Error('CSSX stableClassNames already selects source naming; remove it to use manifest coordination.');
  }
  if (options.naming === 'hash' && options.className?.variant === 'serial') {
    throw new Error('CSSX naming: "hash" conflicts with className.variant: "serial".');
  }
  if (options.naming === 'serial' && options.className?.variant === 'random') {
    throw new Error('CSSX naming: "serial" conflicts with className.variant: "random".');
  }
  if (options.coordination === 'manifest' && !options.manifestPath) {
    throw new Error('CSSX coordination: "manifest" requires manifestPath.');
  }
  if (options.manifestPath && options.coordination !== 'manifest') {
    throw new Error('CSSX manifestPath requires coordination: "manifest".');
  }
  if (options.coordination === 'manifest' && options.classNameAllocator) {
    throw new Error('CSSX manifest coordination cannot use a custom classNameAllocator.');
  }
  if (options.theme !== undefined && options.themeFile !== undefined) {
    throw new Error('CSSX accepts either theme or themeFile, not both.');
  }
  if (options.layer !== undefined && !/^[A-Za-z_-][A-Za-z0-9_-]*$/.test(options.layer)) {
    throw new Error('CSSX layer must be a valid CSS layer identifier.');
  }
  if (options.sourceMap !== undefined && typeof options.sourceMap !== 'boolean') {
    throw new Error('CSSX sourceMap must be a boolean.');
  }
  if (
    options.darkMode !== undefined &&
    options.darkMode !== 'media' &&
    options.darkMode !== 'selector' &&
    options.darkMode !== 'class'
  ) {
    throw new Error('CSSX darkMode must be "media", "selector", or "class".');
  }
  if (options.preflight !== undefined && typeof options.preflight !== 'boolean') {
    throw new Error('CSSX preflight must be a boolean.');
  }
  if (
    options.reusabilityBudget !== undefined &&
    options.reusabilityBudget !== 'auto' &&
    (!Number.isFinite(options.reusabilityBudget) || options.reusabilityBudget < 0 || options.reusabilityBudget > 100)
  ) {
    throw new Error('CSSX reusabilityBudget must be "auto" or a number from 0 through 100.');
  }
  validateCssFileName(options.cssFileName ?? 'cssx.css');
}
