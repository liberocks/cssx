import { mkdtemp, mkdir, rm, stat as nodeStat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { agentCliInternals, launchCssxCli, runCssxCli } from '../../src/agent-cli';

let directory = '';

afterEach(async () => {
  if (directory) {
    await rm(directory, { recursive: true, force: true });
  }
  directory = '';
});

async function makeProject(): Promise<string> {
  directory = await mkdtemp(join(tmpdir(), 'cssx-agent-cli-unit-'));
  return directory;
}

function capture() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: { stdout: (message: string) => stdout.push(message), stderr: (message: string) => stderr.push(message) },
  };
}

describe('agent CLI argument and report helpers', () => {
  it('parses every supported option form and rejects missing or unknown values', () => {
    expect(() => agentCliInternals.parseAgentArguments([])).toThrow('Choose a command');
    expect(() => agentCliInternals.parseAgentArguments(['version'])).toThrow('Unknown CSSX command');
    expect(() => agentCliInternals.parseAgentArguments(['validate', '--theme'])).toThrow('--theme requires a value');
    expect(() => agentCliInternals.parseAgentArguments(['validate', '--policy', '--json'])).toThrow(
      '--policy requires a value',
    );
    expect(() => agentCliInternals.parseAgentArguments(['validate', '--unknown'])).toThrow('Unknown option');
    expect(() => agentCliInternals.requiredEqualsValue('--theme=', '--theme')).toThrow('--theme requires a value');
    expect(agentCliInternals.requiredEqualsValue('--theme=theme.css', '--theme')).toBe('theme.css');

    expect(
      agentCliInternals.parseAgentArguments([
        'validate',
        'src',
        '--json',
        '-h',
        '--theme',
        'theme.css',
        '--policy',
        'policy.json',
        '--import-source',
        '@tenant/cssx',
        '--ignore-path',
        'custom.ignore',
      ]),
    ).toEqual({
      command: 'validate',
      positionals: ['src'],
      json: true,
      help: true,
      themePath: 'theme.css',
      policyPath: 'policy.json',
      importSource: '@tenant/cssx',
      ignorePath: 'custom.ignore',
    });
    expect(
      agentCliInternals.parseAgentArguments([
        'analyze',
        '--theme=theme.css',
        '--policy=policy.json',
        '--import-source=@tenant/cssx',
        '--ignore-path=custom.ignore',
      ]),
    ).toMatchObject({
      command: 'analyze',
      themePath: 'theme.css',
      policyPath: 'policy.json',
      importSource: '@tenant/cssx',
      ignorePath: 'custom.ignore',
    });
  });

  it('formats diagnostics and covers deterministic comparison keys and exit semantics', () => {
    const base = agentCliInternals.diagnostic('cssx/test', 'warning', 'message', {
      file: 'a.tsx',
      range: { start: { line: 1, column: 2 }, end: { line: 1, column: 5 } },
      candidate: 'p-4',
    });
    const atLine = { ...base, range: { ...base.range!, start: { line: 2, column: 2 } } };
    const atColumn = { ...base, range: { ...base.range!, start: { line: 1, column: 3 } } };
    const otherCode = { ...base, code: 'cssx/other' };
    const otherCandidate = { ...base, candidate: 'p-2' };
    expect(agentCliInternals.compare('a', 'b')).toBeLessThan(0);
    expect(agentCliInternals.compare('b', 'a')).toBeGreaterThan(0);
    expect(agentCliInternals.compare('a', 'a')).toBe(0);
    expect(agentCliInternals.compareDiagnostics(base, atLine)).not.toBe(0);
    expect(agentCliInternals.compareDiagnostics(base, atColumn)).not.toBe(0);
    expect(agentCliInternals.compareDiagnostics(base, otherCode)).not.toBe(0);
    expect(agentCliInternals.compareDiagnostics(base, otherCandidate)).not.toBe(0);

    expect(agentCliInternals.renderDiagnostics([base])).toContain('a.tsx:2:3: warning cssx/test');
    expect(agentCliInternals.renderDiagnostics([agentCliInternals.diagnostic('cssx/test', 'error', 'bare')])).toBe(
      'error cssx/test: bare',
    );
    expect(agentCliInternals.hasBlockingFindings([])).toBe(false);
    expect(agentCliInternals.hasBlockingFindings([base])).toBe(false);
    expect(agentCliInternals.hasBlockingFindings([{ ...base, code: 'cssx/unsupported-utility' }])).toBe(true);
    expect(agentCliInternals.hasBlockingFindings([{ ...base, severity: 'error' }])).toBe(true);
    expect(agentCliInternals.isSourceFile('page.MTSX')).toBe(true);
    expect(agentCliInternals.isSourceFile('README.md')).toBe(false);
    expect(agentCliInternals.errorMessage(new Error('error instance'))).toBe('error instance');
    expect(agentCliInternals.errorMessage('string error')).toBe('string error');
  });

  it('emits JSON, human text, and pretty JSON fallbacks, and builds command-aware failures', () => {
    const jsonOutput: string[] = [];
    const textOutput: string[] = [];
    const fallbackOutput: string[] = [];
    const report = { schemaVersion: 1, command: 'validate' };
    agentCliInternals.emit(report, true, (message) => jsonOutput.push(message));
    agentCliInternals.emit(report, false, (message) => textOutput.push(message), 'all clear');
    agentCliInternals.emit(report, false, (message) => fallbackOutput.push(message));
    expect(JSON.parse(jsonOutput[0]!)).toEqual(report);
    expect(textOutput).toEqual(['all clear']);
    expect(fallbackOutput[0]).toContain('\n  "schemaVersion"');

    expect(agentCliInternals.commandFromArgs(['validate', '--oops'])).toBe('validate');
    expect(agentCliInternals.commandFromArgs(['unknown'])).toBeUndefined();
    expect(agentCliInternals.commandFromArgs([])).toBeUndefined();
    expect(agentCliInternals.failureReport(undefined, 'bad command', 'cssx/cli-error')).toMatchObject({
      schemaVersion: 1,
      diagnostics: [expect.objectContaining({ code: 'cssx/cli-error', severity: 'error' })],
      summary: { errors: 1, warnings: 0 },
    });
    expect(agentCliInternals.failureReport('inspect', 'bad path', 'cssx/cli-error')).toHaveProperty(
      'command',
      'inspect',
    );
    expect(agentCliInternals.agentUsage()).toContain('Usage: cssx');
    const oldExitCode = process.exitCode;
    agentCliInternals.setProcessExitCode(12);
    expect(process.exitCode).toBe(12);
    process.exitCode = oldExitCode;
  });

  it('maps LF, CRLF, and CR source offsets to zero-based positions', () => {
    expect(agentCliInternals.rangeAtOffsets('ab\ncd', 3, 5)).toEqual({
      start: { line: 1, column: 0 },
      end: { line: 1, column: 2 },
    });
    expect(agentCliInternals.offsetPosition('a\r\nb', 3)).toEqual({ line: 1, column: 0 });
    expect(agentCliInternals.offsetPosition('a\rb', 2)).toEqual({ line: 1, column: 0 });
    expect(agentCliInternals.offsetPosition('a\nb', 2)).toEqual({ line: 1, column: 0 });
    expect(agentCliInternals.offsetPosition('abc', -2)).toEqual({ line: 0, column: 0 });
    expect(agentCliInternals.sourceIssueRange('abc', {})).toEqual({
      start: { line: 0, column: 0 },
      end: { line: 0, column: 0 },
    });
    expect(agentCliInternals.sourceIssueRange('abc', { start: 1, end: 2 })).toEqual({
      start: { line: 0, column: 1 },
      end: { line: 0, column: 2 },
    });
  });
});

describe('agent CLI project inputs and command routing', () => {
  it('loads the default and explicit project inputs and rejects malformed configuration', async () => {
    const cwd = await makeProject();
    const defaults = agentCliInternals.parseAgentArguments(['tokens']);
    expect((await agentCliInternals.loadProjectContext(defaults, cwd)).theme.tokens['--color-white']).toBe('#fff');

    await writeFile(join(cwd, 'theme.css'), '@theme { --color-brand: #123456; }');
    await writeFile(join(cwd, 'policy.json'), JSON.stringify({ rules: { arbitraryColors: 'warn' } }));
    const configured = agentCliInternals.parseAgentArguments([
      'tokens',
      '--theme',
      'theme.css',
      '--policy',
      'policy.json',
    ]);
    const project = await agentCliInternals.loadProjectContext(configured, cwd);
    expect(project.theme.tokens['--color-brand']).toBe('#123456');
    expect(project.policy).toEqual({ rules: { arbitraryColors: 'warn' } });

    await writeFile(join(cwd, 'broken-theme.css'), 'body { color: red; }');
    const brokenTheme = agentCliInternals.parseAgentArguments(['tokens', '--theme', 'broken-theme.css']);
    await expect(agentCliInternals.loadProjectContext(brokenTheme, cwd)).rejects.toThrow('Could not parse CSSX theme');
    const missingTheme = agentCliInternals.parseAgentArguments(['tokens', '--theme', 'missing.css']);
    await expect(agentCliInternals.loadProjectContext(missingTheme, cwd)).rejects.toThrow('ENOENT');

    await writeFile(join(cwd, 'broken-policy.json'), '{');
    const brokenJson = agentCliInternals.parseAgentArguments(['tokens', '--policy', 'broken-policy.json']);
    await expect(agentCliInternals.loadProjectContext(brokenJson, cwd)).rejects.toThrow(
      'Could not read CSSX policy JSON',
    );
    await writeFile(join(cwd, 'invalid-policy.json'), JSON.stringify({ rules: { arbitraryColors: 'fatal' } }));
    const invalidPolicy = agentCliInternals.parseAgentArguments(['tokens', '--policy', 'invalid-policy.json']);
    await expect(agentCliInternals.loadProjectContext(invalidPolicy, cwd)).rejects.toThrow('Invalid CSSX policy');
  });

  it('resolves project paths, checks source file types, and runs every read-only command', async () => {
    const cwd = await makeProject();
    await mkdir(join(cwd, 'src'));
    await writeFile(join(cwd, 'src', 'Button.tsx'), `import { sx } from '@cssxio/cssx'; sx('p-4');\n`);
    await writeFile(join(cwd, 'README.md'), '# README');
    await writeFile(join(cwd, 'broken.tsx'), `import { sx } from '@cssxio/cssx'; sx('broken');\n`);

    const validate = agentCliInternals.parseAgentArguments(['validate']);
    expect(await agentCliInternals.resolveCommandFiles(validate, cwd, {})).toEqual([
      join(cwd, 'broken.tsx'),
      join(cwd, 'src/Button.tsx'),
    ]);
    const directNonSource = agentCliInternals.parseAgentArguments(['validate', 'README.md']);
    await expect(agentCliInternals.resolveCommandFiles(directNonSource, cwd, {})).rejects.toThrow(
      'No source files matched',
    );
    const missing = agentCliInternals.parseAgentArguments(['analyze', 'missing/**/*.tsx']);
    await expect(agentCliInternals.resolveCommandFiles(missing, cwd, {})).rejects.toThrow('No source files matched');
    const inspect = agentCliInternals.parseAgentArguments(['inspect', 'src/Button.tsx']);
    expect(await agentCliInternals.resolveCommandFiles(inspect, cwd, {})).toEqual([join(cwd, 'src/Button.tsx')]);
    const inspectMarkdown = agentCliInternals.parseAgentArguments(['inspect', 'README.md']);
    await expect(agentCliInternals.resolveCommandFiles(inspectMarkdown, cwd, {})).rejects.toThrow(
      'supports JavaScript and TypeScript',
    );
    const inspectDirectory = agentCliInternals.parseAgentArguments(['inspect', 'src']);
    await expect(agentCliInternals.resolveCommandFiles(inspectDirectory, cwd, {})).rejects.toThrow(
      'expects a source file',
    );

    const explainUsage = capture();
    expect(await runCssxCli(['explain'], { cwd, ...explainUsage.io })).toBe(2);
    const tokensUsage = capture();
    expect(await runCssxCli(['tokens', 'src'], { cwd, ...tokensUsage.io })).toBe(2);
    const inspectUsage = capture();
    expect(await runCssxCli(['inspect'], { cwd, ...inspectUsage.io })).toBe(2);
    const explainList = capture();
    expect(await runCssxCli(['explain', 'p-4 p-2'], { cwd, ...explainList.io })).toBe(2);
    const explainInvalid = capture();
    expect(await runCssxCli(['explain', 'unknown-utility', '--json'], { cwd, ...explainInvalid.io })).toBe(1);
    expect(JSON.parse(explainInvalid.stdout[0]!).diagnostics[0].code).toBe('cssx/unsupported-utility');

    const validation = capture();
    expect(await runCssxCli(['validate', '--json', 'broken.tsx'], { cwd, ...validation.io })).toBe(1);
    expect(JSON.parse(validation.stdout[0]!).diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'cssx/unsupported-utility', range: expect.any(Object) }),
      ]),
    );
    const human = capture();
    expect(await runCssxCli(['validate', 'broken.tsx'], { cwd, ...human.io })).toBe(1);
    expect(human.stdout[0]).toContain('warning cssx/unsupported-utility');

    const help = capture();
    expect(await runCssxCli(['--help'], { cwd, ...help.io })).toBe(0);
    expect(help.stdout[0]).toContain('Usage: cssx');
    const commandHelp = capture();
    expect(await runCssxCli(['validate', '--help'], { cwd, ...commandHelp.io })).toBe(0);
    expect(commandHelp.stdout[0]).toContain('Usage: cssx');
    const shortHelp = capture();
    expect(await runCssxCli(['-h'], { cwd, ...shortHelp.io })).toBe(0);
    expect(shortHelp.stdout[0]).toContain('Usage: cssx');
    const missingCommand = capture();
    expect(await runCssxCli([], { cwd, ...missingCommand.io })).toBe(2);
    expect(missingCommand.stderr[0]).toContain('Choose a command');
    const unknownJsonCommand = capture();
    expect(await runCssxCli(['unknown', '--json'], { cwd, ...unknownJsonCommand.io })).toBe(2);
    expect(JSON.parse(unknownJsonCommand.stdout[0]!)).toMatchObject({
      schemaVersion: 1,
      diagnostics: [expect.objectContaining({ code: 'cssx/cli-error' })],
    });
    const customStat = capture();
    expect(await runCssxCli(['format', 'src/Button.tsx'], { cwd, stat: nodeStat, ...customStat.io })).toBe(0);
    const migrateHelp = capture();
    expect(await runCssxCli(['migrate', '--help'], { cwd, ...migrateHelp.io })).toBe(0);
    const migrateHelpWithStat = capture();
    expect(await runCssxCli(['migrate', '--help'], { cwd, stat: nodeStat, ...migrateHelpWithStat.io })).toBe(0);
  });

  it('handles inspection policy findings and reports invalid source paths with JSON failures', async () => {
    const cwd = await makeProject();
    await writeFile(join(cwd, 'theme.css'), '@theme { --spacing: 2px; }');
    await writeFile(join(cwd, 'policy.json'), JSON.stringify({ rules: { arbitrarySpacing: 'error' } }));
    const source = `import { sx } from '@cssxio/cssx';\nsx('p-[13px] bg-missing');\n`;
    await writeFile(join(cwd, 'Card.tsx'), source);

    const policyOptions = agentCliInternals.parseAgentArguments([
      'validate',
      '--theme',
      'theme.css',
      '--policy',
      'policy.json',
    ]);
    const result = await agentCliInternals.inspectFiles(
      [join(cwd, 'Card.tsx')],
      cwd,
      policyOptions,
      (await agentCliInternals.loadProjectContext(policyOptions, cwd)).theme,
      { rules: { arbitrarySpacing: 'error' } },
    );
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'cssx/arbitrary-spacing', range: expect.any(Object) }),
        expect.objectContaining({ code: 'cssx/unsupported-utility', candidate: 'bg-missing' }),
      ]),
    );
    const inspectReport = capture();
    expect(
      await runCssxCli(['inspect', '--json', '--theme', 'theme.css', '--policy', 'policy.json', 'Card.tsx'], {
        cwd,
        ...inspectReport.io,
      }),
    ).toBe(1);
    expect(JSON.parse(inspectReport.stdout[0]!)).toMatchObject({
      command: 'inspect',
      summary: { errors: 1, warnings: 1 },
    });
    expect(
      agentCliInternals.inspectCandidate(
        result.candidates[0]!,
        (await agentCliInternals.loadProjectContext(policyOptions, cwd)).theme,
      ),
    ).toHaveProperty('valid', true);
    expect(
      agentCliInternals.inspectCandidate(
        { ...result.candidates[1]!, candidate: 'bg-missing' },
        (await agentCliInternals.loadProjectContext(policyOptions, cwd)).theme,
      ),
    ).toMatchObject({ valid: false, candidate: 'bg-missing' });

    const invalidPolicy = capture();
    await writeFile(join(cwd, 'invalid.json'), JSON.stringify({ rules: { arbitraryColors: 'fatal' } }));
    expect(
      await runCssxCli(['validate', '--json', '--policy', 'invalid.json', 'Card.tsx'], { cwd, ...invalidPolicy.io }),
    ).toBe(2);
    expect(JSON.parse(invalidPolicy.stdout[0]!).diagnostics[0].message).toContain('Invalid CSSX policy');

    await writeFile(join(cwd, 'One.tsx'), `import { sx } from '@cssxio/cssx'; sx('p-4 p-2');\n`);
    await writeFile(join(cwd, 'Two.tsx'), `import { sx } from '@cssxio/cssx'; sx('p-4 p-2');\n`);
    await writeFile(join(cwd, 'Three.tsx'), `import { sx } from '@cssxio/cssx'; sx('not-known');\n`);
    const analysis = capture();
    expect(await runCssxCli(['analyze', '--json', 'One.tsx', 'Two.tsx', 'Three.tsx'], { cwd, ...analysis.io })).toBe(1);
    expect(JSON.parse(analysis.stdout[0]!)).toMatchObject({
      analysis: {
        repeatedCandidates: [
          { candidate: 'p-2', occurrences: 2 },
          { candidate: 'p-4', occurrences: 2 },
        ],
        unsupportedCandidates: ['not-known'],
      },
      summary: { warnings: 1 },
    });
  });

  it('reports parser diagnostics from inspected source files with a precise range', async () => {
    const cwd = await makeProject();
    await writeFile(join(cwd, 'Broken.tsx'), `import { sx } from '@cssxio/cssx'; sx('p-4';\n`);
    const output = capture();

    expect(await runCssxCli(['inspect', '--json', 'Broken.tsx'], { cwd, ...output.io })).toBe(1);
    expect(JSON.parse(output.stdout[0]!)).toMatchObject({
      command: 'inspect',
      diagnostics: [expect.objectContaining({ code: 'cssx/source-parse', range: expect.any(Object) })],
      summary: { errors: 1 },
    });
  });

  it('launches only for its real entry path and handles asynchronous entry failures', async () => {
    const sourcePath = fileURLToPath(new URL('../../src/agent-cli.ts', import.meta.url));
    const sourceUrl = pathToFileURL(sourcePath).href;
    expect(launchCssxCli(sourceUrl, undefined, ['--help'], () => undefined)).toBeUndefined();
    expect(launchCssxCli(sourceUrl, join(tmpdir(), 'other-agent-cli.ts'), ['--help'], () => undefined)).toBeUndefined();
    expect(
      launchCssxCli(
        pathToFileURL(join(tmpdir(), 'missing-agent-cli.ts')).href,
        sourcePath,
        ['--help'],
        () => undefined,
      ),
    ).toBeUndefined();

    let exitCode = -1;
    await launchCssxCli(sourceUrl, sourcePath, ['--help'], (code) => (exitCode = code));
    expect(exitCode).toBe(0);

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const throwingArguments = new Proxy([] as string[], {
      get(target, property, receiver) {
        if (property === '0') {
          throw 'unexpected arguments failure';
        }
        return Reflect.get(target, property, receiver);
      },
    });
    const pending = launchCssxCli(sourceUrl, sourcePath, throwingArguments, (code) => (exitCode = code));
    await pending;
    expect(exitCode).toBe(2);
    expect(consoleError).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});
