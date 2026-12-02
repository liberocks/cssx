import { compileUtilities, defineCssxExtension } from '@cssxio/compiler';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import { loadTheme } from './load-theme';

it('loads inline theme source', async () => {
  await expect(loadTheme({ theme: '@theme { --spacing: 2px; }' })).resolves.toContain('--spacing');
});

it('caches a file theme until its file signature changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cssx-theme-cache-'));
  const themeFile = join(root, 'theme.css');
  try {
    await writeFile(themeFile, '@theme { --spacing: 2px; }');
    const options = { themeFile: 'theme.css' };
    const first = await loadTheme(options, root);
    await expect(loadTheme(options, root)).resolves.toBe(first);
    await writeFile(themeFile, '@theme { --spacing: 3px; --color: red; }');
    await expect(loadTheme(options, root)).resolves.toContain('--spacing: 3px');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('recompiles static utilities when their configured theme file changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cssx-theme-utility-'));
  const themeFile = join(root, 'theme.css');
  const options = { themeFile: 'theme.css' };
  try {
    await writeFile(themeFile, '@utility scrollbar-hidden { scrollbar-width: none; }');
    const firstTheme = await loadTheme(options, root);
    const first = await compileUtilities(['scrollbar-hidden'], () => 'scrollbar', firstTheme);

    await writeFile(themeFile, '@utility scrollbar-hidden { scrollbar-width: thin; }');
    const changedTheme = await loadTheme(options, root);
    const changed = await compileUtilities(['scrollbar-hidden'], () => 'scrollbar', changedTheme);

    expect(first.css).toContain('scrollbar-width:none;');
    expect(changed.css).toContain('scrollbar-width:thin;');
    expect(changed.css).not.toBe(first.css);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('merges explicitly registered extension data into inline and file themes', async () => {
  const extension = defineCssxExtension({
    schemaVersion: 1,
    name: '@acme/cssx-theme-fixture',
    version: '1.2.0',
    cssxApi: '^1.0.0',
    utilities: [{ name: 'fixture-outline', declarations: [{ property: 'outline', value: '2px solid red' }] }],
    variants: [{ name: 'fixture-state', selector: '&[data-state="ready"]' }],
  });
  const inline = await loadTheme({ theme: '@theme { --color-brand: #123456; }', extensions: [extension] });
  expect(inline).toContain('--color-brand: #123456');
  expect(inline).toContain('@utility fixture-outline');
  expect(inline).toContain('@custom-variant fixture-state');
  const compiled = await compileUtilities(['fixture-state:fixture-outline'], () => 'fixture-class', inline);
  expect(compiled.css).toContain('[data-state="ready"]');
  expect(compiled.css).toContain('outline:2px solid red;');

  const root = await mkdtemp(join(tmpdir(), 'cssx-extension-theme-'));
  try {
    await writeFile(join(root, 'theme.css'), '@theme { --spacing: 4px; }');
    const fromFile = await loadTheme({ themeFile: 'theme.css', extensions: [extension] }, root);
    expect(fromFile).toContain('--spacing: 4px');
    expect(fromFile).toContain('@utility fixture-outline');
    await expect(
      loadTheme({ theme: '@utility fixture-outline { outline: 0; }', extensions: [extension] }),
    ).rejects.toThrow('conflicts with project theme: utility "fixture-outline"');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
