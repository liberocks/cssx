/** Version of the published CSSX package style manifest contract. */
export const CSSX_PACKAGE_STYLE_FORMAT_VERSION = 1;

/** Data-only description of CSSX styles published by one package. */
export interface CssxPackageStyleManifest {
  readonly formatVersion: typeof CSSX_PACKAGE_STYLE_FORMAT_VERSION;
  readonly package: { readonly name: string; readonly version: string };
  /** CSS class prefix used when compiling this package's artifacts. Must end in `-`. */
  readonly namespace: string;
  /** Package-owned default token values. The application theme may override these. */
  readonly tokens: Readonly<Record<string, string>>;
  /** Other packages whose styles must load before this package's styles. */
  readonly styleDependencies: readonly string[];
  /** Generated class names mapped to SHA-256 hashes of their normalized declarations. */
  readonly classes: Readonly<Record<string, string>>;
  /** Exported recipe names mapped to the generated classes they can return. */
  readonly recipes: Readonly<Record<string, readonly string[]>>;
  /** CSS files, relative to the package root, in package-local cascade order. */
  readonly styles: readonly string[];
}
