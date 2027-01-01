import { createClassNameAllocator } from '@cssxio/compiler';
import type { ClassNameAllocator } from '@cssxio/compiler';

import type { CssxPluginOptions } from '../core/options';
import { remapVueBlockOrigins } from '../source-map/remap-vue-block-origins';
import { remapVueTemplateOrigins } from '../source-map/remap-vue-template-origins';
import type { IncomingSourceMap } from '../source-map/source-map-from-context';
import { sourceOffsetAtOrigin } from '../source-map/source-offset-at-origin';
import { sourceOriginAtOffset } from '../source-map/source-origin-at-offset';
import { mergeTransformResults } from '../transforms/merge-transform-results';
import type { TransformExecutionOptions, TransformResult } from '../transforms/transform-cssx-module';
import { transformedExpression } from '../transforms/transformed-expression';

/** Options forwarded to script blocks and synthetic Svelte template expressions. */
type SvelteSfcOptions = CssxPluginOptions & {
  readonly classNameAllocator?: ClassNameAllocator;
  readonly stableClassNames?: boolean;
  readonly stableClassNameFileName?: string;
};

/** Function that compiles a JavaScript or TypeScript source module. */
type CssxModuleTransformer = (
  code: string,
  id: string,
  options: SvelteSfcOptions,
  inputSourceMap?: IncomingSourceMap,
  transformOptions?: TransformExecutionOptions,
) => Promise<TransformResult | null>;

/** Minimum structure shared by Svelte nodes and embedded ESTree nodes. */
interface SvelteNode {
  readonly type?: string;
  readonly start?: number;
  readonly end?: number;
  readonly [key: string]: unknown;
}

/** Script content ranges always include their source offsets. */
interface SvelteScriptContent extends SvelteNode {
  readonly start: number;
  readonly end: number;
}

/** Script and template fields read from the compiler's public AST. */
interface SvelteComponentAst {
  readonly module?: { readonly content: SvelteScriptContent };
  readonly instance?: { readonly content: SvelteScriptContent };
  readonly fragment: SvelteNode;
}

/** Imported bindings that make CSSX APIs available to Svelte template expressions. */
interface SvelteCssxBindings {
  readonly namedSx: ReadonlySet<string>;
  readonly namedProps: ReadonlySet<string>;
  readonly namespaces: ReadonlySet<string>;
}

/** One CSSX API call found in a Svelte template expression. */
interface SvelteCssxCall {
  readonly api: 'sx' | 'props';
  readonly start: number;
  readonly end: number;
  readonly code: string;
}

/** Template expression range copied into the temporary script probe. */
interface SvelteProbeRange {
  readonly start: number;
  readonly end: number;
  readonly sourceStart: number;
}

/**
 * Transforms CSSX calls in Svelte script blocks and template expressions.
 *
 * Script blocks go through the normal CSSX source transform. Template calls are
 * placed in synthetic JavaScript modules so the existing import-aware CSSX
 * transform can compile their literal utilities without interpreting Svelte
 * markup as JavaScript.
 *
 * @param code Full Svelte component source.
 * @param id Component identifier supplied by the build tool.
 * @param options Adapter options.
 * @param transformModule CSSX JavaScript or TypeScript source transformer.
 * @param transformOptions Optional execution context shared with normal modules.
 * @returns Transformed component source and merged CSSX metadata.
 */
export async function transformSvelteSfcModule(
  code: string,
  id: string,
  options: SvelteSfcOptions,
  transformModule: CssxModuleTransformer,
  transformOptions: TransformExecutionOptions = {},
): Promise<TransformResult | null> {
  const sourceId = id.split('?', 1)[0]!;
  const { parse } = await import('svelte/compiler');
  const parsed = parse(code, { filename: sourceId, modern: true }) as unknown as SvelteComponentAst;
  const importSource = options.importSource ?? '@cssxio/cssx';
  const classNameAllocator = options.classNameAllocator ?? createClassNameAllocator();
  const replacements: Array<{ readonly start: number; readonly end: number; readonly code: string }> = [];
  const results: TransformResult[] = [];
  const bindings = svelteCssxBindings(parsed.instance?.content, importSource);
  const templateCalls =
    bindings.namedSx.size > 0 || bindings.namedProps.size > 0 || bindings.namespaces.size > 0
      ? findSvelteCssxCalls(parsed.fragment, bindings).map((call) => ({
          ...call,
          code: code.slice(call.start, call.end),
        }))
      : [];
  const templatePropsCalls = topLevelCssxCalls(templateCalls, 'props');

  for (const block of [parsed.module, parsed.instance]) {
    if (!block || !code.slice(block.content.start, block.content.end).includes(importSource)) {
      continue;
    }
    const blockSource = code.slice(block.content.start, block.content.end);
    const probes = block === parsed.instance ? svelteProbeSuffix(blockSource, templatePropsCalls) : undefined;
    const transformedSource = `${blockSource}${probes?.suffix ?? ''}`;
    const transformed = await transformModule(
      transformedSource,
      `${sourceId}.cssx-svelte-script.ts`,
      { ...options, classNameAllocator },
      undefined,
      probes ? { ...transformOptions, forceBabel: true } : transformOptions,
    );
    if (!transformed) {
      continue;
    }
    replacements.push({
      start: block.content.start,
      end: block.content.end,
      code: probes ? stripSvelteProbe(transformed.code, probes.name) : transformed.code,
    });
    results.push({
      ...transformed,
      origins: probes
        ? remapSvelteProbeOrigins(code, block.content.start, transformedSource, transformed.origins, probes.ranges)
        : remapVueBlockOrigins(code, block.content.start, transformed.origins),
    });
  }

  for (const found of topLevelCssxCalls(templateCalls, 'sx')) {
    const wrapperSource = svelteTemplateWrapper(found, bindings, importSource);
    const transformed = await transformModule(
      wrapperSource,
      `${sourceId}.cssx-svelte-template.ts`,
      { ...options, classNameAllocator },
      undefined,
      transformOptions,
    );
    if (!transformed) {
      continue;
    }
    replacements.push({ start: found.start, end: found.end, code: transformedExpression(transformed.code) });
    results.push({
      ...transformed,
      origins: remapVueTemplateOrigins(
        code,
        found.start,
        wrapperSource,
        wrapperSource.indexOf(found.code),
        transformed.origins,
      ),
    });
  }

  if (replacements.length === 0) {
    return null;
  }
  let transformedCode = code;
  for (const replacement of replacements.sort((left, right) => right.start - left.start)) {
    transformedCode = `${transformedCode.slice(0, replacement.start)}${replacement.code}${transformedCode.slice(replacement.end)}`;
  }
  return mergeTransformResults(transformedCode, results);
}

/**
 * Injects virtual CSS imports into a valid Svelte script block.
 *
 * CSS imports for Vite chunk extraction must be visible to Vite but cannot be
 * placed at the top of a `.svelte` file, where they would be parsed as markup.
 *
 * @param code Full Svelte component source.
 * @param imports Side-effect CSS module import statements.
 * @returns Component source with imports inside an existing script or a new module script.
 */
export async function injectSvelteStyleImports(code: string, imports: readonly string[]): Promise<string> {
  if (imports.length === 0) {
    return code;
  }
  const { parse } = await import('svelte/compiler');
  const parsed = parse(code, { modern: true }) as unknown as Pick<SvelteComponentAst, 'instance' | 'module'>;
  const script = parsed.instance ?? parsed.module;
  const importSource = `${imports.join('\n')}\n`;
  if (!script) {
    return `<script module>\n${importSource}</script>\n${code}`;
  }
  return `${code.slice(0, script.content.start)}${importSource}${code.slice(script.content.start)}`;
}

/** Reads named and namespace CSSX `sx` and `props` imports from the instance script. */
export function svelteCssxBindings(script: SvelteNode | undefined, importSource: string): SvelteCssxBindings {
  const namedSx = new Set<string>();
  const namedProps = new Set<string>();
  const namespaces = new Set<string>();
  const body = script?.body;
  if (!Array.isArray(body)) {
    return { namedSx, namedProps, namespaces };
  }
  for (const statement of body) {
    if (!isNode(statement) || statement.type !== 'ImportDeclaration') {
      continue;
    }
    const source = statement.source;
    if (!isNode(source) || source.value !== importSource || !Array.isArray(statement.specifiers)) {
      continue;
    }
    for (const specifier of statement.specifiers) {
      if (!isNode(specifier) || !isNode(specifier.local) || typeof specifier.local.name !== 'string') {
        continue;
      }
      if (specifier.type === 'ImportNamespaceSpecifier') {
        namespaces.add(specifier.local.name);
      } else if (specifier.type === 'ImportSpecifier' && isNode(specifier.imported)) {
        if (specifier.imported.name === 'sx') {
          namedSx.add(specifier.local.name);
        } else if (specifier.imported.name === 'props') {
          namedProps.add(specifier.local.name);
        }
      }
    }
  }
  return { namedSx, namedProps, namespaces };
}

/** Collects imported CSSX `sx()` and `props()` calls from Svelte template expressions. */
function findSvelteCssxCalls(fragment: unknown, bindings: SvelteCssxBindings): SvelteCssxCall[] {
  const calls: SvelteCssxCall[] = [];
  visitTemplateNode(fragment, new Set(), bindings, calls);
  return calls.sort((left, right) => left.start - right.start);
}

/** Walks Svelte template nodes while keeping block-scoped local names out of CSSX detection. */
export function visitTemplateNode(
  value: unknown,
  shadowed: ReadonlySet<string>,
  bindings: SvelteCssxBindings,
  calls: SvelteCssxCall[],
): void {
  if (Array.isArray(value)) {
    for (const child of value) {
      visitTemplateNode(child, shadowed, bindings, calls);
    }
    return;
  }
  if (!isNode(value)) {
    return;
  }

  if (value.type === 'Fragment' && Array.isArray(value.nodes)) {
    visitTemplateFragment(value.nodes, shadowed, bindings, calls);
    return;
  }
  if (value.type === 'EachBlock') {
    visitTemplateNode(value.expression, shadowed, bindings, calls);
    const bodyShadowed = new Set(shadowed);
    addBindingNames(value.context, bodyShadowed);
    if (typeof value.index === 'string') {
      bodyShadowed.add(value.index);
    }
    visitTemplateNode(value.body, bodyShadowed, bindings, calls);
    visitTemplateNode(value.fallback, shadowed, bindings, calls);
    return;
  }
  if (value.type === 'AwaitBlock') {
    visitTemplateNode(value.expression, shadowed, bindings, calls);
    visitTemplateNode(value.pending, shadowed, bindings, calls);
    const thenShadowed = new Set(shadowed);
    addBindingNames(value.value, thenShadowed);
    visitTemplateNode(value.then, thenShadowed, bindings, calls);
    const catchShadowed = new Set(shadowed);
    addBindingNames(value.error, catchShadowed);
    visitTemplateNode(value.catch, catchShadowed, bindings, calls);
    return;
  }
  if (value.type === 'SnippetBlock') {
    visitTemplateNode(value.expression, shadowed, bindings, calls);
    const bodyShadowed = new Set(shadowed);
    if (Array.isArray(value.parameters)) {
      for (const parameter of value.parameters) {
        addBindingNames(parameter, bodyShadowed);
      }
    }
    visitTemplateNode(value.body, bodyShadowed, bindings, calls);
    return;
  }
  if (value.type === 'Component' && Array.isArray(value.attributes)) {
    const slotShadowed = new Set(shadowed);
    for (const attribute of value.attributes) {
      if (isNode(attribute) && attribute.type === 'LetDirective' && typeof attribute.name === 'string') {
        slotShadowed.add(attribute.name);
      } else {
        visitTemplateNode(attribute, shadowed, bindings, calls);
      }
    }
    visitTemplateNode(value.fragment, slotShadowed, bindings, calls);
    return;
  }
  const api = value.type === 'CallExpression' ? importedCssxApi(value.callee, shadowed, bindings) : undefined;
  if (api) {
    if (typeof value.start === 'number' && typeof value.end === 'number') {
      calls.push({
        api,
        start: value.start,
        end: value.end,
        code: '',
      });
    }
  }

  for (const [key, child] of Object.entries(value)) {
    if (key !== 'loc' && key !== 'name_loc' && key !== 'start' && key !== 'end') {
      visitTemplateNode(child, shadowed, bindings, calls);
    }
  }
}

/** Visits one fragment in order so `{@const ...}` declarations shadow following expressions. */
function visitTemplateFragment(
  nodes: readonly unknown[],
  shadowed: ReadonlySet<string>,
  bindings: SvelteCssxBindings,
  calls: SvelteCssxCall[],
): void {
  const current = new Set(shadowed);
  for (const child of nodes) {
    visitTemplateNode(child, current, bindings, calls);
    if (isNode(child) && child.type === 'ConstTag') {
      addBindingNames(child.declaration, current);
    }
  }
}

/** Checks which CSSX call a template callee resolves to. */
export function importedCssxApi(
  callee: unknown,
  shadowed: ReadonlySet<string>,
  bindings: SvelteCssxBindings,
): 'sx' | 'props' | undefined {
  if (!isNode(callee)) {
    return undefined;
  }
  if (callee.type === 'Identifier' && typeof callee.name === 'string') {
    if (shadowed.has(callee.name)) {
      return undefined;
    }
    if (bindings.namedSx.has(callee.name)) {
      return 'sx';
    }
    return bindings.namedProps.has(callee.name) ? 'props' : undefined;
  }
  const namespaceApi =
    callee.type === 'MemberExpression' &&
    callee.computed !== true &&
    isNode(callee.object) &&
    callee.object.type === 'Identifier' &&
    typeof callee.object.name === 'string' &&
    bindings.namespaces.has(callee.object.name) &&
    !shadowed.has(callee.object.name) &&
    isNode(callee.property) &&
    callee.property.type === 'Identifier'
      ? callee.property.name
      : undefined;
  return namespaceApi === 'sx' || namespaceApi === 'props' ? namespaceApi : undefined;
}

/** Builds a valid JavaScript wrapper that preserves the original Svelte template call. */
export function svelteTemplateWrapper(
  call: SvelteCssxCall,
  bindings: SvelteCssxBindings,
  importSource: string,
): string {
  const source = JSON.stringify(importSource);
  const namedImports = [
    ...[...bindings.namedSx].map((name) => (name === 'sx' ? 'sx' : `sx as ${name}`)),
    ...[...bindings.namedProps].map((name) => (name === 'props' ? 'props' : `props as ${name}`)),
  ];
  const imports = [
    ...(namedImports.length > 0 ? [`import { ${namedImports.join(', ')} } from ${source};`] : []),
    ...[...bindings.namespaces].map((name) => `import * as ${name} from ${source};`),
  ];
  const callCode = call.code || '';
  return `${imports.join('\n')}\nconst style = ${callCode};`;
}

/** Returns outermost calls for one CSSX API so nested calls are handled as one expression. */
function topLevelCssxCalls(calls: readonly SvelteCssxCall[], api: SvelteCssxCall['api']): SvelteCssxCall[] {
  return calls
    .filter(
      (call) =>
        call.api === api &&
        !calls.some((other) => other.api === api && other.start < call.start && other.end >= call.end),
    )
    .sort((left, right) => left.start - right.start);
}

/** Creates a temporary script expression that exposes template props uses to normal CSSX analysis. */
function svelteProbeSuffix(
  scriptSource: string,
  calls: readonly SvelteCssxCall[],
): { readonly name: string; readonly suffix: string; readonly ranges: readonly SvelteProbeRange[] } | undefined {
  if (calls.length === 0) {
    return undefined;
  }
  let name = '__cssxSvelteTemplateProbe';
  while (scriptSource.includes(name)) {
    name += '_';
  }
  const prefix = `\nconst ${name} = () => [\n`;
  let suffix = prefix;
  const ranges: SvelteProbeRange[] = [];
  for (const call of calls) {
    suffix += '(';
    const start = scriptSource.length + suffix.length;
    suffix += call.code;
    ranges.push({ start, end: start + call.code.length, sourceStart: call.start });
    suffix += '),\n';
  }
  suffix += '];\n';
  return { name, suffix, ranges };
}

/** Removes the metadata-only template probe from the transformed instance script. */
function stripSvelteProbe(code: string, name: string): string {
  const declaration = new RegExp(`\\b(?:const|let|var)\\s+${name}\\b`);
  const match = declaration.exec(code);
  return match ? code.slice(0, match.index) : code;
}

/** Remaps probe utility origins back to script declarations or their original template call. */
function remapSvelteProbeOrigins(
  source: string,
  blockOffset: number,
  transformedSource: string,
  childOrigins: Readonly<Record<string, import('../native/stylesheet').CssxCandidateOrigin>>,
  ranges: readonly SvelteProbeRange[],
): Record<string, import('../native/stylesheet').CssxCandidateOrigin> {
  const origins: Record<string, import('../native/stylesheet').CssxCandidateOrigin> = {};
  for (const [candidate, origin] of Object.entries(childOrigins)) {
    const offset = sourceOffsetAtOrigin(transformedSource, origin);
    const range = ranges.find(({ start, end }) => offset >= start && offset <= end);
    const sourceOffset = range
      ? range.sourceStart + (offset - range.start)
      : blockOffset + Math.min(offset, transformedSource.length);
    origins[candidate] = sourceOriginAtOffset(source, sourceOffset);
  }
  return origins;
}

/** Adds identifiers introduced by an ESTree binding pattern to a scope. */
export function addBindingNames(value: unknown, names: Set<string>): void {
  if (!isNode(value)) {
    return;
  }
  if (value.type === 'Identifier' && typeof value.name === 'string') {
    names.add(value.name);
    return;
  }
  if (value.type === 'RestElement') {
    addBindingNames(value.argument, names);
    return;
  }
  if (value.type === 'AssignmentPattern') {
    addBindingNames(value.left, names);
    return;
  }
  if (value.type === 'ArrayPattern' && Array.isArray(value.elements)) {
    for (const element of value.elements) {
      addBindingNames(element, names);
    }
    return;
  }
  if (value.type === 'ObjectPattern' && Array.isArray(value.properties)) {
    for (const property of value.properties) {
      if (isNode(property)) {
        addBindingNames(property.type === 'RestElement' ? property.argument : property.value, names);
      }
    }
    return;
  }
  if (value.type === 'VariableDeclaration' && Array.isArray(value.declarations)) {
    for (const declaration of value.declarations) {
      if (isNode(declaration)) {
        addBindingNames(declaration.id, names);
      }
    }
  }
}

/** Narrows one unknown value to a Svelte or embedded JavaScript AST node. */
function isNode(value: unknown): value is SvelteNode {
  return typeof value === 'object' && value !== null;
}
