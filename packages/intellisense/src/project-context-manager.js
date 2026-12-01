'use strict';
/* eslint-disable @typescript-eslint/no-require-imports */

/** Creates immutable project snapshots with the compiler's resolver. */
const { createProjectSnapshot } = require('./project-resolver');

/** VS Code settings group used by project-aware IntelliSense. */
const SECTION = 'cssxIntelliSense';

/** Loads separate CSSX themes per workspace folder and watches their configured files. */
function createProjectContextManager(editor) {
  const contexts = new Map();
  const listeners = new Set();
  const watchers = new Map();
  const subscriptions = [];
  let started = false;

  /** Resolves the current project snapshot for one document's own workspace folder. */
  async function resolve(document) {
    const folder = editor.workspace?.getWorkspaceFolder?.(document.uri);
    const key = folderKey(folder);
    const scope = folder?.uri ?? document.uri;
    const configuration = editor.workspace?.getConfiguration?.(SECTION, scope) ?? {
      get: (_name, fallback) => fallback,
    };
    const theme = configuration.get('theme', '');
    const themeFile = configuration.get('themeFile', '');
    const policy = configuration.get('policy', {});
    const policySignature = policyKey(policy);
    const signature = `${String(theme)}\u0000${String(themeFile)}\u0000${policySignature}\u0000${folder?.uri?.toString?.() ?? ''}`;
    const cached = contexts.get(key);
    if (cached?.signature === signature) {
      return cached.promise;
    }

    const state = { signature, promise: loadSnapshot(folder, theme, themeFile, policy) };
    contexts.set(key, state);
    const snapshot = await state.promise;
    if (contexts.get(key) !== state) {
      return resolve(document);
    }
    return snapshot;
  }

  /** Subscribes to invalidations for one project root. */
  function onDidChange(listener) {
    listeners.add(listener);
    return { dispose: () => listeners.delete(listener) };
  }

  /** Starts scoped theme watchers and configuration/workspace subscriptions. */
  function start() {
    if (started) {
      return manager;
    }
    started = true;
    rebuildWatchers();
    const configurationChanged = editor.workspace?.onDidChangeConfiguration?.((event) => {
      const folders = editor.workspace?.workspaceFolders ?? [];
      if (typeof event?.affectsConfiguration === 'function') {
        if (folders.length > 0) {
          const affected = folders.filter((folder) => event.affectsConfiguration(SECTION, folder.uri));
          if (affected.length === 0) {
            return;
          }
          const keys = affected.map((folder) => folderKey(folder));
          for (const key of keys) {
            contexts.delete(key);
          }
          rebuildWatchers();
          for (const key of keys) {
            notify(key);
          }
          return;
        }
        if (!event.affectsConfiguration(SECTION)) {
          return;
        }
        contexts.delete('<default>');
        rebuildWatchers();
        notify('<default>');
        return;
      }
      const keys = folders.length > 0 ? folders.map((folder) => folderKey(folder)) : ['<default>'];
      for (const key of keys) {
        contexts.delete(key);
      }
      rebuildWatchers();
      for (const key of keys) {
        notify(key);
      }
    });
    const foldersChanged = editor.workspace?.onDidChangeWorkspaceFolders?.(() => {
      contexts.clear();
      rebuildWatchers();
      for (const folder of editor.workspace?.workspaceFolders ?? []) {
        notify(folderKey(folder));
      }
      notify('<default>');
    });
    subscriptions.push(configurationChanged, foldersChanged);
    return manager;
  }

  /** Clears one folder's cache and asks the extension to refresh its open documents. */
  function invalidate(key) {
    contexts.delete(key);
    notify(key);
  }

  /** Releases all file watchers and VS Code event subscriptions. */
  function dispose() {
    for (const subscription of subscriptions.splice(0)) {
      subscription?.dispose?.();
    }
    disposeWatchers();
    listeners.clear();
    contexts.clear();
    started = false;
  }

  /** Notifies extension providers that one project snapshot needs refresh. */
  function notify(key) {
    for (const listener of listeners) {
      listener(key);
    }
  }

  /** Disposes the watchers and listeners created for the current workspace roots. */
  function disposeWatchers() {
    for (const values of watchers.values()) {
      for (const value of values) {
        value?.dispose?.();
      }
    }
    watchers.clear();
  }

  /** Recreates one watcher for each valid workspace-relative theme file. */
  function rebuildWatchers() {
    disposeWatchers();
    for (const folder of editor.workspace?.workspaceFolders ?? []) {
      const configuration = editor.workspace.getConfiguration(SECTION, folder.uri);
      const themeFile = configuration.get('themeFile', '');
      if (typeof themeFile !== 'string' || themeFile.length === 0 || !isWorkspaceRelative(themeFile)) {
        continue;
      }
      const watcher = editor.workspace.createFileSystemWatcher(new editor.RelativePattern(folder, themeFile));
      const key = folderKey(folder);
      const changed = () => invalidate(key);
      const handles = [
        watcher.onDidCreate?.(changed),
        watcher.onDidChange?.(changed),
        watcher.onDidDelete?.(changed),
      ].filter(Boolean);
      watchers.set(key, [watcher, ...handles]);
    }
  }

  /** Loads and parses a configured theme without evaluating project JavaScript. */
  async function loadSnapshot(folder, theme, themeFile, policy) {
    if (typeof theme !== 'string' || typeof themeFile !== 'string') {
      return createProjectSnapshot('', {
        error: 'CSSX theme settings must be strings.',
        policy,
        rootPath: folder?.uri?.path,
      });
    }
    if (theme && themeFile) {
      return createProjectSnapshot('', {
        error: 'Set either cssxIntelliSense.theme or themeFile, not both.',
        policy,
        rootPath: folder?.uri?.path,
      });
    }
    if (!themeFile) {
      return createProjectSnapshot(theme, { policy, rootPath: folder?.uri?.path });
    }
    if (!folder || !isWorkspaceRelative(themeFile)) {
      return createProjectSnapshot('', {
        error: `CSSX themeFile must be a workspace-relative path: ${themeFile}`,
        policy,
        rootPath: folder?.uri?.path,
      });
    }
    try {
      const uri = editor.Uri.joinPath(folder.uri, ...themeFile.split(/[\\/]+/).filter(Boolean));
      const content = await editor.workspace.fs.readFile(uri);
      return createProjectSnapshot(new TextDecoder().decode(content), {
        policy,
        sourceUri: uri.toString(),
        rootPath: folder.uri.path,
      });
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      return createProjectSnapshot('', {
        error: `Could not read CSSX theme file "${themeFile}": ${message}`,
        policy,
        rootPath: folder.uri.path,
      });
    }
  }

  const manager = { dispose, invalidate, onDidChange, resolve, start };
  return manager;
}

/** Returns a stable cache key for a workspace folder or single-file context. */
function folderKey(folder) {
  return folder?.uri?.toString?.() ?? '<default>';
}

/** Rejects absolute paths and parent traversal in a configured theme file path. */
function isWorkspaceRelative(filename) {
  return (
    filename.length > 0 &&
    !filename.startsWith('/') &&
    !/^[a-z]:[\\/]/i.test(filename) &&
    !filename.split(/[\\/]+/).includes('..')
  );
}

/** Produces a cache key for the JSON policy without letting invalid settings break resolution. */
function policyKey(policy) {
  try {
    return JSON.stringify(policy);
  } catch {
    return '[unserializable policy]';
  }
}

module.exports = { createProjectContextManager, folderKey, isWorkspaceRelative };
