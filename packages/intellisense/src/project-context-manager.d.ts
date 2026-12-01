/** One project-specific compiler and policy snapshot used by IntelliSense providers. */
export interface CssxProjectContextSnapshot {
  readonly protocolVersion: 1;
  readonly source: string;
  readonly sourceUri?: string;
  readonly rootPath?: string;
  readonly theme?: object;
  readonly entries: readonly { readonly label: string; readonly detail: string }[];
  readonly error?: string;
  readonly policy: Readonly<{
    readonly rules?: Readonly<Record<string, string>>;
    readonly [key: string]: unknown;
  }>;
  readonly policyError?: string;
}

/** Disposes one VS Code event or watcher subscription. */
export interface CssxProjectContextDisposable {
  dispose(): void;
}

/** Manages cached project snapshots and workspace-scoped invalidation watchers. */
export interface CssxProjectContextManager {
  resolve(document: unknown): Promise<CssxProjectContextSnapshot>;
  start(): CssxProjectContextManager;
  dispose(): void;
  invalidate(key: string): void;
  onDidChange(listener: (key: string) => void): CssxProjectContextDisposable;
}

/** Creates an IntelliSense project-context manager for the supplied editor API. */
export function createProjectContextManager(editor: unknown): CssxProjectContextManager;

/** Serializes editor settings into a stable cache signature. */
export function extensionFilesKey(extensionFiles: unknown): string;

/** Converts thrown errors and non-error values to readable diagnostic text. */
export function failureMessage(failure: unknown): string;

/** Returns a stable cache key for a workspace folder or single-file context. */
export function folderKey(folder: { readonly uri?: { toString?: () => string } } | undefined): string;

/** Rejects absolute paths and parent traversal in a configured theme path. */
export function isWorkspaceRelative(filename: string): boolean;
