import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const require = createRequire(import.meta.url);
const { provideDiagnostics } = require(join(root, 'packages/intellisense/src/provide-diagnostics.js'));
const { provideCompletionItems } = require(join(root, 'packages/intellisense/src/provide-completion-items.js'));
const { createProjectSnapshot } = require(join(root, 'packages/intellisense/src/project-resolver.js'));

const tokenCount = 24;
const callCount = 1_200;
const theme = [
  '@theme {',
  ...Array.from(
    { length: tokenCount },
    (_, index) => `  --color-project-${String(index).padStart(2, '0')}: #${index.toString(16).padStart(2, '0')}3456;`,
  ),
  '}',
  '@utility card-surface { border-radius: 0.75rem; }',
  '@custom-variant data-open (&:where([data-state="open"]));',
].join('\n');
const source = [
  "import { sx } from '@cssxio/cssx';",
  ...Array.from({ length: callCount }, (_, index) => {
    const color = String(index % tokenCount).padStart(2, '0');
    const unknown = index % 100 === 0 ? 'text-smm ' : '';
    return `const style${index} = sx('hover:bg-project-${color} ${unknown}text-sm card-surface');`;
  }),
].join('\n');
const document = createDocument(source);
const completionSource = "import { sx } from '@cssxio/cssx'; sx('bg-project-');";
const completionDocument = createDocument(completionSource);
const completionPosition = completionDocument.positionAt(
  completionSource.indexOf('bg-project-') + 'bg-project-'.length,
);
const editor = createEditor();

const themeBuildTimes = [];
let project;
for (let index = 0; index < 5; index += 1) {
  const started = performance.now();
  project = createProjectSnapshot(theme, { sourceUri: 'file:///synthetic/project/theme.css' });
  themeBuildTimes.push(performance.now() - started);
}

const diagnosticTimes = [];
let diagnosticCount = 0;
for (let index = 0; index < 9; index += 1) {
  const started = performance.now();
  diagnosticCount = provideDiagnostics(editor, document, project).length;
  diagnosticTimes.push(performance.now() - started);
}

const completionTimes = [];
let completionCount = 0;
for (let index = 0; index < 40; index += 1) {
  const started = performance.now();
  completionCount = provideCompletionItems(editor, completionDocument, completionPosition, project)?.length ?? 0;
  completionTimes.push(performance.now() - started);
}

const report = {
  formatVersion: 1,
  generatedAt: new Date().toISOString(),
  fixture: {
    workspaceRoots: 1,
    themeTokens: tokenCount,
    sourceFiles: 1,
    sourceStatements: callCount,
    cssxCalls: callCount,
    utilityCandidates: callCount * 3 + Math.ceil(callCount / 100),
  },
  results: {
    compilerThemeSnapshotMs: summarize(themeBuildTimes),
    diagnosticsColdMs: diagnosticTimes[0],
    diagnosticsWarmMs: summarize(diagnosticTimes.slice(1)),
    diagnosticsPerPass: diagnosticCount,
    completionQueryMs: summarize(completionTimes),
    completionCandidates: completionCount,
  },
};
const artifact = join(
  root,
  'docs/roadmap',
  `benchmark-intellisense-${new Date().toISOString().replaceAll(':', '-')}.json`,
);
await writeFile(artifact, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ ...report, artifact: artifact.slice(root.length + 1) }, null, 2));

function summarize(values) {
  const sorted = [...values].sort((left, right) => left - right);
  return {
    median: round(sorted[Math.floor(sorted.length / 2)] ?? 0),
    p95: round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0),
    min: round(sorted[0] ?? 0),
    max: round(sorted.at(-1) ?? 0),
  };
}

function round(value) {
  return Number(value.toFixed(3));
}

function createEditor() {
  return {
    DiagnosticSeverity: { Error: 1, Warning: 2 },
    Diagnostic: class Diagnostic {
      source;
      code;

      constructor(range, message, severity) {
        this.range = range;
        this.message = message;
        this.severity = severity;
      }
    },
    Range: class Range {
      constructor(start, end) {
        this.start = start;
        this.end = end;
      }
    },
    CompletionItem: class CompletionItem {
      insertText;
      range;
      detail;
      documentation;

      constructor(label, kind) {
        this.label = label;
        this.kind = kind;
      }
    },
    CompletionItemKind: { Color: 'color', Keyword: 'keyword', Value: 'value' },
    MarkdownString: class MarkdownString {
      constructor(value) {
        this.value = value;
      }
    },
    workspace: {
      getConfiguration: () => ({ get: (_name, fallback) => fallback }),
    },
  };
}

function createDocument(text) {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1);
  }
  return {
    uri: { path: '/synthetic/project/src/fixture.ts', toString: () => 'file:///synthetic/project/src/fixture.ts' },
    getText: () => text,
    positionAt(offset) {
      let low = 0;
      let high = starts.length;
      while (low + 1 < high) {
        const middle = (low + high) >>> 1;
        if (starts[middle] <= offset) low = middle;
        else high = middle;
      }
      return { line: low, character: offset - starts[low] };
    },
    offsetAt(position) {
      return (starts[position.line] ?? 0) + position.character;
    },
  };
}
