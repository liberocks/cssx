import { describe, expect, it } from 'vitest';

import type { ModuleCssxData } from '../transforms/module-cssx-data';
import { createViteChunkStyleHooks } from './vite-chunk-styles';

const moduleData: ModuleCssxData = {
  id: '/project/src/card.tsx',
  rules: [],
  candidates: { 'p-4': 's0x' },
  composites: {},
  atomicClasses: ['s0x'],
  origins: { 'p-4': { line: 1, column: 4 } },
  cssOnlySignature: '',
};

function makeHooks(data = new Map([[moduleData.id, moduleData]])) {
  return createViteChunkStyleHooks({
    dataById: data,
    options: { sourceMap: true, preflight: false },
    projectRoot: () => '/project',
    getTheme: async () => undefined,
  });
}

describe('Vite chunk stylesheets', () => {
  it('resolves and compiles the registered source module with its source map', async () => {
    const hooks = makeHooks();
    const request = hooks.requestFor(String.raw`\project\src\card.tsx?import`);
    const virtualId = hooks.resolveId(request);

    expect(request).toMatch(/^virtual:cssx-module-[a-z0-9]+\.css$/);
    expect(virtualId).toBe(`\0${request}`);
    const result = await hooks.load(virtualId!);

    expect(result).toMatchObject({ code: expect.stringContaining('.s0x{padding:'), map: { version: 3 } });
  });

  it('compiles the shared global stylesheet and leaves unknown virtual IDs alone', async () => {
    const hooks = makeHooks(new Map());

    expect(hooks.resolveId('virtual:cssx-global.css')).toBe('\0virtual:cssx-global.css');
    expect(hooks.resolveId('virtual:cssx-module-missing.css')).toBeUndefined();
    expect(await hooks.load('\0virtual:unrelated.css')).toBeUndefined();
    await expect(hooks.load('\0virtual:cssx-global.css')).resolves.toBe('');
  });

  it('uses preflight by default for the shared global stylesheet', async () => {
    const hooks = createViteChunkStyleHooks({
      dataById: new Map(),
      options: {},
      projectRoot: () => '/project',
      getTheme: async () => undefined,
    });

    await expect(hooks.load('\0virtual:cssx-global.css')).resolves.toContain('body{margin:0;line-height:inherit}');
  });

  it('reports missing module data after a virtual stylesheet has been registered', async () => {
    const data = new Map([[moduleData.id, moduleData]]);
    const hooks = makeHooks(data);
    const request = hooks.requestFor(moduleData.id);
    data.clear();

    await expect(hooks.load(hooks.resolveId(request)!)).rejects.toThrow(
      'CSSX Vite chunk stylesheet has no source data for "/project/src/card.tsx".',
    );
  });

  it('rejects colliding stable virtual stylesheet IDs', () => {
    const hooks = makeHooks();
    const first = 'module-69059';
    const second = 'module-155914';

    hooks.requestFor(first);
    expect(() => hooks.requestFor(second)).toThrow('CSSX Vite chunk stylesheet ID collision');
  });
});
