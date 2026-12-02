import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { launchMigrateCli, migrateCliInternals, runMigrateCli } from '../../src/migrate-cli';

let directory = '';

afterEach(async () => {
  if (directory) {
    await rm(directory, { recursive: true, force: true });
  }
  directory = '';
});

async function makeProject(): Promise<string> {
  directory = await mkdtemp(join(tmpdir(), 'cssx-migrate-e2e-'));
  return directory;
}

describe('cssx-migrate CLI', () => {
  it('defaults to a non-writing dry run and prints a diff, report, and diagnostics', async () => {
    const cwd = await makeProject();
    const filename = join(cwd, 'Button.tsx');
    const source = `export const Button = ({ extra }) => <button className="px-4 bg-primary" data-testid="save" title={extra} />;\n`;
    await writeFile(filename, source);
    const logs: string[] = [];
    const code = await runMigrateCli(['--from', 'tailwind', 'Button.tsx'], {
      cwd,
      log: (message) => logs.push(message),
    });
    expect(code).toBe(0);
    expect(await readFile(filename, 'utf8')).toBe(source);
    expect(logs.join('\n')).toContain('--- a/Button.tsx');
    expect(logs.join('\n')).toContain('+import * as cssxMigrate');
    expect(logs.join('\n')).toContain('className={cssxMigrate.sx("px-4 bg-primary")}');
    expect(logs.join('\n')).toContain('1 files scanned; 1 changed; 1 transformations; 0 diagnostics (dry-run).');
    expect(logs.at(-1)).toContain('--write Button.tsx');
  });

  it('requires explicit --write, applies a migration once, and has no second diff', async () => {
    const cwd = await makeProject();
    const filename = join(cwd, 'Card.tsx');
    await writeFile(filename, `export const Card = () => <article className={'rounded-lg p-4'} />;\n`);
    const writeLogs: string[] = [];
    expect(
      await runMigrateCli(['--from=tailwind', '--write', 'Card.tsx'], {
        cwd,
        log: (message) => writeLogs.push(message),
      }),
    ).toBe(0);
    const migrated = await readFile(filename, 'utf8');
    expect(migrated).toContain("cssxMigrate.sx('rounded-lg p-4')");
    expect(writeLogs.join('\n')).toContain('updated Card.tsx');
    const secondLogs: string[] = [];
    expect(
      await runMigrateCli(['--from', 'tailwind', '--dry-run', 'Card.tsx'], {
        cwd,
        log: (message) => secondLogs.push(message),
      }),
    ).toBe(0);
    expect(await readFile(filename, 'utf8')).toBe(migrated);
    expect(secondLogs.at(-1)).toContain('0 changed; 0 transformations; 0 diagnostics');
    expect(secondLogs.join('\n')).not.toContain('--- a/Card.tsx');
  });

  it('scans only the named directory and prunes generated directories', async () => {
    const cwd = await makeProject();
    await writeFile(join(cwd, 'page.tsx'), `export const Page = () => <main className="p-2" />;`);
    await writeFile(join(cwd, 'readme.md'), '<main className="p-2" />');
    await writeFile(join(cwd, 'node_modules.tsx'), `export const Ignore = () => <main className="p-2" />;`);
    await mkdir(join(cwd, 'src'), { recursive: true });
    await writeFile(join(cwd, 'src', 'child.tsx'), `export const Child = () => <main className="p-4" />;`);
    await mkdir(join(cwd, 'node_modules'), { recursive: true });
    await writeFile(join(cwd, 'node_modules', 'ignored.tsx'), `export const Ignore = () => <main className="p-2" />;`);
    await mkdir(join(cwd, '.next'), { recursive: true });
    await writeFile(join(cwd, '.next', 'ignored.tsx'), `export const Ignore = () => <main className="p-2" />;`);
    const logs: string[] = [];
    expect(
      await runMigrateCli(['--from', 'tailwind', '--report', 'json', '.'], {
        cwd,
        log: (message) => logs.push(message),
      }),
    ).toBe(0);
    const report = JSON.parse(logs[0]!) as {
      filesScanned: number;
      filesChanged: number;
      files: Array<{ file: string }>;
    };
    expect(report.filesScanned).toBe(3);
    expect(report.filesChanged).toBe(3);
    expect(report.files.map((file) => file.file)).toEqual(['node_modules.tsx', 'page.tsx', 'src/child.tsx']);
  });

  it('validates source, path, and option inputs and returns an error for parse failures', async () => {
    const cwd = await makeProject();
    const logs: string[] = [];
    expect(await runMigrateCli(['--from', 'tailwind'], { cwd, log: (message) => logs.push(message) })).toBe(2);
    await expect(
      runMigrateCli(['--from', 'tailwind', 'missing.tsx'], { cwd, log: (message) => logs.push(message) }),
    ).rejects.toThrow('Path does not exist');
    expect(await runMigrateCli(['--bad'], { cwd, log: (message) => logs.push(message) })).toBe(2);
    expect(await runMigrateCli(['--report', 'xml'], { cwd, log: (message) => logs.push(message) })).toBe(2);
    expect(await runMigrateCli(['--from', 'unknown', 'file.tsx'], { cwd, log: (message) => logs.push(message) })).toBe(
      2,
    );
    await writeFile(join(cwd, 'broken.tsx'), '<div className="p-2";');
    expect(
      await runMigrateCli(['--from', 'tailwind', '--write', 'broken.tsx'], {
        cwd,
        log: (message) => logs.push(message),
      }),
    ).toBe(2);
    expect(await readFile(join(cwd, 'broken.tsx'), 'utf8')).toBe('<div className="p-2";');
  });

  it('parses every supported flag form and reports invalid values', () => {
    expect(
      migrateCliInternals.parseArguments([
        '--help',
        '-h',
        '--write',
        '--dry-run',
        '--from=tailwind',
        '--report=json',
        'src',
      ]),
    ).toEqual({ paths: ['src'], mode: 'dry-run', from: 'tailwind', report: 'json', help: true });
    expect(
      migrateCliInternals.parseArguments(['--from', 'tailwind', '--report', 'text', '--write', 'Button.tsx']),
    ).toEqual({ paths: ['Button.tsx'], mode: 'write', from: 'tailwind', report: 'text', help: false });
    expect(() => migrateCliInternals.parseArguments(['--from'])).toThrow('--from requires a value');
    expect(() => migrateCliInternals.parseArguments(['--report'])).toThrow('--report requires a value');
    expect(() => migrateCliInternals.parseArguments(['--from='])).toThrow('--from requires a value');
    expect(() => migrateCliInternals.parseArguments(['--report=xml'])).toThrow('--report must be text or json');
    expect(() => migrateCliInternals.parseArguments(['--report', 'xml'])).toThrow('--report must be text or json');
    expect(() => migrateCliInternals.parseArguments(['--bad'])).toThrow('Unknown option');
  });

  it('launches only for the matching entry file and converts failures to exit code 2', async () => {
    const sourcePath = fileURLToPath(new URL('../../src/migrate-cli.ts', import.meta.url));
    const sourceUrl = pathToFileURL(sourcePath).href;
    let exitCode = -1;
    expect(launchMigrateCli(sourceUrl, undefined, ['--help'], (code) => (exitCode = code))).toBeUndefined();
    expect(launchMigrateCli(sourceUrl, fileURLToPath(import.meta.url), ['--help'], () => undefined)).toBeUndefined();
    expect(
      launchMigrateCli(
        pathToFileURL(join(tmpdir(), 'missing-migrate-cli.ts')).href,
        sourcePath,
        ['--help'],
        () => undefined,
      ),
    ).toBeUndefined();

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await launchMigrateCli(sourceUrl, sourcePath, ['--help'], (code) => (exitCode = code));
    expect(exitCode).toBe(0);
    const failed = launchMigrateCli(
      sourceUrl,
      sourcePath,
      ['--from', 'tailwind', join(tmpdir(), 'missing-source.tsx')],
      (code) => (exitCode = code),
    );
    await failed;
    expect(exitCode).toBe(2);
    expect(consoleError).toHaveBeenCalledOnce();
    consoleError.mockRestore();

    const previousExitCode = process.exitCode;
    migrateCliInternals.setProcessExitCode(12);
    expect(process.exitCode).toBe(12);
    process.exitCode = previousExitCode;
  });

  it('reports direct non-source files and ignores special filesystem entries', async () => {
    const cwd = await makeProject();
    await writeFile(join(cwd, 'README.md'), '# no source');
    const logs: string[] = [];
    expect(
      await runMigrateCli(['--from', 'tailwind', 'README.md'], { cwd, log: (message) => logs.push(message) }),
    ).toBe(0);
    expect(logs.at(-1)).toContain('0 files scanned; 0 changed');
    expect(
      await runMigrateCli(['--from', 'tailwind', 'special'], {
        cwd,
        log: (message) => logs.push(message),
        stat: async () => ({ isFile: () => false, isDirectory: () => false }) as never,
      }),
    ).toBe(0);
    await expect(
      runMigrateCli(['--from', 'tailwind', 'locked.tsx'], {
        cwd,
        log: () => undefined,
        stat: async () => {
          throw Object.assign(new Error('denied'), { code: 'EACCES' });
        },
      }),
    ).rejects.toThrow('denied');

    const nonErrorLogs: string[] = [];
    const throwingArguments = new Proxy([] as string[], {
      get(target, property, receiver) {
        if (property === 'length') {
          throw 'argument access failed';
        }
        return Reflect.get(target, property, receiver);
      },
    });
    expect(await runMigrateCli(throwingArguments, { cwd, log: (message) => nonErrorLogs.push(message) })).toBe(2);
    expect(nonErrorLogs).toEqual(['argument access failed']);
  });

  it('renders minimal diffs with common prefix/suffix and handles file operation errors', async () => {
    expect(migrateCliInternals.unifiedDiff('x.tsx', 'first\nold\nlast', 'first\nnew\nlast')).toContain('-old\n+new');
    expect(migrateCliInternals.unifiedDiff('empty.tsx', '', 'added')).toContain('+added');
    const cwd = await makeProject();
    await writeFile(join(cwd, 'Button.tsx'), '<button className="p-2" />;');
    await expect(
      runMigrateCli(['--from', 'tailwind', '--write', 'Button.tsx'], {
        cwd,
        log: () => undefined,
        writeFile: async () => {
          throw new Error('write denied');
        },
      }),
    ).rejects.toThrow('write denied');
  });
});
