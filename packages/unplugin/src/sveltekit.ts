import type { Plugin } from 'vite';

import type { CssxPluginOptions } from './core/options';
import { vite } from './core/unplugin-factory';

export type { CssxPluginOptions } from './core/options';

/**
 * Creates the Vite adapter for SvelteKit projects.
 *
 * SvelteKit serves application HTML through its SSR pipeline and does not
 * support Vite's `transformIndexHtml` hook. The generic Vite adapter's HTML
 * hook only injects CSSX's development HMR client, so this entrypoint omits it
 * while retaining the shared CSSX transform and stylesheet hooks.
 *
 * @param options Adapter options.
 * @returns The SvelteKit-compatible Vite plugin.
 */
export default function cssxSvelteKit(options: CssxPluginOptions = {}): Plugin {
  const plugin = vite(options);
  return { ...plugin, transformIndexHtml: undefined } as Plugin;
}
