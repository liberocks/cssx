import { parseSync } from 'oxc-parser';

export interface MigrationDiagnostic {
  readonly code: 'CSSX_MIGRATE_PARSE' | 'CSSX_MIGRATE_DYNAMIC' | 'CSSX_MIGRATE_HELPER' | 'CSSX_MIGRATE_CVA';
  readonly message: string;
  readonly start: number;
  readonly end: number;
  readonly line: number;
  readonly column: number;
  readonly followUp: string;
}

export interface MigrationOptions {
  readonly filename?: string;
  readonly importSource?: string;
}

export interface MigrationResult {
  readonly code: string;
  readonly changed: boolean;
  readonly transformed: number;
  readonly diagnostics: readonly MigrationDiagnostic[];
}

type Node = Record<string, unknown> & { type: string; start?: number; end?: number };
interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const supportedExtensions = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);
const ignoredKeys = new Set(['type', 'start', 'end', 'loc', 'raw', 'comments', 'errors']);

/**
 * Converts only source forms whose runtime class composition is statically understood.
 * Unknown helpers and computed class values remain byte-for-byte unchanged with a location diagnostic.
 */
export function migrateSource(source: string, options: MigrationOptions = {}): MigrationResult {
  return migrateSourceWithParser(source, options, parseSync);
}

function migrateSourceWithParser(source: string, options: MigrationOptions, parser: typeof parseSync): MigrationResult {
  const filename = options.filename ?? 'input.tsx';
  const extension = filename.slice(filename.lastIndexOf('.')).toLowerCase();
  if (!supportedExtensions.has(extension)) {
    return { code: source, changed: false, transformed: 0, diagnostics: [] };
  }

  let program: Node;
  try {
    const parsed = parser(filename, source, { sourceType: 'module' });
    if (parsed.errors.length > 0) {
      return {
        code: source,
        changed: false,
        transformed: 0,
        diagnostics: parsed.errors.map((error) =>
          diagnostic(
            source,
            error.labels[0]?.start ?? 0,
            error.labels[0]?.end ?? error.labels[0]?.start ?? 0,
            'CSSX_MIGRATE_PARSE',
            error.message,
            'Fix the syntax error, then rerun cssx-migrate.',
          ),
        ),
      };
    }
    program = parsed.program as unknown as Node;
  } catch (error) {
    return {
      code: source,
      changed: false,
      transformed: 0,
      diagnostics: [
        diagnostic(
          source,
          0,
          0,
          'CSSX_MIGRATE_PARSE',
          error instanceof Error ? error.message : String(error),
          'Fix the syntax error, then rerun cssx-migrate.',
        ),
      ],
    };
  }

  const importSource = options.importSource ?? '@cssxio/cssx';
  const cssxNamespaces = importedNamespaceBindings(program, importSource);
  const helperBindings = importedBindings(
    program,
    new Map([
      ['clsx', 'clsx'],
      ['classnames', 'classnames'],
    ]),
  );
  const cvaBindings = importedBindings(program, new Map([['class-variance-authority', 'cva']]));
  const edits: Edit[] = [];
  const diagnostics: MigrationDiagnostic[] = [];
  const localName = uniqueIdentifier(program, 'cssxMigrate');
  const recipes = analyzeCvaRecipes(program, source, cvaBindings, localName, diagnostics);
  const migratedClassExpressions = new Set<Node>();
  const migratedCvaCalls = new Set(recipes.flatMap((recipe) => (recipe.supported && recipe.call ? [recipe.call] : [])));
  let transformed = 0;
  let needsCssx = false;

  walk(program, [], (node) => {
    if (node.type === 'VariableDeclarator') {
      const recipe = recipes.find((candidate) => candidate.declaration === node);
      if (recipe?.supported && recipe.call && recipe.name) {
        edits.push({
          start: recipe.call.start ?? 0,
          end: recipe.call.end ?? 0,
          text: recipe.definition,
        });
        needsCssx = true;
        transformed += 1;
      }
      return;
    }
    if (node.type !== 'JSXAttribute' || identifier(node.name) !== 'className' || !isNode(node.value)) {
      return;
    }
    let expression: Node | undefined;
    const isDirectJsxString = node.value.type === 'Literal' || node.value.type === 'StringLiteral';
    if (isDirectJsxString) {
      expression = node.value;
    } else if (node.value.type === 'JSXExpressionContainer' && isNode(node.value.expression)) {
      expression = node.value.expression;
    }
    if (!expression) {
      return;
    }
    if (isAlreadyMigrated(expression, cssxNamespaces)) {
      return;
    }

    const cvaUse = recipes.find((recipe) => recipe.supported && isRecipeCall(expression!, recipe.name));
    if (cvaUse?.name) {
      migratedClassExpressions.add(expression);
      edits.push({
        start: expression.start ?? 0,
        end: expression.end ?? 0,
        text: `${localName}.props(${source.slice(expression.start, expression.end)}).className`,
      });
      needsCssx = true;
      transformed += 1;
      return;
    }

    const replacement = rewriteClassExpression(expression, source, helperBindings);
    if (replacement === null) {
      const helper = expression.type === 'CallExpression' ? callName(expression.callee) : '';
      const code = helper ? 'CSSX_MIGRATE_HELPER' : 'CSSX_MIGRATE_DYNAMIC';
      diagnostics.push(
        diagnostic(
          source,
          expression.start ?? 0,
          expression.end ?? expression.start ?? 0,
          code,
          helper
            ? `The ${helper}() call is not a statically supported class helper; it was left unchanged.`
            : 'This className value contains runtime or ambiguous input; it was left unchanged.',
          helper
            ? 'Keep this helper in host code or rewrite the static branches with sx() or variants().'
            : 'Move static utility branches into sx() or variants(), and keep runtime classes in a separate className expression.',
        ),
      );
      return;
    }
    edits.push({
      start: expression.start ?? 0,
      end: expression.end ?? 0,
      text: isDirectJsxString ? `{${localName}.sx(${replacement})}` : `${localName}.sx(${replacement})`,
    });
    migratedClassExpressions.add(expression);
    needsCssx = true;
    transformed += 1;
  });

  edits.push(
    ...removeSafeHelperImports(
      program,
      source,
      helperBindings,
      cvaBindings,
      migratedClassExpressions,
      migratedCvaCalls,
    ),
  );

  let code = applyEdits(source, edits);
  if (needsCssx) {
    code = insertCssxImport(code, filename, importSource, localName);
  }
  return { code, changed: code !== source, transformed, diagnostics };
}

function analyzeCvaRecipes(
  program: Node,
  source: string,
  bindings: ReadonlyMap<string, string>,
  localName: string,
  diagnostics: MigrationDiagnostic[],
): Array<{ declaration: Node; call: Node | null; name: string | null; definition: string; supported: boolean }> {
  const recipes: Array<{
    declaration: Node;
    call: Node | null;
    name: string | null;
    definition: string;
    supported: boolean;
  }> = [];
  walk(program, [], (node, ancestors) => {
    if (node.type !== 'VariableDeclarator' || !isNode(node.id) || node.id.type !== 'Identifier' || !isNode(node.init)) {
      return;
    }
    const call = node.init;
    if (call.type !== 'CallExpression' || !isNode(call.callee) || bindings.get(identifier(call.callee)) !== 'cva') {
      return;
    }
    const name = identifier(node.id);
    const args = arrayNodes(call.arguments);
    const base = args[0];
    const config = args[1];
    const validBase = !base || isStaticString(base);
    const validConfig =
      !config || (config.type === 'ObjectExpression' && arrayNodes(config.properties).every(isSupportedCvaProperty));
    const uses = recipeUses(program, name);
    const exported =
      ancestors.at(-1)?.type === 'VariableDeclaration' &&
      (ancestors.at(-2)?.type === 'ExportNamedDeclaration' || ancestors.at(-2)?.type === 'ExportDefaultDeclaration');
    const supported = Boolean(
      name &&
      !exported &&
      args.length <= 2 &&
      validBase &&
      validConfig &&
      uses.length > 0 &&
      uses.every((use) => use.supported),
    );
    if (!supported) {
      diagnostics.push(
        diagnostic(
          source,
          call.start ?? 0,
          call.end ?? call.start ?? 0,
          'CSSX_MIGRATE_CVA',
          `CVA recipe ${name || '(unknown)'} has an unsupported shape or non-className use; it was left unchanged.`,
          'Use a static base string and variants/defaultVariants/compoundVariants object, then pass the recipe result to cssx.props().',
        ),
      );
      recipes.push({ declaration: node, call: null, name, definition: '', supported: false });
      return;
    }
    const baseProperty = base ? `base: ${source.slice(base.start, base.end)}, ` : '';
    const configProperties = config
      ? arrayNodes(config.properties)
          .map((property) => source.slice(property.start, property.end))
          .join(', ')
      : '';
    recipes.push({
      declaration: node,
      call,
      name,
      definition: `${localName}.variants({ ${baseProperty}${configProperties} })`,
      supported: true,
    });
  });
  return recipes;
}

interface RecipeUse {
  readonly supported: boolean;
}

function recipeUses(program: Node, name: string): RecipeUse[] {
  const uses: RecipeUse[] = [];
  walk(program, [], (node, ancestors) => {
    if (node.type !== 'Identifier' || identifier(node) !== name || ancestors.at(-1)?.type === 'VariableDeclarator') {
      return;
    }
    const parent = ancestors.at(-1);
    if (parent?.type === 'CallExpression' && parent.callee === node) {
      const attribute = ancestors.at(-3);
      const container = ancestors.at(-2);
      uses.push({
        supported:
          container?.type === 'JSXExpressionContainer' &&
          attribute?.type === 'JSXAttribute' &&
          identifier(attribute.name) === 'className',
      });
      return;
    }
    uses.push({ supported: false });
  });
  return uses;
}

function isSupportedCvaProperty(property: Node): boolean {
  if (property.type !== 'Property' || property.computed || property.method || property.kind !== 'init') {
    return false;
  }
  const key = propertyName(property.key);
  return key === 'variants' || key === 'defaultVariants' || key === 'compoundVariants';
}

function rewriteClassExpression(node: Node, source: string, helpers: ReadonlyMap<string, string>): string | null {
  if (isStaticString(node) || isStaticFalse(node) || isStaticNull(node)) {
    return source.slice(node.start, node.end);
  }
  if (node.type === 'ArrayExpression') {
    const elements = arrayNodes(node.elements);
    if (
      elements.length !== arrayNodes(node.elements).length ||
      elements.some((element) => rewriteClassExpression(element, source, helpers) === null)
    ) {
      return null;
    }
    return source.slice(node.start, node.end);
  }
  if (node.type === 'ConditionalExpression' && isNode(node.consequent) && isNode(node.alternate)) {
    return rewriteClassExpression(node.consequent, source, helpers) !== null &&
      rewriteClassExpression(node.alternate, source, helpers) !== null
      ? source.slice(node.start, node.end)
      : null;
  }
  if (node.type === 'LogicalExpression' && node.operator === '&&' && isNode(node.right)) {
    return rewriteClassExpression(node.right, source, helpers) === null ? null : source.slice(node.start, node.end);
  }
  if (node.type === 'ParenthesizedExpression' && isNode(node.expression)) {
    return rewriteClassExpression(node.expression, source, helpers) === null
      ? null
      : source.slice(node.start, node.end);
  }
  if (node.type === 'CallExpression' && isNode(node.callee)) {
    const importedHelper = helpers.get(identifier(node.callee));
    if (!importedHelper || node.callee.type !== 'Identifier') {
      return null;
    }
    const inputs: string[] = [];
    for (const argument of arrayNodes(node.arguments)) {
      if (argument.type === 'SpreadElement') {
        return null;
      }
      if (argument.type === 'ObjectExpression') {
        for (const property of arrayNodes(argument.properties)) {
          if (
            property.type !== 'Property' ||
            property.computed ||
            property.kind !== 'init' ||
            !isNode(property.value)
          ) {
            return null;
          }
          const key = propertyName(property.key);
          if (key === null) {
            return null;
          }
          const keyText = JSON.stringify(key);
          inputs.push(`Boolean(${source.slice(property.value.start, property.value.end)}) && ${keyText}`);
        }
        continue;
      }
      const input = rewriteClassExpression(argument, source, helpers);
      if (input === null) {
        return null;
      }
      inputs.push(input);
    }
    return inputs.join(', ');
  }
  return null;
}

function importedBindings(program: Node, modules: ReadonlyMap<string, string>): Map<string, string> {
  const bindings = new Map<string, string>();
  const shadowed = locallyDeclaredNames(program);
  for (const statement of arrayNodes(program.body)) {
    if (
      statement.type !== 'ImportDeclaration' ||
      !isNode(statement.source) ||
      typeof statement.source.value !== 'string'
    ) {
      continue;
    }
    const moduleName = modules.get(statement.source.value);
    if (!moduleName) {
      continue;
    }
    for (const specifier of arrayNodes(statement.specifiers)) {
      if (!isNode(specifier.local)) {
        continue;
      }
      const imported: string =
        specifier.type === 'ImportSpecifier' && isNode(specifier.imported)
          ? identifier(specifier.imported)
          : moduleName;
      const localName = identifier(specifier.local);
      if ((imported === moduleName || moduleName === 'classnames') && !shadowed.has(localName)) {
        bindings.set(localName, moduleName);
      }
    }
  }
  return bindings;
}

function removeSafeHelperImports(
  program: Node,
  source: string,
  helperBindings: ReadonlyMap<string, string>,
  cvaBindings: ReadonlyMap<string, string>,
  migratedClassExpressions: ReadonlySet<Node>,
  migratedCvaCalls: ReadonlySet<Node>,
): Edit[] {
  const edits: Edit[] = [];
  for (const declaration of arrayNodes(program.body)) {
    if (declaration.type !== 'ImportDeclaration') {
      continue;
    }
    const specifiers = arrayNodes(declaration.specifiers);
    if (specifiers.length !== 1 || !isNode(specifiers[0]!.local)) {
      continue;
    }
    const specifier = specifiers[0]!;
    const localName = identifier(specifier.local);
    if (!helperBindings.has(localName) && !cvaBindings.has(localName)) {
      continue;
    }
    let safeToRemove = true;
    let references = 0;
    walk(program, [], (node, ancestors) => {
      if (node.type !== 'Identifier' || identifier(node) !== localName) {
        return;
      }
      if (node === specifier.local || node === specifier.imported) {
        return;
      }
      references += 1;
      const parent = ancestors.at(-1);
      if (parent?.type === 'CallExpression' && parent.callee === node && migratedCvaCalls.has(parent)) {
        return;
      }
      if (parent?.type === 'CallExpression' && parent.callee === node) {
        const expressionContainer = [...ancestors]
          .reverse()
          .find((ancestor) => ancestor.type === 'JSXExpressionContainer');
        const expression =
          expressionContainer && isNode(expressionContainer.expression) ? expressionContainer.expression : null;
        if (expression && migratedClassExpressions.has(expression)) {
          return;
        }
      }
      safeToRemove = false;
    });
    if (!safeToRemove || references === 0) {
      continue;
    }
    let end = declaration.end ?? declaration.start ?? 0;
    if (source[end] === '\r' && source[end + 1] === '\n') {
      end += 2;
    } else if (source[end] === '\n') {
      end += 1;
    }
    edits.push({ start: declaration.start ?? 0, end, text: '' });
  }
  return edits;
}

function locallyDeclaredNames(program: Node): ReadonlySet<string> {
  const names = new Set<string>();
  walk(program, [], (node) => {
    if (node.type === 'VariableDeclarator') {
      collectPatternNames(node.id, names);
    } else if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      collectPatternNames(node.id, names);
      for (const parameter of arrayNodes(node.params)) {
        collectPatternNames(parameter.type === 'FormalParameter' ? parameter.pattern : parameter, names);
      }
    } else if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
      collectPatternNames(node.id, names);
    } else if (node.type === 'CatchClause') {
      collectPatternNames(node.param, names);
    }
  });
  return names;
}

function collectPatternNames(pattern: unknown, names: Set<string>): void {
  if (!isNode(pattern)) {
    return;
  }
  if (pattern.type === 'Identifier' && typeof pattern.name === 'string') {
    names.add(pattern.name);
  } else if (
    pattern.type === 'RestElement' ||
    pattern.type === 'AssignmentPattern' ||
    pattern.type === 'TSParameterProperty'
  ) {
    collectPatternNames(pattern.argument ?? pattern.left ?? pattern.parameter, names);
  } else if (pattern.type === 'ObjectPattern') {
    for (const property of arrayNodes(pattern.properties)) {
      collectPatternNames(property.value ?? property.argument, names);
    }
  } else if (pattern.type === 'ArrayPattern') {
    for (const element of Array.isArray(pattern.elements) ? pattern.elements : []) {
      collectPatternNames(element, names);
    }
  }
}

function importedNamespaceBindings(program: Node, importSource: string): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of arrayNodes(program.body)) {
    if (
      statement.type !== 'ImportDeclaration' ||
      !isNode(statement.source) ||
      statement.source.value !== importSource
    ) {
      continue;
    }
    for (const specifier of arrayNodes(statement.specifiers)) {
      if (specifier.type === 'ImportNamespaceSpecifier' && isNode(specifier.local)) {
        names.add(identifier(specifier.local));
      }
    }
  }
  return names;
}

function insertCssxImport(source: string, filename: string, importSource: string, localName: string): string {
  const parsed = parseSync(filename, source, { sourceType: 'module' });
  if (parsed.errors.length > 0) {
    throw new Error('The migration output could not be reparsed before adding its CSSX import.');
  }
  const program = parsed.program as unknown as Node;
  const insertion = importInsertion(program, source);
  const prefix = insertion > 0 && source[insertion - 1] !== '\n' ? '\n' : '';
  return applyEdits(source, [
    {
      start: insertion,
      end: insertion,
      text: `${prefix}import * as ${localName} from ${JSON.stringify(importSource)};\n`,
    },
  ]);
}

function importInsertion(program: Node, source: string): number {
  const body = arrayNodes(program.body);
  const imports = body.filter((node) => node.type === 'ImportDeclaration');
  if (imports.length > 0) {
    return imports.at(-1)!.end ?? 0;
  }
  let insertion = 0;
  for (const statement of body) {
    if (
      statement.type !== 'ExpressionStatement' ||
      !isNode(statement.expression) ||
      !isStaticString(statement.expression)
    ) {
      break;
    }
    insertion = statement.end ?? insertion;
  }
  if (insertion === 0 && source.startsWith('#!')) {
    const newline = source.indexOf('\n');
    return newline < 0 ? source.length : newline + 1;
  }
  if (insertion === 0 && body.length > 0) {
    return body[0]!.start ?? 0;
  }
  return insertion;
}

function isAlreadyMigrated(node: Node, namespaces: ReadonlySet<string>): boolean {
  if (node.type === 'CallExpression' && isNode(node.callee) && isCssxMember(node.callee, 'sx', namespaces)) {
    return true;
  }
  return (
    node.type === 'MemberExpression' &&
    propertyName(node.property) === 'className' &&
    isNode(node.object) &&
    node.object.type === 'CallExpression' &&
    isNode(node.object.callee) &&
    isCssxMember(node.object.callee, 'props', namespaces)
  );
}

function isCssxMember(node: Node, member: string, namespaces: ReadonlySet<string>): boolean {
  return (
    (node.type === 'MemberExpression' || node.type === 'StaticMemberExpression') &&
    !node.computed &&
    propertyName(node.property) === member &&
    isNode(node.object) &&
    node.object.type === 'Identifier' &&
    namespaces.has(identifier(node.object))
  );
}

function uniqueIdentifier(program: Node, preferred: string): string {
  const names = new Set<string>();
  walk(program, [], (node) => {
    if (node.type === 'Identifier' && typeof node.name === 'string') {
      names.add(node.name);
    }
  });
  let name = preferred;
  let suffix = 2;
  while (names.has(name)) {
    name = `${preferred}${suffix}`;
    suffix += 1;
  }
  return name;
}

function isRecipeCall(node: Node, name: string | null): boolean {
  return Boolean(
    name &&
    node.type === 'CallExpression' &&
    isNode(node.callee) &&
    node.callee.type === 'Identifier' &&
    identifier(node.callee) === name,
  );
}

function isStaticString(node: Node): boolean {
  return (
    ((node.type === 'Literal' || node.type === 'StringLiteral') && typeof node.value === 'string') ||
    (node.type === 'TemplateLiteral' && arrayNodes(node.expressions).length === 0)
  );
}

function isStaticFalse(node: Node): boolean {
  return node.type === 'Literal' && node.value === false;
}

function isStaticNull(node: Node): boolean {
  return node.type === 'Literal' && node.value === null;
}

function propertyName(node: unknown): string | null {
  if (!isNode(node)) {
    return null;
  }
  if (node.type === 'Identifier' && typeof node.name === 'string') {
    return node.name;
  }
  if ((node.type === 'Literal' || node.type === 'StringLiteral') && typeof node.value === 'string') {
    return node.value;
  }
  return null;
}

function callName(node: unknown): string {
  return isNode(node) && node.type === 'Identifier' && typeof node.name === 'string' ? node.name : '';
}

function identifier(node: unknown): string {
  return isNode(node) && (node.type === 'Identifier' || node.type === 'JSXIdentifier') && typeof node.name === 'string'
    ? node.name
    : '';
}

function diagnostic(
  source: string,
  start: number,
  end: number,
  code: MigrationDiagnostic['code'],
  message: string,
  followUp: string,
): MigrationDiagnostic {
  const safeStart = Math.max(0, Math.min(start, source.length));
  const before = source.slice(0, safeStart);
  const line = before.split('\n').length;
  const lineStart = before.lastIndexOf('\n') + 1;
  return {
    code,
    message,
    start: safeStart,
    end: Math.max(safeStart, end),
    line,
    column: safeStart - lineStart + 1,
    followUp,
  };
}

function applyEdits(source: string, edits: readonly Edit[]): string {
  const sorted = [...edits].sort((left, right) => right.start - left.start || right.end - left.end);
  let code = source;
  let boundary = source.length + 1;
  for (const edit of sorted) {
    if (edit.start < 0 || edit.end < edit.start || edit.end > source.length || edit.end > boundary) {
      throw new Error('Migration produced overlapping or invalid source edits.');
    }
    code = `${code.slice(0, edit.start)}${edit.text}${code.slice(edit.end)}`;
    boundary = edit.start;
  }
  return code;
}

function walk(node: Node, ancestors: readonly Node[], visit: (node: Node, ancestors: readonly Node[]) => void): void {
  visit(node, ancestors);
  const next = [...ancestors, node];
  for (const [key, value] of Object.entries(node)) {
    if (ignoredKeys.has(key)) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const child of value) {
        if (isNode(child)) {
          walk(child, next, visit);
        }
      }
    } else if (isNode(value)) {
      walk(value, next, visit);
    }
  }
}

function arrayNodes(value: unknown): Node[] {
  return Array.isArray(value) ? value.filter(isNode) : [];
}

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';
}

/** Internal parser helpers exposed from source for exhaustive unit coverage. */
export const migrateInternals = {
  migrateSourceWithParser,
  analyzeCvaRecipes,
  recipeUses,
  isSupportedCvaProperty,
  rewriteClassExpression,
  importedBindings,
  removeSafeHelperImports,
  locallyDeclaredNames,
  collectPatternNames,
  importedNamespaceBindings,
  insertCssxImport,
  importInsertion,
  isAlreadyMigrated,
  isCssxMember,
  uniqueIdentifier,
  isRecipeCall,
  isStaticString,
  isStaticFalse,
  isStaticNull,
  propertyName,
  callName,
  identifier,
  diagnostic,
  applyEdits,
  walk,
  arrayNodes,
  isNode,
};
