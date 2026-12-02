import { normalizeSourceId } from '../core/normalize-source-id';
import type {
  CssxCompiledEntry,
  CssxSourceMap,
  CssxSourceOrigin,
  CssxSourceMapPoint,
} from '../native/stylesheet-types';
import { advanceCssLocation } from './advance-css-location';
import { encodeCssMappings } from './encode-css-mappings';

/**
 * Creates mappings from generated utility rules to their source locations.
 *
 * @param prefixCss CSS before individual utility rules.
 * @param entries Compiled utility rules in output order.
 * @param origins Source locations indexed by utility string.
 * @returns A CSS source map, or undefined when no source locations exist.
 */
export function createCssSourceMap(
  prefixCss: string,
  entries: readonly CssxCompiledEntry[],
  origins: ReadonlyMap<string, CssxSourceOrigin | readonly CssxSourceOrigin[]>,
  sourceRoot = process.cwd(),
): CssxSourceMap | undefined {
  const sources = [
    ...new Set(
      entries.flatMap((entry) =>
        asOrigins(origins.get(entry.candidate)).map((origin) => normalizeSourceId(origin.id, sourceRoot)),
      ),
    ),
  ].sort();
  if (sources.length === 0) {
    return undefined;
  }
  const sourceIndexes = new Map(sources.map((source, index) => [source, index]));
  const points: CssxSourceMapPoint[] = [];
  let location = advanceCssLocation({ line: 0, column: 0 }, prefixCss);
  for (const entry of entries) {
    for (const origin of asOrigins(origins.get(entry.candidate))) {
      points.push({
        ...location,
        source: sourceIndexes.get(normalizeSourceId(origin.id, sourceRoot))!,
        originalLine: origin.line,
        originalColumn: origin.column,
      });
    }
    location = advanceCssLocation(location, entry.css);
  }
  return { version: 3, sources, names: [], mappings: encodeCssMappings(points) };
}

/** Normalizes one legacy origin or every contributor for a generated fragment. */
function asOrigins(value: CssxSourceOrigin | readonly CssxSourceOrigin[] | undefined): readonly CssxSourceOrigin[] {
  if (!value) {
    return [];
  }
  return Array.isArray(value) ? value : [value as CssxSourceOrigin];
}
