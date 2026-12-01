#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrateSource, type MigrationDiagnostic } from './migrate';

const extensions = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);
const ignoredDirectories = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  '.open-next',
  '.nuxt',
  '.svelte-kit',
  '.astro',
  '.vite',
  '.turbo',
  '.vercel',
  '.cache',
  '.output',
  'out',
  'target',
  'storybook-static',
]);

interface Options {
  readonly paths: string[];
  readonly mode: 'dry-run' | 'write';
  readonly from: string;
  readonly report: 'text' | 'json';
  readonly help: boolean;
}

export interface MigrateCliIo {
  readonly cwd?: string;
  readonly log?: (message: string) => void;
  readonly readFile?: (filename: string) => Promise<string>;
  readonly writeFile?: (filename: string, code: string) => Promise<void>;
  readonly stat?: (filename: string) => Promise<Awaited<ReturnType<typeof stat>>>;
  readonly readdir?: typeof readdir;
}

export interface MigrateFileReport {
  readonly file: string;
  readonly changed: boolean;
  readonly transformed: number;
  readonly diagnostics: readonly MigrationDiagnostic[];
}

/** Starts the migration CLI only when this module is the process entry point. */
export function launchMigrateCli(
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
  return runMigrateCli(arguments_)
    .then(setExitCode)
    .catch((error: unknown) => {
      console.error(error);
      setExitCode(2);
    });
}

/** Runs an explicit-path migration in dry-run mode unless --write is supplied. */
export async function runMigrateCli(arguments_: readonly string[], io: MigrateCliIo = {}): Promise<number> {
  const cwd = resolve(io.cwd ?? process.cwd());
  const log = io.log ?? console.log;
  let options: Options;
  try {
    options = parseArguments(arguments_);
  } catch (error) {
    log(error instanceof Error ? error.message : String(error));
    return 2;
  }
  if (options.help) {
    log(usage);
    return 0;
  }
  if (options.from !== 'tailwind') {
    log('Only --from tailwind is supported.');
    return 2;
  }
  if (options.paths.length === 0) {
    log('Provide one or more source files or directories. No project-wide scan runs by default.');
    return 2;
  }

  const read = io.readFile ?? (async (filename: string) => readFile(filename, 'utf8'));
  const write = io.writeFile ?? ((filename: string, code: string) => writeFile(filename, code));
  const statFile = io.stat ?? stat;
  const readDirectory = io.readdir ?? readdir;
  const files = await resolveSourceFiles(options.paths, cwd, statFile, readDirectory);
  const reports: MigrateFileReport[] = [];
  let parseFailures = 0;
  for (const filename of files) {
    const source = await read(filename);
    const result = migrateSource(source, { filename });
    const report = {
      file: relative(cwd, filename).split('\\').join('/'),
      changed: result.changed,
      transformed: result.transformed,
      diagnostics: result.diagnostics,
    };
    reports.push(report);
    parseFailures += result.diagnostics.filter((item) => item.code === 'CSSX_MIGRATE_PARSE').length;
    if (options.report === 'json') {
      continue;
    }
    for (const item of result.diagnostics) {
      log(`${report.file}:${item.line}:${item.column}: ${item.code}: ${item.message}`);
      log(`  Follow-up: ${item.followUp}`);
    }
    if (!result.changed) {
      continue;
    }
    if (options.mode === 'dry-run') {
      log(unifiedDiff(report.file, source, result.code));
    } else {
      await write(filename, result.code);
      log(`updated ${report.file}`);
    }
  }

  const summary = {
    mode: options.mode,
    filesScanned: reports.length,
    filesChanged: reports.filter((report) => report.changed).length,
    transformations: reports.reduce((total, report) => total + report.transformed, 0),
    diagnostics: reports.reduce((total, report) => total + report.diagnostics.length, 0),
    files: reports,
  };
  if (options.report === 'json') {
    log(JSON.stringify(summary, null, 2));
  } else {
    log(
      `${summary.filesScanned} files scanned; ${summary.filesChanged} changed; ${summary.transformations} transformations; ${summary.diagnostics} diagnostics (${options.mode}).`,
    );
    if (options.mode === 'dry-run' && summary.filesChanged > 0) {
      log(
        `Review the diff, then rerun with --write to apply: cssx-migrate --from tailwind --write ${options.paths.join(' ')}`,
      );
    }
  }
  return parseFailures > 0 ? 2 : 0;
}

const usage = `Usage: cssx-migrate --from tailwind [--dry-run | --write] [--report json] <file-or-directory ...>

Dry-run is the default. Only explicitly named files and directories are visited.
Supported forms: static JSX className strings, literal-only conditional/array
composition, imported clsx/classnames static arguments, and simple CVA recipes
used only as JSX className values. Unknown helpers and runtime class expressions
are reported with source locations and left unchanged.

Examples:
  cssx-migrate --from tailwind --dry-run src/components
  cssx-migrate --from tailwind --write src/Button.tsx`;

function parseArguments(arguments_: readonly string[]): Options {
  const paths: string[] = [];
  let mode: Options['mode'] = 'dry-run';
  let from = '';
  let report: Options['report'] = 'text';
  let help = false;
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index]!;
    if (argument === '--help' || argument === '-h') {
      help = true;
    } else if (argument === '--dry-run') {
      mode = 'dry-run';
    } else if (argument === '--write') {
      mode = 'write';
    } else if (argument === '--from' || argument === '--report') {
      const value = arguments_[index + 1];
      if (!value) {
        throw new Error(`${argument} requires a value.`);
      }
      if (argument === '--from') {
        from = value;
      } else if (value === 'text' || value === 'json') {
        report = value;
      } else {
        throw new Error('--report must be text or json.');
      }
      index += 1;
    } else if (argument.startsWith('--from=')) {
      from = argument.slice('--from='.length);
      if (!from) {
        throw new Error('--from requires a value.');
      }
    } else if (argument.startsWith('--report=')) {
      const value = argument.slice('--report='.length);
      if (value !== 'text' && value !== 'json') {
        throw new Error('--report must be text or json.');
      }
      report = value;
    } else if (argument.startsWith('-')) {
      throw new Error(`Unknown option: ${argument}`);
    } else {
      paths.push(argument);
    }
  }
  return { paths, mode, from, report, help };
}

async function resolveSourceFiles(
  inputs: readonly string[],
  cwd: string,
  statFile: (filename: string) => Promise<Awaited<ReturnType<typeof stat>>>,
  readDirectory: typeof readdir,
): Promise<string[]> {
  const files = new Set<string>();
  for (const input of inputs) {
    const target = resolve(cwd, input);
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await statFile(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error(`Path does not exist: ${input}`);
      }
      throw error;
    }
    if (info.isFile()) {
      if (extensions.has(extname(target).toLowerCase())) {
        files.add(target);
      }
    } else if (info.isDirectory()) {
      await visitDirectory(target, files, readDirectory);
    }
  }
  return [...files].sort();
}

async function visitDirectory(directory: string, files: Set<string>, readDirectory: typeof readdir): Promise<void> {
  const entries = await readDirectory(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && !ignoredDirectories.has(entry.name)) {
      await visitDirectory(resolve(directory, entry.name), files, readDirectory);
    } else if (entry.isFile() && extensions.has(extname(entry.name).toLowerCase())) {
      files.add(resolve(directory, entry.name));
    }
  }
}

function unifiedDiff(filename: string, original: string, migrated: string): string {
  const oldLines = original.split(/\r?\n/);
  const newLines = migrated.split(/\r?\n/);
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const contextStart = Math.max(0, prefix - 2);
  const oldEnd = Math.min(oldLines.length, oldLines.length - suffix + 2);
  const newEnd = Math.min(newLines.length, newLines.length - suffix + 2);
  const before = oldLines.slice(contextStart, oldEnd);
  const after = newLines.slice(contextStart, newEnd);
  const lines = [
    `--- a/${filename}`,
    `+++ b/${filename}`,
    `@@ -${contextStart + 1},${before.length} +${contextStart + 1},${after.length} @@`,
  ];
  for (const line of oldLines.slice(contextStart, prefix)) {
    lines.push(` ${line}`);
  }
  for (const line of oldLines.slice(prefix, oldLines.length - suffix)) {
    lines.push(`-${line}`);
  }
  for (const line of newLines.slice(prefix, newLines.length - suffix)) {
    lines.push(`+${line}`);
  }
  for (let index = suffix ? oldLines.length - suffix : oldLines.length; index < oldEnd; index += 1) {
    lines.push(` ${oldLines[index]!}`);
  }
  return lines.join('\n');
}

void launchMigrateCli(import.meta.url, process.argv[1], process.argv.slice(2), setProcessExitCode);

function setProcessExitCode(code: number): void {
  process.exitCode = code;
}

/** Internal helpers exposed from source for exhaustive unit coverage. */
export const migrateCliInternals = {
  parseArguments,
  resolveSourceFiles,
  visitDirectory,
  unifiedDiff,
  setProcessExitCode,
};
