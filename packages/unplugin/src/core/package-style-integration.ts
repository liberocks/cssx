import type { CssxSourceModule } from '../native/stylesheet';

/** Adds opted-in package style artifacts to a source module list. */
export async function includePackageStyleModulesIfConfigured(
  root: string,
  packageStyles: readonly string[] | undefined,
  modules: readonly CssxSourceModule[],
): Promise<readonly CssxSourceModule[]> {
  if (!packageStyles?.length) {
    return modules;
  }
  const { includeCssxPackageStyleModules } = await import('@cssxio/unplugin/internal/package-styles-runtime');
  return includeCssxPackageStyleModules(root, packageStyles, modules);
}
