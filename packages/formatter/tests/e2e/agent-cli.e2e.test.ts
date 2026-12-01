import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { runCssxCli } from '../../src/agent-cli';

let directory = '';

afterEach(async () => {
  if (directory) {
    await rm(directory, { recursive: true, force: true });
  }
  directory = '';
});

async function makeProject(): Promise<string> {
  directory = await mkdtemp(join(tmpdir(), 'cssx-agent-cli-e2e-'));
  return directory;
}

async function runJson(args: readonly string[], cwd: string) {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const exitCode = await runCssxCli(args, {
    cwd,
    stdout: (message) => stdout.push(message),
    stderr: (message) => stderr.push(message),
  });
  expect(stdout).toHaveLength(1);
  expect(stderr).toEqual([]);
  return { exitCode, json: JSON.parse(stdout[0]!) as Record<string, any>, raw: stdout[0]! };
}

describe('cssx agent CLI', () => {
  it('keeps validation JSON stable, reports a source range, and completes the repair loop without writing files', async () => {
    const cwd = await makeProject();
    const filename = join(cwd, 'Button.tsx');
    const invalid = `import { sx as style } from '@cssxio/cssx';\nexport const button = style('p-4 bg-not-real');\nexport const external = <div className="bg-not-real" />;\n`;
    await writeFile(filename, invalid);
    const before = createHash('sha256')
      .update(await readFile(filename))
      .digest('hex');

    const first = await runJson(['validate', '--json', 'Button.tsx'], cwd);
    const second = await runJson(['validate', '--json', 'Button.tsx'], cwd);
    expect(first.exitCode).toBe(1);
    expect(first.raw).toBe(second.raw);
    expect(first.json).toMatchObject({ schemaVersion: 1, command: 'validate' });
    expect(first.json.diagnostics).toEqual([
      expect.objectContaining({
        code: 'cssx/unsupported-utility',
        severity: 'warning',
        candidate: 'bg-not-real',
        file: 'Button.tsx',
        range: { start: { line: 1, column: 33 }, end: { line: 1, column: 44 } },
      }),
    ]);
    expect(first.json.summary).toEqual({ filesChecked: 1, candidatesChecked: 2, errors: 0, warnings: 1 });
    expect(
      createHash('sha256')
        .update(await readFile(filename))
        .digest('hex'),
    ).toBe(before);

    const corrected = invalid.replace('bg-not-real', 'bg-white');
    await writeFile(filename, corrected);
    const fixed = await runJson(['validate', '--json', 'Button.tsx'], cwd);
    expect(fixed.exitCode).toBe(0);
    expect(fixed.json.diagnostics).toEqual([]);
    expect(await readFile(filename, 'utf8')).toBe(corrected);
  });

  it('reads one explicit theme and policy through the shared compiler evaluator', async () => {
    const cwd = await makeProject();
    await writeFile(join(cwd, 'theme.css'), '@theme { --color-brand: #123456; }');
    await writeFile(join(cwd, 'policy.json'), JSON.stringify({ rules: { arbitraryColors: 'error' } }));
    await writeFile(
      join(cwd, 'Button.tsx'),
      `import { sx } from '@cssxio/cssx';\nexport const button = sx('bg-[#123456]');\n`,
    );

    const result = await runJson(
      ['validate', '--json', '--theme', 'theme.css', '--policy', 'policy.json', 'Button.tsx'],
      cwd,
    );
    expect(result.exitCode).toBe(1);
    expect(result.json.diagnostics).toEqual([
      expect.objectContaining({
        code: 'cssx/arbitrary-colors',
        severity: 'error',
        candidate: 'bg-[#123456]',
        file: 'Button.tsx',
        range: { start: { line: 1, column: 26 }, end: { line: 1, column: 38 } },
      }),
    ]);
    expect(result.json.policy).toMatchObject({ schemaVersion: 1, summary: { errors: 1, warnings: 0 } });
  });

  it('keeps policy warnings non-blocking and exposes configured replacement guidance', async () => {
    const cwd = await makeProject();
    await writeFile(
      join(cwd, 'policy.json'),
      JSON.stringify({ rules: { deprecatedUtilities: { severity: 'warn', replacements: { 'p-4': 'p-2' } } } }),
    );
    await writeFile(join(cwd, 'Button.tsx'), `import { sx } from '@cssxio/cssx'; sx('p-4');\n`);

    const result = await runJson(['validate', '--json', '--policy', 'policy.json', 'Button.tsx'], cwd);
    expect(result.exitCode).toBe(0);
    expect(result.json.diagnostics).toEqual([
      expect.objectContaining({
        code: 'cssx/deprecated-utilities',
        severity: 'warning',
        candidate: 'p-4',
        suggestion: 'p-2',
        range: expect.any(Object),
      }),
    ]);
  });

  it('scans the default source tree and honors the formatter ignore file', async () => {
    const cwd = await makeProject();
    await writeFile(join(cwd, '.cssxformatignore'), 'ignored.tsx\n');
    await writeFile(join(cwd, 'source.tsx'), `import { sx } from '@cssxio/cssx'; sx('p-4');\n`);
    await writeFile(join(cwd, 'ignored.tsx'), `import { sx } from '@cssxio/cssx'; sx('not-a-utility');\n`);

    const result = await runJson(['validate', '--json'], cwd);
    expect(result.exitCode).toBe(0);
    expect(result.json.files).toEqual([{ file: 'source.tsx', candidates: 1 }]);
  });

  it('reuses existing format and migration tools with explicit write behavior', async () => {
    const cwd = await makeProject();
    const formatFile = join(cwd, 'Formatted.tsx');
    const formatSource = `import { sx } from '@cssxio/cssx'; sx('bg-white   p-4');\n`;
    await writeFile(formatFile, formatSource);

    expect(await runCssxCli(['format', 'Formatted.tsx'], { cwd, stdout: () => undefined })).toBe(1);
    expect(await readFile(formatFile, 'utf8')).toBe(formatSource);
    expect(await runCssxCli(['format', '--write', 'Formatted.tsx'], { cwd, stdout: () => undefined })).toBe(0);
    expect(await readFile(formatFile, 'utf8')).toContain("sx('p-4 bg-white')");

    const migrateFile = join(cwd, 'Migrated.tsx');
    const migrateSource = `export const Button = () => <button className="p-4" />;\n`;
    await writeFile(migrateFile, migrateSource);
    expect(await runCssxCli(['migrate', '--from', 'tailwind', migrateFile], { cwd, stdout: () => undefined })).toBe(0);
    expect(await readFile(migrateFile, 'utf8')).toBe(migrateSource);
  });

  it('serves explain, sorted tokens, inspect, and deterministic frequency analysis', async () => {
    const cwd = await makeProject();
    await writeFile(join(cwd, 'theme.css'), '@theme { --color-brand: #123456; --spacing: 3px; }');
    const source = `import { sx } from '@cssxio/cssx';\nexport const card = sx('p-4 bg-brand');\n`;
    await writeFile(join(cwd, 'Card.tsx'), source);
    await writeFile(join(cwd, 'Other.tsx'), `import { sx } from '@cssxio/cssx'; sx('p-4');\n`);

    const explained = await runJson(['explain', '--json', 'p-4'], cwd);
    expect(explained.exitCode).toBe(0);
    expect(explained.json).toMatchObject({
      schemaVersion: 1,
      command: 'explain',
      candidate: 'p-4',
      declarations: expect.arrayContaining([expect.objectContaining({ property: 'padding' })]),
    });

    const tokens = await runJson(['tokens', '--json', '--theme', 'theme.css'], cwd);
    expect(tokens.exitCode).toBe(0);
    expect(tokens.json.tokens.map(({ name }: { name: string }) => name)).toEqual(
      [...tokens.json.tokens.map(({ name }: { name: string }) => name)].sort(),
    );
    expect(tokens.json.tokens).toContainEqual({ name: '--color-brand', value: '#123456' });

    const inspected = await runJson(['inspect', '--json', '--theme', 'theme.css', 'Card.tsx'], cwd);
    expect(inspected.exitCode).toBe(0);
    expect(inspected.json.files[0].candidates).toEqual([
      expect.objectContaining({ candidate: 'p-4', valid: true, declarations: expect.any(Array) }),
      expect.objectContaining({ candidate: 'bg-brand', valid: true, declarations: expect.any(Array) }),
    ]);

    const analyzed = await runJson(['analyze', '--json', '--theme', 'theme.css', 'Card.tsx', 'Other.tsx'], cwd);
    expect(analyzed.exitCode).toBe(0);
    expect(analyzed.json.analysis).toMatchObject({
      staticCandidates: 3,
      uniqueCandidates: 2,
      repeatedCandidates: [{ candidate: 'p-4', occurrences: 2 }],
      method: expect.stringContaining('no CSS byte'),
    });
  });

  it('keeps usage and configuration errors on stderr or in a versioned JSON failure report', async () => {
    const cwd = await makeProject();
    const plainErrors: string[] = [];
    expect(await runCssxCli(['explain'], { cwd, stderr: (message) => plainErrors.push(message) })).toBe(2);
    expect(plainErrors[0]).toContain('requires exactly one utility candidate');

    const invalidPolicy = await runJson(['validate', '--json', '--policy', 'missing.json'], cwd);
    expect(invalidPolicy.exitCode).toBe(2);
    expect(invalidPolicy.json).toMatchObject({
      schemaVersion: 1,
      command: 'validate',
      diagnostics: [expect.objectContaining({ code: 'cssx/cli-error', severity: 'error' })],
    });
  });
});
