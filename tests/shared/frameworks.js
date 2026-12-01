import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(import.meta.dirname, '../..');
const frameworkRunner = fileURLToPath(new URL('../scripts/start-framework.mjs', import.meta.url));

/** @typedef {'development' | 'production'} VisualMode */

const definitions = {
  astro: { port: 4311 },
  gatsby: { port: 4312 },
  next: { port: 4313 },
  react: { port: 4314 },
  vite: { port: 4315 },
  remix: { port: 4316 },
  solid: { port: 4317 },
  'effect-ui': { port: 4318 },
  hybrid: { port: 4319 },
  'effect-ui-ssr': { port: 4321 },
};

export const frameworks = Object.freeze(Object.keys(definitions));

/** Returns one framework definition after validating its requested mode. */
export function frameworkDefinition(framework, mode) {
  const definition = definitions[framework];
  if (
    !definition ||
    (mode !== 'development' && mode !== 'production') ||
    (framework === 'effect-ui-ssr' && mode !== 'production')
  ) {
    throw new Error(`Unknown CSSX visual test target: ${framework}/${mode}`);
  }
  return definition;
}

/** Returns the isolated web-server configuration for one fixture and mode. */
export function frameworkServer(framework, mode) {
  const definition = frameworkDefinition(framework, mode);
  const command =
    framework === 'effect-ui-ssr'
      ? `"${process.execPath}" "${resolve(root, 'examples/effect-ui/ssr/serve.mjs')}"`
      : `"${process.execPath}" "${frameworkRunner}" ${framework} ${mode}`;
  return {
    cwd: root,
    command,
    url:
      framework === 'effect-ui-ssr'
        ? `http://127.0.0.1:${definition.port}/__health`
        : `http://127.0.0.1:${definition.port}`,
    env:
      framework === 'effect-ui-ssr'
        ? { CSSX_EFFECT_UI_SSR_PORT: String(definition.port), CSSX_EFFECT_UI_STATIC_PORT: '4322' }
        : framework === 'next'
          ? { CSSX_NEXT_BUNDLER: process.env.CSSX_NEXT_BUNDLER ?? (mode === 'development' ? 'turbopack' : 'webpack') }
          : {},
  };
}
