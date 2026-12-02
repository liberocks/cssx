import { expect, it, vi } from 'vitest';

import {
  createProjectContextManager,
  extensionFilesKey,
  failureMessage,
  folderKey,
  isWorkspaceRelative,
} from './project-context-manager.js';
// @ts-expect-error The editor extension ships CommonJS without declaration files.
import { projectEntries } from './project-resolver.js';

function createUri(path: string) {
  return { path, fsPath: path, scheme: 'file', toString: () => `file://${path}` };
}

function createEditor() {
  const folders = [
    { name: 'store', uri: createUri('/work/store') },
    { name: 'admin', uri: createUri('/work/admin') },
  ];
  const configuration = new Map<string, Record<string, unknown>>([
    [folders[0]!.uri.toString(), { themeFile: 'styles/theme.css' }],
    [folders[1]!.uri.toString(), { themeFile: 'styles/theme.css' }],
  ]);
  const files = new Map<string, string>([
    ['/work/store/styles/theme.css', '@utility store-only { display: block; }'],
    ['/work/admin/styles/theme.css', '@utility admin-only { display: grid; }'],
  ]);
  const watchers: {
    pattern: { pattern: string };
    onChange: Array<() => void>;
    dispose: ReturnType<typeof vi.fn>;
  }[] = [];
  const configurationListeners: ((event: {
    affectsConfiguration?: (section: string, scope: unknown) => boolean;
  }) => void)[] = [];
  const folderListeners: (() => void)[] = [];

  class RelativePattern {
    constructor(
      readonly base: unknown,
      readonly pattern: string,
    ) {}
  }

  const editor = {
    RelativePattern,
    Uri: {
      joinPath: (base: { path: string }, ...segments: string[]) => createUri(`${base.path}/${segments.join('/')}`),
    },
    workspace: {
      workspaceFolders: folders,
      getWorkspaceFolder(uri: { path: string }) {
        return folders.find((folder) => uri.path.startsWith(`${folder.uri.path}/`));
      },
      getConfiguration: (_section: string, scope: { toString: () => string }) => ({
        get: (name: string, fallback: unknown) => configuration.get(scope.toString())?.[name] ?? fallback,
      }),
      fs: {
        readFile: async (uri: { path: string }) => {
          const source = files.get(uri.path);
          if (source === undefined) {
            throw new Error(`missing ${uri.path}`);
          }
          if (source === '__THROW_STRING__') {
            throw 'simulated file system failure';
          }
          return new TextEncoder().encode(source);
        },
      },
      createFileSystemWatcher: (pattern: unknown) => {
        const watcher = {
          pattern: pattern as { pattern: string },
          onChange: [] as Array<() => void>,
          dispose: vi.fn(),
        };
        watchers.push(watcher);
        return {
          onDidCreate: (listener: () => void) => (watcher.onChange.push(listener), { dispose: vi.fn() }),
          onDidChange: (listener: () => void) => (watcher.onChange.push(listener), { dispose: vi.fn() }),
          onDidDelete: (listener: () => void) => (watcher.onChange.push(listener), { dispose: vi.fn() }),
          dispose: watcher.dispose,
        };
      },
      onDidChangeConfiguration: (
        listener: (event: { affectsConfiguration?: (section: string, scope: unknown) => boolean }) => void,
      ) => (configurationListeners.push(listener), { dispose: vi.fn() }),
      onDidChangeWorkspaceFolders: (listener: () => void) => (folderListeners.push(listener), { dispose: vi.fn() }),
    },
  };

  return { configuration, configurationListeners, editor, files, folderListeners, folders, watchers };
}

function createDocument(path: string) {
  return { uri: createUri(path) };
}

it('isolates theme files and compiler completions for each workspace root', async () => {
  const setup = createEditor();
  const manager = createProjectContextManager(setup.editor);
  manager.start();

  const storeDocument = createDocument('/work/store/src/app.ts');
  const store = await manager.resolve(storeDocument);
  expect(await manager.resolve(storeDocument)).toBe(store);
  const admin = await manager.resolve(createDocument('/work/admin/src/app.ts'));

  expect(projectEntries('store-only', store)).toHaveLength(1);
  expect(projectEntries('admin-only', store)).toHaveLength(0);
  expect(projectEntries('admin-only', admin)).toHaveLength(1);
  expect(projectEntries('store-only', admin)).toHaveLength(0);
  expect(setup.watchers).toHaveLength(2);
  expect(setup.watchers[0]?.pattern).toMatchObject({ pattern: 'styles/theme.css' });

  manager.dispose();
  expect(setup.watchers.every(({ dispose }) => dispose.mock.calls.length === 1)).toBe(true);
});

it('loads policy settings per workspace and refreshes the policy snapshot when settings change', async () => {
  const setup = createEditor();
  const storeRoot = setup.folders[0]!.uri.toString();
  setup.configuration.set(storeRoot, {
    themeFile: 'styles/theme.css',
    policy: { rules: { arbitraryColors: 'error' } },
  });
  const manager = createProjectContextManager(setup.editor);
  manager.start();
  const document = createDocument('/work/store/src/app.ts');
  const first = await manager.resolve(document);

  expect(first.rootPath).toBe('/work/store');
  expect(first.policy).toEqual({ rules: { arbitraryColors: 'error' } });
  setup.configuration.set(storeRoot, { themeFile: 'styles/theme.css', policy: { rules: { arbitraryColors: 'warn' } } });
  const second = await manager.resolve(document);
  expect(second).not.toBe(first);
  expect(second.policy.rules?.arbitraryColors).toBe('warn');

  setup.configuration.set(storeRoot, {
    themeFile: 'styles/theme.css',
    policy: { rules: { arbitraryColors: 'fatal' } },
  });
  const invalid = await manager.resolve(document);
  expect(invalid.policyError).toContain('policy.rules.arbitraryColors');
  manager.dispose();
});

it('keeps resolving snapshots when a policy setting cannot be serialized', async () => {
  const setup = createEditor();
  const root = setup.folders[0]!.uri.toString();
  const policy: { rules: { arbitraryColors: 'warn' }; self?: unknown } = {
    rules: { arbitraryColors: 'warn' },
  };
  policy.self = policy;
  setup.configuration.set(root, { themeFile: 'styles/theme.css', policy });
  const manager = createProjectContextManager(setup.editor);

  const snapshot = await manager.resolve(createDocument('/work/store/src/app.ts'));

  expect(snapshot.policyError).toContain('policy.self');
  manager.dispose();
});

it('reloads only the changed root after its configured theme file changes', async () => {
  const setup = createEditor();
  const manager = createProjectContextManager(setup.editor);
  const refreshed: string[] = [];
  manager.onDidChange((key: string) => refreshed.push(key));
  manager.start();

  const document = createDocument('/work/store/src/app.ts');
  const before = await manager.resolve(document);
  setup.files.set('/work/store/styles/theme.css', '@utility store-updated { display: block; }');
  setup.watchers[0]?.onChange[1]?.();
  const after = await manager.resolve(document);

  expect(refreshed).toEqual(['file:///work/store']);
  expect(projectEntries('store-only', after)).toHaveLength(0);
  expect(projectEntries('store-updated', after)).toHaveLength(1);
  expect(projectEntries('store-only', before)).toHaveLength(1);
  manager.dispose();
});

it('loads data-only extension manifests, completes their utilities and variants, and watches manifest edits', async () => {
  const setup = createEditor();
  const storeRoot = setup.folders[0]!.uri.toString();
  const manifestPath = '/work/store/cssx-extension.json';
  setup.configuration.set(storeRoot, { themeFile: 'styles/theme.css', extensionFiles: ['cssx-extension.json'] });
  setup.files.set(
    manifestPath,
    JSON.stringify({
      schemaVersion: 1,
      name: '@acme/editor-extension',
      version: '1.0.0',
      cssxApi: '^1.0.0',
      utilities: [{ name: 'editor-only', declarations: [{ property: 'text-transform', value: 'uppercase' }] }],
      variants: [{ name: 'editor-state', selector: '&[data-state="open"]' }],
    }),
  );
  const manager = createProjectContextManager(setup.editor);
  manager.start();

  const document = createDocument('/work/store/src/app.ts');
  const before = await manager.resolve(document);
  expect(projectEntries('editor-only', before)).toHaveLength(1);
  expect(projectEntries('editor-state:', before)).toHaveLength(1);
  expect(setup.watchers.some(({ pattern }) => pattern.pattern === 'cssx-extension.json')).toBe(true);

  setup.files.set(
    manifestPath,
    JSON.stringify({
      schemaVersion: 1,
      name: '@acme/editor-extension',
      version: '1.1.0',
      cssxApi: '^1.0.0',
      utilities: [{ name: 'editor-updated', declarations: [{ property: 'text-transform', value: 'lowercase' }] }],
    }),
  );
  const extensionWatcher = setup.watchers.find(({ pattern }) => pattern.pattern === 'cssx-extension.json');
  extensionWatcher?.onChange[1]?.();
  const after = await manager.resolve(document);
  expect(projectEntries('editor-only', after)).toHaveLength(0);
  expect(projectEntries('editor-updated', after)).toHaveLength(1);
  expect(before.source).toContain('@custom-variant editor-state');
  manager.dispose();
});

it('reports malformed extension settings and JSON without evaluating JavaScript', async () => {
  const setup = createEditor();
  const root = setup.folders[0]!.uri.toString();
  const manager = createProjectContextManager(setup.editor);
  const document = createDocument('/work/store/src/app.ts');

  setup.configuration.set(root, { extensionFiles: 'extension.json' });
  manager.start();
  expect((await manager.resolve(document)).error).toContain('extensionFiles must be an array');

  setup.configuration.set(root, { extensionFiles: [42] });
  expect((await manager.resolve(document)).error).toContain('extensionFiles must be an array');
  setup.configuration.set(root, { extensionFiles: ['  '] });
  expect((await manager.resolve(document)).error).toContain('extensionFiles must be an array');

  setup.configuration.set(root, { extensionFiles: ['../outside.json'] });
  expect((await manager.resolve(document)).error).toContain('workspace-relative paths');

  setup.configuration.set(root, { extensionFiles: ['extension.json'] });
  setup.files.set('/work/store/extension.json', 'module.exports = { register() {} };');
  expect((await manager.resolve(document)).error).toContain('not valid JSON');

  setup.configuration.set(root, { extensionFiles: ['throws-extension.json'] });
  setup.files.set('/work/store/throws-extension.json', '__THROW_STRING__');
  expect((await manager.resolve(document)).error).toContain('simulated file system failure');

  setup.files.set('/work/store/extension.json', JSON.stringify({ schemaVersion: 1, name: '@acme/missing-fields' }));
  setup.configuration.set(root, { extensionFiles: ['extension.json'] });
  manager.invalidate(root);
  expect((await manager.resolve(document)).error).toContain('must be a non-empty string');

  setup.configuration.set('file:///outside/app.ts', { extensionFiles: ['extension.json'] });
  const outside = await manager.resolve(createDocument('/outside/app.ts'));
  expect(outside.error).toContain('require a workspace folder');
  expect(extensionFilesKey({ self: null })).toBe('{"self":null}');
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  expect(extensionFilesKey(cycle)).toBe('[unserializable extensionFiles]');
  expect(failureMessage(new Error('compiler failure'))).toBe('compiler failure');
  expect(failureMessage('host failure')).toBe('host failure');
  manager.dispose();
});

it('refreshes only folders affected by editor configuration changes', async () => {
  const setup = createEditor();
  const manager = createProjectContextManager(setup.editor);
  const refreshed: string[] = [];
  manager.onDidChange((key: string) => refreshed.push(key));
  manager.start();

  setup.configurationListeners[0]?.({
    affectsConfiguration: (_section, scope) => (scope as { path: string }).path === '/work/admin',
  });

  expect(refreshed).toEqual(['file:///work/admin']);
  expect(setup.watchers).toHaveLength(4);
  manager.dispose();
});

it('handles unrelated configuration events, workspace-folder changes, and repeated starts', () => {
  const setup = createEditor();
  const manager = createProjectContextManager(setup.editor);
  const refreshed: string[] = [];
  const listener = manager.onDidChange((key: string) => refreshed.push(key));
  expect(manager.start()).toBe(manager);
  expect(manager.start()).toBe(manager);

  setup.configurationListeners[0]?.({});
  expect(refreshed).toEqual(['file:///work/store', 'file:///work/admin']);

  setup.configurationListeners[0]?.({
    affectsConfiguration: () => false,
  });
  expect(refreshed).toHaveLength(2);

  setup.folders.push({ name: 'docs', uri: createUri('/work/docs') });
  setup.folderListeners[0]?.();
  expect(refreshed.slice(2)).toEqual(['file:///work/store', 'file:///work/admin', 'file:///work/docs', '<default>']);
  listener.dispose();
  manager.invalidate('file:///work/store');
  expect(refreshed).toHaveLength(6);
  manager.dispose();
});

it('retries a read if its project snapshot is invalidated while the theme file is loading', async () => {
  const setup = createEditor();
  const originalReadFile = setup.editor.workspace.fs.readFile;
  let releaseRead: (() => void) | undefined;
  const waiting = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  let readCount = 0;
  setup.editor.workspace.fs.readFile = async (uri: { path: string }) => {
    readCount += 1;
    if (readCount === 1) {
      await waiting;
    }
    return originalReadFile(uri);
  };
  const manager = createProjectContextManager(setup.editor);
  const document = createDocument('/work/store/src/app.ts');
  const pending = manager.resolve(document);
  manager.invalidate('file:///work/store');
  releaseRead?.();

  await expect(pending).resolves.toMatchObject({ sourceUri: 'file:///work/store/styles/theme.css' });
  expect(readCount).toBe(2);
  manager.dispose();
});

it('reports invalid path, conflicting setting, missing file, and parser errors without losing the cause', async () => {
  const setup = createEditor();
  const root = setup.folders[0]!.uri.toString();
  const manager = createProjectContextManager(setup.editor);
  setup.configuration.set(root, { themeFile: '../outside.css' });
  const traversal = await manager.resolve(createDocument('/work/store/src/app.ts'));
  expect(traversal.error).toContain('workspace-relative');

  setup.configuration.set(root, { theme: '@theme { --color-brand: red; }', themeFile: 'theme.css' });
  manager.invalidate('file:///work/store');
  const conflict = await manager.resolve(createDocument('/work/store/src/app.ts'));
  expect(conflict.error).toContain('Set either');

  setup.configuration.set(root, { theme: 42 });
  manager.invalidate('file:///work/store');
  const invalidType = await manager.resolve(createDocument('/work/store/src/app.ts'));
  expect(invalidType.error).toContain('settings must be strings');

  setup.configuration.set(root, { themeFile: 'missing.css' });
  manager.invalidate('file:///work/store');
  const missing = await manager.resolve(createDocument('/work/store/src/app.ts'));
  expect(missing.error).toContain('Could not read CSSX theme file');

  setup.configuration.set(root, { themeFile: 'throws.css' });
  setup.files.set('/work/store/throws.css', '__THROW_STRING__');
  manager.invalidate('file:///work/store');
  const failedRead = await manager.resolve(createDocument('/work/store/src/app.ts'));
  expect(failedRead.error).toContain('simulated file system failure');

  setup.configuration.set(root, { theme: '@utility invalid { color red; }' });
  manager.invalidate('file:///work/store');
  const malformed = await manager.resolve(createDocument('/work/store/src/app.ts'));
  expect(malformed.error).toContain('CSSX @utility');

  setup.configuration.set('file:///outside/app.ts', { themeFile: 'theme.css' });
  const outside = await manager.resolve(createDocument('/outside/app.ts'));
  expect(outside.error).toContain('workspace-relative');
  manager.dispose();
});

it('uses the default theme without a workspace and rejects unsafe theme paths', async () => {
  expect(folderKey(undefined)).toBe('<default>');
  expect(folderKey({ uri: createUri('/workspace') })).toBe('file:///workspace');
  expect(isWorkspaceRelative('styles/theme.css')).toBe(true);
  expect(isWorkspaceRelative('../theme.css')).toBe(false);
  expect(isWorkspaceRelative('/theme.css')).toBe(false);
  expect(isWorkspaceRelative('C:\\theme.css')).toBe(false);
  expect(isWorkspaceRelative('')).toBe(false);

  const manager = createProjectContextManager({});
  const project = await manager.resolve(createDocument('/single-file.ts'));
  expect(project.error).toBeUndefined();
  expect(project.theme).toBeDefined();
  expect(manager.start().start()).toBe(manager);
  manager.dispose();
});

it('scopes default-project refreshes when no workspace folders are open', async () => {
  const configurationListeners: Array<(event: { affectsConfiguration?: (section: string) => boolean }) => void> = [];
  const folderListeners: Array<() => void> = [];
  const editor = {
    workspace: {
      workspaceFolders: undefined,
      getConfiguration: () => ({ get: (_name: string, fallback: unknown) => fallback }),
      onDidChangeConfiguration: (
        listener: (event: { affectsConfiguration?: (section: string) => boolean }) => void,
      ) => (configurationListeners.push(listener), { dispose: vi.fn() }),
      onDidChangeWorkspaceFolders: (listener: () => void) => (folderListeners.push(listener), { dispose: vi.fn() }),
    },
  };
  const manager = createProjectContextManager(editor);
  const refreshed: string[] = [];
  manager.onDidChange((key: string) => refreshed.push(key));
  manager.start();

  configurationListeners[0]?.({ affectsConfiguration: () => false });
  expect(refreshed).toEqual([]);
  configurationListeners[0]?.({ affectsConfiguration: () => true });
  expect(refreshed).toEqual(['<default>']);
  configurationListeners[0]?.({});
  expect(refreshed).toEqual(['<default>', '<default>']);
  folderListeners[0]?.();
  expect(refreshed).toEqual(['<default>', '<default>', '<default>']);
  await expect(manager.resolve(createDocument('/single-file.ts'))).resolves.toMatchObject({
    error: undefined,
    theme: expect.any(Object),
  });
  manager.dispose();
});
