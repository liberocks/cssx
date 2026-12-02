'use strict';
/* eslint-disable @typescript-eslint/no-require-imports */

/** Creates immutable project snapshots with the compiler's resolver. */
const { createProjectSnapshot } = require('./project-resolver');
/** Imports the public compiler API used to merge configured extension definitions. */
const { mergeCssxExtensionTheme } = require('@cssxio/compiler');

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
    const extensionFiles = configuration.get('extensionFiles', []);
    const policy = configuration.get('policy', {});
    const policySignature = policyKey(policy);
    const extensionFilesSignature = extensionFilesKey(extensionFiles);
    const signature = `${String(theme)}\u0000${String(themeFile)}\u0000${extensionFilesSignature}\u0000${policySignature}\u0000${folder?.uri?.toString?.() ?? ''}`;
    const cached = contexts.get(key);
    if (cached?.signature === signature) {
      return cached.promise;
    }

    const state = { signature, promise: loadSnapshot(folder, theme, themeFile, policy, extensionFiles) };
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

  /** Recreates watchers for every valid workspace-relative theme or extension file. */
  function rebuildWatchers() {
    disposeWatchers();
    for (const folder of editor.workspace?.workspaceFolders ?? []) {
      const configuration = editor.workspace.getConfiguration(SECTION, folder.uri);
      const themeFile = configuration.get('themeFile', '');
      const key = folderKey(folder);
      const changed = () => invalidate(key);
      const extensionFiles = configuration.get('extensionFiles', []);
      const files = [themeFile, ...(Array.isArray(extensionFiles) ? extensionFiles : [])];
      const handles = [];
      for (const filename of new Set(files)) {
        if (typeof filename !== 'string' || filename.length === 0 || !isWorkspaceRelative(filename)) {
          continue;
        }
        const watcher = editor.workspace.createFileSystemWatcher(new editor.RelativePattern(folder, filename));
        handles.push(
          watcher,
          watcher.onDidCreate?.(changed),
          watcher.onDidChange?.(changed),
          watcher.onDidDelete?.(changed),
        );
      }
      if (handles.length > 0) {
        watchers.set(key, handles.filter(Boolean));
      }
    }
  }

  /** Loads and parses a configured theme without evaluating project JavaScript. */
  async function loadSnapshot(folder, theme, themeFile, policy, extensionFiles) {
    if (typeof theme !== 'string' || typeof themeFile !== 'string') {
      return createProjectSnapshot('', {
        error: 'CSSX theme settings must be strings.',
        policy,
        rootPath: folder?.uri?.path,
      });
    }
    if (
      !Array.isArray(extensionFiles) ||
      extensionFiles.some((filename) => typeof filename !== 'string' || !filename.trim())
    ) {
      return createProjectSnapshot('', {
        error: 'CSSX extensionFiles must be an array of non-empty workspace-relative JSON file paths.',
        policy,
        rootPath: folder?.uri?.path,
      });
    }
    const invalidExtensionPath = extensionFiles.find((filename) => !isWorkspaceRelative(filename));
    if (invalidExtensionPath !== undefined) {
      return createProjectSnapshot('', {
        error: `CSSX extensionFiles must contain workspace-relative paths: ${invalidExtensionPath}`,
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
    if (themeFile && (!folder || !isWorkspaceRelative(themeFile))) {
      return createProjectSnapshot('', {
        error: `CSSX themeFile must be a workspace-relative path: ${themeFile}`,
        policy,
        rootPath: folder?.uri?.path,
      });
    }
    let source = theme;
    let sourceUri;
    if (themeFile) {
      try {
        const uri = editor.Uri.joinPath(folder.uri, ...themeFile.split(/[\\/]+/).filter(Boolean));
        const content = await editor.workspace.fs.readFile(uri);
        source = new TextDecoder().decode(content);
        sourceUri = uri.toString();
      } catch (failure) {
        const message = failure instanceof Error ? failure.message : String(failure);
        return createProjectSnapshot('', {
          error: `Could not read CSSX theme file "${themeFile}": ${message}`,
          policy,
          rootPath: folder.uri.path,
        });
      }
    }
    if (extensionFiles.length > 0 && !folder) {
      return createProjectSnapshot('', {
        error: 'CSSX extensionFiles require a workspace folder so their paths can be resolved safely.',
        policy,
      });
    }
    const extensions = [];
    for (const filename of extensionFiles) {
      try {
        const uri = editor.Uri.joinPath(folder.uri, ...filename.split(/[\\/]+/).filter(Boolean));
        const content = new TextDecoder().decode(await editor.workspace.fs.readFile(uri));
        try {
          extensions.push(JSON.parse(content));
        } catch (failure) {
          const message = String(failure);
          throw new Error(`file is not valid JSON: ${message}`);
        }
      } catch (failure) {
        const message = failureMessage(failure);
        return createProjectSnapshot('', {
          error: `Could not read CSSX extension manifest "${filename}": ${message}`,
          policy,
          rootPath: folder.uri.path,
        });
      }
    }
    try {
      source = mergeCssxExtensionTheme(source, extensions);
    } catch (failure) {
      const message = failureMessage(failure);
      return createProjectSnapshot('', {
        error: message,
        policy,
        rootPath: folder?.uri?.path,
      });
    }
    return createProjectSnapshot(source, { policy, sourceUri, rootPath: folder?.uri?.path });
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

/** Produces a stable configuration signature even for invalid editor settings. */
function extensionFilesKey(extensionFiles) {
  try {
    return JSON.stringify(extensionFiles);
  } catch {
    return '[unserializable extensionFiles]';
  }
}

/** Converts editor and compiler failures into stable, readable diagnostics. */
function failureMessage(failure) {
  return failure instanceof Error ? failure.message : String(failure);
}

module.exports = { createProjectContextManager, extensionFilesKey, failureMessage, folderKey, isWorkspaceRelative };
