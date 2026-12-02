import { describe, expect, it } from 'vitest';

import { compileStyleMap } from '../composition/compile-style-map';
import { compileStyleMaps } from '../composition/compile-style-maps';
import { compileStyleRecords } from '../composition/compile-style-records';
import {
  CSSX_EXTENSION_API_VERSION,
  defineCssxExtension,
  mergeCssxExtensionTheme,
  resolveCssxExtensions,
} from './cssx-extension';
import type { CssxExtension } from './cssx-extension';

const baseExtension: CssxExtension = {
  schemaVersion: 1,
  name: '@acme/cssx-foundation',
  version: '1.4.0',
  cssxApi: '^1.0.0',
  utilities: [
    {
      name: 'scrollbar-hidden',
      declarations: [
        { property: 'scrollbar-width', value: 'none' },
        { property: 'display', value: 'none', selectorSuffix: '::-webkit-scrollbar' },
      ],
    },
  ],
  variants: [{ name: 'data-open', selector: '&:where([data-state="open"])' }],
};

describe('CSSX declarative extension API', () => {
  it('supports utility-only and variant-only manifests with omitted optional arrays', () => {
    const utilityOnly = defineCssxExtension({
      schemaVersion: 1,
      name: 'acme-utility-only',
      version: '1.0.0',
      cssxApi: '^1.0.0',
      utilities: [
        {
          name: 'content-empty',
          declarations: [
            { property: 'content', value: '""' },
            { property: '--custom-token', value: 'example' },
          ],
        },
      ],
    });
    const variantOnly = defineCssxExtension({
      schemaVersion: 1,
      name: 'acme-variant-only',
      version: '1.0.0',
      cssxApi: '^1.0.0',
      variants: [{ name: 'hover-card', selector: '&:hover' }],
    });

    expect(resolveCssxExtensions([variantOnly, utilityOnly]).theme).toContain('@utility content-empty');
    expect(resolveCssxExtensions([variantOnly, utilityOnly]).theme).toContain('@custom-variant hover-card');
    expect(resolveCssxExtensions([utilityOnly, variantOnly]).theme).toBe(
      resolveCssxExtensions([variantOnly, utilityOnly]).theme,
    );
    expect(
      mergeCssxExtensionTheme('@utility unrelated { color: red; }\n@custom-variant data-active (&:active);', [
        utilityOnly,
      ]),
    ).toContain('@utility content-empty');
    expect(resolveCssxExtensions([])).toEqual({ extensions: [], theme: '' });
  });

  it('normalizes and freezes public manifests, then orders dependencies deterministically', () => {
    const foundation = defineCssxExtension(baseExtension);
    const components = defineCssxExtension({
      schemaVersion: 1,
      name: '@acme/cssx-components',
      version: '2.1.0',
      cssxApi: '>=1.0.0 <2.0.0',
      dependencies: [{ name: foundation.name, version: '^1.2.0' }],
      utilities: [{ name: 'surface-raised', declarations: [{ property: 'box-shadow', value: '0 1px 2px #0003' }] }],
    });

    const forward = resolveCssxExtensions([components, foundation]);
    const reversed = resolveCssxExtensions([foundation, components]);
    expect(CSSX_EXTENSION_API_VERSION).toBe('1.0.0');
    expect(forward.extensions.map(({ name }) => name)).toEqual([foundation.name, components.name]);
    expect(forward.theme).toBe(reversed.theme);
    expect(Object.isFrozen(foundation)).toBe(true);
    expect(Object.isFrozen(foundation.utilities)).toBe(true);
    expect(Object.isFrozen(foundation.utilities?.[0]?.declarations)).toBe(true);
    expect(forward.theme).toContain('@utility scrollbar-hidden');
    expect(forward.theme).toContain('@custom-variant data-open');
  });

  it('compiles external utilities and custom variants through the standard theme resolver', async () => {
    const extension = defineCssxExtension(baseExtension);
    const result = await compileStyleMap({ panel: 'data-open:scrollbar-hidden' }, { extensions: [extension] });
    const css = result.rules.map(({ css: rule }) => rule).join('');

    expect(css).toContain('[data-state="open"]');
    expect(css).toContain('scrollbar-width:none;');
    expect(css).toContain('::-webkit-scrollbar');

    const maps = await compileStyleMaps(
      { widgets: { panel: 'data-open:scrollbar-hidden' } },
      { extensions: [extension] },
    );
    expect(maps.rules[0]?.css).toContain('[data-state="open"]');
    expect(maps.rules[0]?.css).toContain('scrollbar-width:none;');
    const records = compileStyleRecords({ panel: 'scrollbar-hidden' }, { extensions: [extension] });
    expect(records.candidates.panel).toContain('scrollbar-hidden');
  });

  it('merges extension definitions into project theme and reports collisions by origin', () => {
    const source = '@theme { --color-brand: #123456; }';
    const combined = mergeCssxExtensionTheme(source, [baseExtension]);
    expect(combined).toContain('--color-brand: #123456');
    expect(combined).toContain('@utility scrollbar-hidden');

    expect(() => mergeCssxExtensionTheme('@utility scrollbar-hidden { display: block; }', [baseExtension])).toThrow(
      'CSSX extension "@acme/cssx-foundation" conflicts with project theme: utility "scrollbar-hidden"',
    );
    expect(() => mergeCssxExtensionTheme('@custom-variant data-open (&:hover);', [baseExtension])).toThrow(
      'CSSX extension "@acme/cssx-foundation" conflicts with project theme: variant "data-open"',
    );
    expect(mergeCssxExtensionTheme(source, undefined)).toBe(source);
    expect(mergeCssxExtensionTheme(undefined, undefined)).toBe('');
  });

  it('rejects unsupported fields and malformed manifest values with actionable errors', () => {
    expect(() => defineCssxExtension(null as never)).toThrow('must be an object');
    expect(() => defineCssxExtension({ ...baseExtension, schemaVersion: 2 } as never)).toThrow(
      'schemaVersion must be 1',
    );
    expect(() => defineCssxExtension({ ...baseExtension, privateHook: () => undefined } as never)).toThrow(
      'unsupported field "privateHook"',
    );
    expect(() => defineCssxExtension({ ...baseExtension, name: 'Acme/preset' })).toThrow('lowercase npm package name');
    expect(() => defineCssxExtension({ ...baseExtension, name: ' ' })).toThrow('must be a non-empty string');
    expect(() => defineCssxExtension({ ...baseExtension, version: 'latest' })).toThrow('exact SemVer version');
    expect(() => defineCssxExtension({ ...baseExtension, cssxApi: 'not-semver' })).toThrow('valid SemVer range');
    expect(() => defineCssxExtension({ ...baseExtension, cssxApi: '^2.0.0' })).toThrow(
      `this compiler provides ${CSSX_EXTENSION_API_VERSION}`,
    );
    expect(() => defineCssxExtension({ ...baseExtension, utilities: [], variants: [] })).toThrow(
      'must define at least one utility or variant',
    );
    expect(() => defineCssxExtension({ ...baseExtension, utilities: null } as never)).toThrow(
      'utilities must be an array',
    );
    expect(() => defineCssxExtension({ ...baseExtension, variants: null } as never)).toThrow(
      'variants must be an array',
    );
    expect(() => defineCssxExtension({ ...baseExtension, dependencies: null } as never)).toThrow(
      'dependencies must be an array',
    );
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        utilities: [{ name: 'Not-static', declarations: [{ property: 'display', value: 'block' }] }],
      }),
    ).toThrow('utility name "Not-static" must be lowercase and static');
    expect(() => defineCssxExtension({ ...baseExtension, utilities: [{ name: 'empty', declarations: [] }] })).toThrow(
      'must contain declarations',
    );
    expect(() =>
      defineCssxExtension({ ...baseExtension, variants: [{ name: 'Not-static', selector: '&:hover' }] }),
    ).toThrow('variant name "Not-static" must be lowercase and static');
  });

  it('validates dependency declarations and rejects missing, incompatible, repeated, or cyclic registrations', () => {
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        dependencies: [{ name: '@acme/cssx-base', version: 'bad range' }],
      }),
    ).toThrow('must be a valid SemVer range');
    expect(() =>
      defineCssxExtension({ ...baseExtension, dependencies: [{ name: baseExtension.name, version: '^1.0.0' }] }),
    ).toThrow('cannot depend on itself');
    expect(() =>
      defineCssxExtension({ ...baseExtension, dependencies: [{ name: 'Bad/Name', version: '^1.0.0' }] }),
    ).toThrow('dependency name "Bad/Name" must be a lowercase npm package name');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        dependencies: [
          { name: '@acme/base', version: '^1.0.0' },
          { name: '@acme/base', version: '^1.0.0' },
        ],
      }),
    ).toThrow('lists dependency "@acme/base" more than once');
    expect(() =>
      resolveCssxExtensions([{ ...baseExtension, dependencies: [{ name: '@acme/base', version: '^1.0.0' }] }]),
    ).toThrow('requires "@acme/base"');

    const dependent = {
      ...baseExtension,
      name: '@acme/cssx-dependent',
      dependencies: [{ name: '@acme/cssx-base', version: '^2.0.0' }],
    };
    const wrongBase = { ...baseExtension, name: '@acme/cssx-base', version: '1.0.0' };
    expect(() => resolveCssxExtensions([dependent, wrongBase])).toThrow('requires "@acme/cssx-base" ^2.0.0');

    const cycleA = {
      ...baseExtension,
      name: '@acme/cycle-a',
      dependencies: [{ name: '@acme/cycle-b', version: '^1.0.0' }],
    };
    const cycleB = {
      ...baseExtension,
      name: '@acme/cycle-b',
      dependencies: [{ name: '@acme/cycle-a', version: '^1.0.0' }],
    };
    expect(() => resolveCssxExtensions([cycleA, cycleB])).toThrow('dependency cycle');
  });

  it('rejects duplicate definitions and theme-injection attempts before compilation', () => {
    const duplicate = { ...baseExtension, name: '@acme/cssx-second' };
    expect(() => resolveCssxExtensions([baseExtension, duplicate])).toThrow('both define utility "scrollbar-hidden"');
    expect(() =>
      resolveCssxExtensions([
        baseExtension,
        {
          ...baseExtension,
          name: '@acme/cssx-second',
          utilities: [{ name: 'different', declarations: [{ property: 'display', value: 'block' }] }],
        },
      ]),
    ).toThrow('both define variant "data-open"');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        utilities: [{ name: 'bad-value', declarations: [{ property: 'display', value: 'block; @theme {}' }] }],
      }),
    ).toThrow('invalid CSS value');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        variants: [{ name: 'bad-selector', selector: '&:hover); @theme {}' }],
      }),
    ).toThrow(/CSSX extension .*invalid|CSSX @custom-variant/);
    expect(() => resolveCssxExtensions(null as never)).toThrow('must be an array');
    expect(() => resolveCssxExtensions([baseExtension, baseExtension])).toThrow('registered more than once');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        utilities: [baseExtension.utilities![0]!, baseExtension.utilities![0]!],
      }),
    ).toThrow('defines utility "scrollbar-hidden" more than once');
    expect(() =>
      defineCssxExtension({ ...baseExtension, variants: [baseExtension.variants![0]!, baseExtension.variants![0]!] }),
    ).toThrow('defines variant "data-open" more than once');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        utilities: [{ name: 'bad-property', declarations: [{ property: '1bad', value: 'block' }] }],
      }),
    ).toThrow('invalid CSS property');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        utilities: [
          { name: 'bad-suffix', declarations: [{ property: 'display', value: 'block', selectorSuffix: '&:hover' }] },
        ],
      }),
    ).toThrow('invalid nested selector suffix');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        utilities: [
          { name: 'bad-suffix-type', declarations: [{ property: 'display', value: 'block', selectorSuffix: 1 }] },
        ],
      } as never),
    ).toThrow('invalid nested selector suffix');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        utilities: [{ name: 'bad-value-type', declarations: [{ property: 'display', value: 1 }] }],
      } as never),
    ).toThrow('value must be a non-empty string');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        variants: [{ name: 'empty-selector', selector: ' ' }],
      }),
    ).toThrow('selector must be a non-empty string');
    expect(() =>
      defineCssxExtension({
        ...baseExtension,
        variants: [{ name: 'bad-selector', selector: '&:hover; @theme {}' }],
      }),
    ).toThrow('invalid selector for variant');
  });

  it('sorts dependency, utility, and variant records deterministically', () => {
    const sorted = defineCssxExtension({
      schemaVersion: 1,
      name: '@acme/cssx-sorted',
      version: '1.0.0',
      cssxApi: '^1.0.0',
      dependencies: [
        { name: '@acme/z-base', version: '^1.0.0' },
        { name: '@acme/a-base', version: '^1.0.0' },
      ],
      utilities: [
        { name: 'z-last', declarations: [{ property: 'display', value: 'block' }] },
        { name: 'a-first', declarations: [{ property: 'display', value: 'inline' }] },
      ],
      variants: [
        { name: 'z-last', selector: '&:focus' },
        { name: 'a-first', selector: '&:hover' },
      ],
    });

    expect(sorted.dependencies?.map(({ name }) => name)).toEqual(['@acme/a-base', '@acme/z-base']);
    expect(sorted.utilities?.map(({ name }) => name)).toEqual(['a-first', 'z-last']);
    expect(sorted.variants?.map(({ name }) => name)).toEqual(['a-first', 'z-last']);
  });
});
