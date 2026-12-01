import {
  describeUtilityRecipe,
  evaluateCssxPolicy,
  parseTheme,
  splitCandidateList,
  validateCssxPolicy,
  validateUtilityCandidate,
} from '@cssxio/compiler';
import { realpathSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defaultIgnored, readIgnorePatterns, resolveFiles, runCli } from './cli';
import { analyzeCssxSource, type CssxSourceCandidate } from './format-source';
import { runMigrateCli } from './migrate-cli';

type Command = 'validate' | 'explain' | 'tokens' | 'inspect' | 'analyze';

interface AgentCliOptions {
  readonly command: Command;
  readonly positionals: readonly string[];
  readonly json: boolean;
  readonly help: boolean;
  readonly themePath?: string;
  readonly policyPath?: string;
  readonly importSource: string;
  readonly ignorePath: string;
}

interface AgentCliIo {
  readonly cwd?: string;
  readonly stdout?: (message: string) => void;
  readonly stderr?: (message: string) => void;
  readonly stat?: typeof stat;
}

interface Location {
  readonly start: { readonly line: number; readonly column: number };
  readonly end: { readonly line: number; readonly column: number };
}

interface CliDiagnostic {
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly file?: string;
  readonly range?: Location;
  readonly candidate?: string;
  readonly suggestion?: string;
}

interface SourceCandidate extends CssxSourceCandidate {
  readonly file: string;
  readonly range: Location;
}

/** Starts the read-only CSSX agent CLI only when this module is the process entry point. */
export function launchCssxCli(
  moduleUrl: string,
  scriptPath: string | undefined,
  arguments_: readonly string[],
  setExitCode: (code: number) => void,
): Promise<void> | undefined {
  if (!scriptPath) {
    return undefined;
  }
  try {
    if (realpathSync(fileURLToPath(moduleUrl)) !== realpathSync(scriptPath)) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return runCssxCli(arguments_)
    .then((exitCode) => {
      setExitCode(exitCode);
    })
    .catch((error: unknown) => {
      console.error(error);
      setExitCode(2);
    });
}

/** Executes CSSX inspection commands. Every command in this CLI is read-only. */
export async function runCssxCli(arguments_: readonly string[], io: AgentCliIo = {}): Promise<number> {
  const cwd = resolve(io.cwd ?? process.cwd());
  const stdout = io.stdout ?? console.log;
  const stderr = io.stderr ?? console.error;

  if (arguments_[0] === 'format') {
    const formatArgs = arguments_.slice(1);
    const hasMode = formatArgs.some((argument) => argument === '--write' || argument === '--check');
    return runCli(hasMode ? formatArgs : ['--check', ...formatArgs], {
      cwd,
      log: stdout,
      ...(io.stat ? { stat: io.stat } : {}),
    });
  }
  if (arguments_[0] === 'migrate') {
    return runMigrateCli(arguments_.slice(1), { cwd, log: stdout, ...(io.stat ? { stat: io.stat } : {}) });
  }
  if (arguments_[0] === '--help' || arguments_[0] === '-h') {
    stdout(agentUsage());
    return 0;
  }

  let options: AgentCliOptions | undefined;
  try {
    options = parseAgentArguments(arguments_);
    if (options.help) {
      stdout(agentUsage());
      return 0;
    }
    return await runReadOnlyCommand(options, cwd, io, stdout);
  } catch (error) {
    const message = errorMessage(error);
    if (options?.json || arguments_.includes('--json')) {
      stdout(JSON.stringify(failureReport(options?.command ?? commandFromArgs(arguments_), message, 'cssx/cli-error')));
    } else {
      stderr(message);
    }
    return 2;
  }
}

async function runReadOnlyCommand(
  options: AgentCliOptions,
  cwd: string,
  io: AgentCliIo,
  stdout: (message: string) => void,
): Promise<number> {
  if (options.command === 'explain') {
    if (options.positionals.length !== 1) {
      throw new CliUsageError('cssx explain requires exactly one utility candidate.');
    }
  } else if (options.command === 'tokens') {
    if (options.positionals.length !== 0) {
      throw new CliUsageError('cssx tokens does not accept source paths.');
    }
  } else if (options.command === 'inspect') {
    if (options.positionals.length !== 1) {
      throw new CliUsageError('cssx inspect requires exactly one source file.');
    }
  }

  const { theme, policy } = await loadProjectContext(options, cwd);
  if (options.command === 'tokens') {
    const report = {
      schemaVersion: 1,
      command: 'tokens',
      theme: { mode: theme.mode, prefix: theme.prefix },
      tokens: Object.entries(theme.tokens)
        .sort(([left], [right]) => compare(left, right))
        .map(([name, value]) => ({ name, value })),
    };
    emit(report, options.json, stdout);
    return 0;
  }
  if (options.command === 'explain') {
    const candidate = options.positionals[0]!;
    const parsedCandidates = splitCandidateList(candidate);
    if (parsedCandidates.length !== 1 || parsedCandidates[0] !== candidate) {
      throw new CliUsageError('cssx explain accepts exactly one utility candidate, not a utility list.');
    }
    try {
      validateUtilityCandidate(candidate, theme);
      const recipe = describeUtilityRecipe(candidate, theme);
      const report = {
        schemaVersion: 1,
        command: 'explain',
        candidate,
        declarations: recipe.atoms.flatMap((atom) => atom.map(({ property, value }) => ({ property, value }))),
        resources: recipe.resources,
        diagnostics: [],
      };
      emit(report, options.json, stdout);
      return 0;
    } catch (error) {
      const report = {
        schemaVersion: 1,
        command: 'explain',
        candidate,
        declarations: [],
        diagnostics: [diagnostic('cssx/unsupported-utility', 'warning', errorMessage(error), { candidate })],
      };
      emit(report, options.json, stdout);
      return 1;
    }
  }

  const paths = await resolveCommandFiles(options, cwd, io);
  const inspected = await inspectFiles(paths, cwd, options, theme, policy);
  const diagnostics = inspected.diagnostics;

  if (options.command === 'validate') {
    const errors = diagnostics.filter(({ severity }) => severity === 'error').length;
    const warnings = diagnostics.length - errors;
    const report = {
      schemaVersion: 1,
      command: 'validate',
      files: inspected.files.map(({ file, candidates }) => ({ file, candidates: candidates.length })),
      diagnostics,
      policy: {
        schemaVersion: inspected.policyReport.schemaVersion,
        suppressions: inspected.policyReport.suppressions,
        summary: inspected.policyReport.summary,
      },
      summary: {
        filesChecked: inspected.files.length,
        candidatesChecked: inspected.candidates.length,
        errors,
        warnings,
      },
    };
    emit(report, options.json, stdout, renderDiagnostics(diagnostics));
    return hasBlockingFindings(diagnostics) ? 1 : 0;
  }

  if (options.command === 'inspect') {
    const report = {
      schemaVersion: 1,
      command: 'inspect',
      files: inspected.files.map(({ file, candidates }) => ({
        file,
        candidates: candidates.map((item) => inspectCandidate(item, theme)),
      })),
      diagnostics,
      summary: {
        filesChecked: inspected.files.length,
        candidatesChecked: inspected.candidates.length,
        errors: diagnostics.filter(({ severity }) => severity === 'error').length,
        warnings: diagnostics.filter(({ severity }) => severity === 'warning').length,
      },
    };
    emit(report, options.json, stdout, renderDiagnostics(diagnostics));
    return hasBlockingFindings(diagnostics) ? 1 : 0;
  }

  const counts = new Map<string, number>();
  for (const candidate of inspected.candidates) {
    counts.set(candidate.candidate, (counts.get(candidate.candidate) ?? 0) + 1);
  }
  const repeatedCandidates = [...counts]
    .filter(([, occurrences]) => occurrences > 1)
    .sort(([left], [right]) => compare(left, right))
    .map(([candidate, occurrences]) => ({ candidate, occurrences }));
  const report = {
    schemaVersion: 1,
    command: 'analyze',
    analysis: {
      staticCandidates: inspected.candidates.length,
      uniqueCandidates: counts.size,
      repeatedCandidates,
      unsupportedCandidates: [
        ...new Set(
          diagnostics
            .filter(({ code }) => code === 'cssx/unsupported-utility')
            .map(({ candidate }) => candidate)
            .filter((candidate): candidate is string => typeof candidate === 'string'),
        ),
      ].sort(compare),
      method: 'static candidate frequency; no CSS byte or runtime savings are estimated',
    },
    diagnostics,
    summary: {
      filesChecked: inspected.files.length,
      candidatesChecked: inspected.candidates.length,
      errors: diagnostics.filter(({ severity }) => severity === 'error').length,
      warnings: diagnostics.filter(({ severity }) => severity === 'warning').length,
    },
  };
  emit(report, options.json, stdout, renderDiagnostics(diagnostics));
  return hasBlockingFindings(diagnostics) ? 1 : 0;
}

async function loadProjectContext(options: AgentCliOptions, cwd: string) {
  let themeSource = '';
  if (options.themePath) {
    themeSource = await readFile(resolve(cwd, options.themePath), 'utf8');
  }
  let theme;
  try {
    theme = parseTheme(themeSource);
  } catch (error) {
    throw new CliConfigurationError(`Could not parse CSSX theme: ${errorMessage(error)}`);
  }

  let policy: unknown = {};
  if (options.policyPath) {
    try {
      policy = JSON.parse(await readFile(resolve(cwd, options.policyPath), 'utf8')) as unknown;
    } catch (error) {
      throw new CliConfigurationError(`Could not read CSSX policy JSON: ${errorMessage(error)}`);
    }
    const issues = validateCssxPolicy(policy);
    if (issues.length > 0) {
      throw new CliConfigurationError(
        `Invalid CSSX policy: ${issues.map(({ path, message }) => `${path} ${message}`).join('; ')}`,
      );
    }
  }
  return { theme, policy };
}

async function resolveCommandFiles(options: AgentCliOptions, cwd: string, io: AgentCliIo): Promise<string[]> {
  const requestedPaths =
    options.command === 'inspect' ? options.positionals : options.positionals.length > 0 ? options.positionals : ['.'];
  if (options.command === 'inspect') {
    const filename = resolve(cwd, requestedPaths[0]!);
    const info = await (io.stat ?? stat)(filename);
    if (!info.isFile()) {
      throw new CliUsageError(`cssx inspect expects a source file: ${requestedPaths[0]}`);
    }
    if (!isSourceFile(filename)) {
      throw new CliUsageError(`cssx inspect supports JavaScript and TypeScript source files: ${requestedPaths[0]}`);
    }
    return [filename];
  }
  const ignoreFile = resolve(cwd, options.ignorePath);
  const ignored = [...defaultIgnored, ...(await readIgnorePatterns(ignoreFile))];
  const files = await resolveFiles(requestedPaths, cwd, ignored, io.stat ?? stat);
  const sourceFiles = files.filter(isSourceFile);
  if (sourceFiles.length === 0) {
    throw new CliUsageError('No source files matched the requested paths.');
  }
  return sourceFiles;
}

async function inspectFiles(
  paths: readonly string[],
  cwd: string,
  options: AgentCliOptions,
  theme: ReturnType<typeof parseTheme>,
  policy: unknown,
) {
  const files: { file: string; candidates: SourceCandidate[] }[] = [];
  const candidates: SourceCandidate[] = [];
  const diagnostics: CliDiagnostic[] = [];

  for (const filename of paths) {
    const source = await readFile(filename, 'utf8');
    const relativeFile = relative(cwd, filename).split(sep).join('/');
    const analysis = analyzeCssxSource(source, { filename, importSource: options.importSource });
    for (const issue of analysis.diagnostics) {
      diagnostics.push(
        diagnostic('cssx/source-parse', 'error', issue.message, {
          file: relativeFile,
          range: sourceIssueRange(source, issue),
        }),
      );
    }
    const fileCandidates = analysis.candidates.map((item) => ({
      ...item,
      file: relativeFile,
      range: rangeAtOffsets(source, item.start, item.end),
    }));
    files.push({ file: relativeFile, candidates: fileCandidates });
    candidates.push(...fileCandidates);
    for (const candidate of fileCandidates) {
      try {
        validateUtilityCandidate(candidate.candidate, theme);
      } catch (error) {
        diagnostics.push(
          diagnostic(
            'cssx/unsupported-utility',
            'warning',
            `CSSX does not compile ${JSON.stringify(candidate.candidate)} for this theme. It passes through as a runtime class. ${errorMessage(error)}`,
            { file: candidate.file, range: candidate.range, candidate: candidate.candidate },
          ),
        );
      }
    }
  }

  const policyReport = evaluateCssxPolicy({
    candidates: candidates.map(({ candidate, file, range }) => ({
      candidate,
      location: {
        source: file,
        line: range.start.line,
        column: range.start.column,
        endLine: range.end.line,
        endColumn: range.end.column,
      },
    })),
    policy: policy as Parameters<typeof evaluateCssxPolicy>[0]['policy'],
    theme,
  });
  for (const finding of policyReport.diagnostics) {
    // Every policy input above has a workspace path and complete zero-based range.
    const location = finding.location!;
    const file = location.source!;
    const range = {
      start: { line: location.line!, column: location.column! },
      end: { line: location.endLine!, column: location.endColumn! },
    };
    diagnostics.push(
      diagnostic(finding.ruleId, finding.severity, finding.message, {
        candidate: finding.candidate,
        file,
        range,
        suggestion: finding.replacement,
      }),
    );
  }
  diagnostics.sort(compareDiagnostics);
  return { files, candidates, diagnostics, policyReport };
}

function inspectCandidate(candidate: SourceCandidate, theme: ReturnType<typeof parseTheme>) {
  try {
    validateUtilityCandidate(candidate.candidate, theme);
    const recipe = describeUtilityRecipe(candidate.candidate, theme);
    return {
      candidate: candidate.candidate,
      range: candidate.range,
      valid: true,
      declarations: recipe.atoms.flatMap((atom) => atom.map(({ property, value }) => ({ property, value }))),
    };
  } catch (error) {
    return { candidate: candidate.candidate, range: candidate.range, valid: false, reason: errorMessage(error) };
  }
}

function parseAgentArguments(arguments_: readonly string[]): AgentCliOptions {
  const commandValue = arguments_[0];
  if (!commandValue) {
    throw new CliUsageError('Choose a command: validate, explain, tokens, inspect, or analyze.');
  }
  if (!['validate', 'explain', 'tokens', 'inspect', 'analyze'].includes(commandValue)) {
    throw new CliUsageError(`Unknown CSSX command: ${commandValue}`);
  }
  const positionals: string[] = [];
  let json = false;
  let help = false;
  let themePath: string | undefined;
  let policyPath: string | undefined;
  let importSource = '@cssxio/cssx';
  let ignorePath = '.cssxformatignore';

  for (let index = 1; index < arguments_.length; index += 1) {
    const argument = arguments_[index]!;
    if (argument === '--json') {
      json = true;
    } else if (argument === '--help' || argument === '-h') {
      help = true;
    } else if (
      argument === '--theme' ||
      argument === '--policy' ||
      argument === '--import-source' ||
      argument === '--ignore-path'
    ) {
      const value = arguments_[index + 1];
      if (!value || value.startsWith('-')) {
        throw new CliUsageError(`${argument} requires a value.`);
      }
      if (argument === '--theme') {
        themePath = value;
      } else if (argument === '--policy') {
        policyPath = value;
      } else if (argument === '--import-source') {
        importSource = value;
      } else {
        ignorePath = value;
      }
      index += 1;
    } else if (argument.startsWith('--theme=')) {
      themePath = requiredEqualsValue(argument, '--theme');
    } else if (argument.startsWith('--policy=')) {
      policyPath = requiredEqualsValue(argument, '--policy');
    } else if (argument.startsWith('--import-source=')) {
      importSource = requiredEqualsValue(argument, '--import-source');
    } else if (argument.startsWith('--ignore-path=')) {
      ignorePath = requiredEqualsValue(argument, '--ignore-path');
    } else if (argument.startsWith('-')) {
      throw new CliUsageError(`Unknown option: ${argument}`);
    } else {
      positionals.push(argument);
    }
  }
  return { command: commandValue as Command, positionals, json, help, themePath, policyPath, importSource, ignorePath };
}

function requiredEqualsValue(argument: string, flag: string): string {
  const value = argument.slice(flag.length + 1);
  if (!value) {
    throw new CliUsageError(`${flag} requires a value.`);
  }
  return value;
}

function rangeAtOffsets(source: string, start: number, end: number): Location {
  return { start: offsetPosition(source, start), end: offsetPosition(source, end) };
}

function sourceIssueRange(source: string, issue: { readonly start?: number; readonly end?: number }): Location {
  const start = typeof issue.start === 'number' ? issue.start : 0;
  const end = typeof issue.end === 'number' ? issue.end : start;
  return rangeAtOffsets(source, start, end);
}

function offsetPosition(source: string, offset: number): { line: number; column: number } {
  let line = 0;
  let lineStart = 0;
  for (let index = 0; index < Math.min(offset, source.length); index += 1) {
    const character = source[index]!;
    if (character === '\r') {
      if (source[index + 1] === '\n') {
        index += 1;
      }
      line += 1;
      lineStart = index + 1;
    } else if (character === '\n') {
      line += 1;
      lineStart = index + 1;
    }
  }
  return { line, column: Math.max(0, offset - lineStart) };
}

function diagnostic(
  code: string,
  severity: 'error' | 'warning',
  message: string,
  details: {
    readonly file?: string;
    readonly range?: Location;
    readonly candidate?: string;
    readonly suggestion?: string;
  } = {},
): CliDiagnostic {
  return { code, severity, message, ...details };
}

function failureReport(command: Command | undefined, message: string, code: string) {
  return {
    schemaVersion: 1,
    ...(command ? { command } : {}),
    diagnostics: [diagnostic(code, 'error', message)],
    summary: { errors: 1, warnings: 0 },
  };
}

function emit(report: unknown, json: boolean, stdout: (message: string) => void, human = ''): void {
  if (json) {
    stdout(JSON.stringify(report));
  } else if (human) {
    stdout(human);
  } else {
    stdout(JSON.stringify(report, null, 2));
  }
}

function renderDiagnostics(diagnostics: readonly CliDiagnostic[]): string {
  return diagnostics
    .map(({ file, range, severity, code, message }) => {
      const location = range ? `${range.start.line + 1}:${range.start.column + 1}: ` : '';
      return `${file ? `${file}:` : ''}${location}${severity} ${code}: ${message}`;
    })
    .join('\n');
}

function hasBlockingFindings(diagnostics: readonly CliDiagnostic[]): boolean {
  return diagnostics.some(({ code, severity }) => severity === 'error' || code === 'cssx/unsupported-utility');
}

function isSourceFile(filename: string): boolean {
  return /\.(?:[cm]?[jt]sx?)$/i.test(filename);
}

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function commandFromArgs(arguments_: readonly string[]): Command | undefined {
  const command = arguments_[0];
  return ['validate', 'explain', 'tokens', 'inspect', 'analyze'].includes(command ?? '')
    ? (command as Command)
    : undefined;
}

function agentUsage(): string {
  return [
    'Usage: cssx <command> [options]',
    '',
    'Read-only agent commands:',
    '  validate [path ...]   Validate static sx() candidates (defaults to the project source tree)',
    '  explain <candidate>   Show the CSS declarations for one utility',
    '  tokens                List theme tokens',
    '  inspect <source-file> Inspect candidates and declarations in one file',
    '  analyze [path ...]    Report repeated static candidates and unsupported utilities',
    '',
    'Options: --json, --theme <css-file>, --policy <json-file>, --import-source <specifier>, --ignore-path <file>',
    'Existing tools: cssx format [--write] [path ...], cssx migrate [migration options]',
  ].join('\n');
}

function compareDiagnostics(left: CliDiagnostic, right: CliDiagnostic): number {
  return (
    compare(String(left.file), String(right.file)) ||
    left.range!.start.line - right.range!.start.line ||
    left.range!.start.column - right.range!.start.column ||
    compare(left.code, right.code) ||
    compare(String(left.candidate), String(right.candidate))
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

class CliUsageError extends Error {}
class CliConfigurationError extends Error {}

function setProcessExitCode(exitCode: number): void {
  process.exitCode = exitCode;
}

export const agentCliInternals = {
  parseAgentArguments,
  rangeAtOffsets,
  sourceIssueRange,
  offsetPosition,
  hasBlockingFindings,
  agentUsage,
  commandFromArgs,
  requiredEqualsValue,
  errorMessage,
  diagnostic,
  failureReport,
  emit,
  renderDiagnostics,
  isSourceFile,
  compare,
  compareDiagnostics,
  setProcessExitCode,
  loadProjectContext,
  resolveCommandFiles,
  inspectFiles,
  inspectCandidate,
};

launchCssxCli(import.meta.url, process.argv[1], process.argv.slice(2), setProcessExitCode);
