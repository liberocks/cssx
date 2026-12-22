import { transformSync } from '@babel/core';
import { compileUtilities, createSelectorAliases } from '@cssxio/compiler';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile as compileTailwind } from 'tailwindcss';

import cssxPlugin from '../../packages/babel-plugin/dist/index.js';
import './assert-compiler-build.mjs';
import { bundleCss, bundleJavaScript } from './shared.mjs';
import { createWorkload } from './workload.mjs';

const require = createRequire(import.meta.url);
const benchmarksRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tailwindThemePath = require.resolve('tailwindcss/theme.css');
const tailwindCssPath = require.resolve('tailwindcss/utilities.css');

/** Creates the deterministic browser fixture used to validate benchmark parity. */
export async function createParityFixture() {
  const workload = createWorkload('small');
  const component = workload.components[0];
  if (!component) {
    throw new Error('The small benchmark workload must contain a component.');
  }

  const cssxCandidates = [...component.candidates, 'hover:[opacity:1]'];
  const tailwindCandidates = [...component.tailwindCandidates, 'hover:[opacity:1]'];
  const source = [
    "import * as cssx from '@cssxio/cssx';",
    `const styles = cssx.create({ card: ${JSON.stringify(cssxCandidates.join(' '))} });`,
    'export const props = { card: cssx.props(styles.card) };',
  ].join('\n');
  const transformed = transformSync(source, {
    babelrc: false,
    configFile: false,
    filename: 'benchmark-parity.tsx',
    parserOpts: { sourceType: 'module' },
    plugins: [[cssxPlugin, { mode: 'production' }]],
  });
  if (!transformed?.code) {
    throw new Error('CSSX parity fixture transform returned no code.');
  }

  const metadata = transformed.metadata.cssx ?? {};
  const candidates = metadata.candidates ?? {};
  const compiledCssx = await compileUtilities(
    Object.keys(candidates),
    (candidate) => candidates[candidate] ?? candidate,
    '',
    createSelectorAliases(metadata.composites ?? {}),
    new Set(metadata.atomicClasses ?? []),
  );
  const cssxJavaScript = await bundleJavaScript(transformed.code, benchmarksRoot);
  const cssxModule = await import(`data:text/javascript;base64,${Buffer.from(cssxJavaScript).toString('base64')}`);
  const cssxClassName = cssxModule.props?.card?.className;
  if (typeof cssxClassName !== 'string' || cssxClassName.length === 0) {
    throw new Error('CSSX parity fixture did not produce a generated class name.');
  }

  return {
    cssx: {
      className: cssxClassName,
      css: await bundleCss(compiledCssx.css, benchmarksRoot),
    },
    tailwind: {
      className: tailwindCandidates.join(' '),
      css: await bundleCss(await compileTailwindUtilities(tailwindCandidates), benchmarksRoot),
    },
  };
}

/** Creates a browser fixture with CSSX and Tailwind rules scoped to separate class names. */
export async function createUtilityParityFixture(candidates, themeCss = '') {
  const cssxClassNames = new Map(candidates.map((candidate, index) => [candidate, `cssx-parity-${index}`]));
  const compiledCssx = await compileUtilities(
    candidates,
    (candidate) => cssxClassNames.get(candidate) ?? candidate,
    themeCss,
  );

  return {
    cssx: {
      className: candidates.map((candidate) => cssxClassNames.get(candidate) ?? candidate).join(' '),
      classNames: Object.fromEntries(cssxClassNames),
      css: await bundleCss(compiledCssx.css, benchmarksRoot),
    },
    tailwind: {
      className: candidates.join(' '),
      css: await bundleCss(await compileTailwindUtilities(candidates, themeCss), benchmarksRoot),
    },
  };
}

async function compileTailwindUtilities(candidates, themeCss = '') {
  const tailwindTheme = await readFile(tailwindThemePath, 'utf8');
  const tailwindStylesheet = await readFile(tailwindCssPath, 'utf8');
  const tailwindCompiler = await compileTailwind(
    `@import "tailwindcss/theme.css";\n${themeCss}\n@import "tailwindcss/utilities.css" source(none);`,
    {
      base: dirname(tailwindCssPath),
      loadStylesheet: async (id) => {
        if (id === 'tailwindcss/theme.css') {
          return { content: tailwindTheme, base: dirname(tailwindThemePath) };
        }
        if (id !== 'tailwindcss/utilities.css') {
          throw new Error(`Unexpected Tailwind stylesheet request: ${id}`);
        }
        return { content: tailwindStylesheet, base: dirname(tailwindCssPath) };
      },
    },
  );
  return tailwindCompiler.build(candidates);
}
