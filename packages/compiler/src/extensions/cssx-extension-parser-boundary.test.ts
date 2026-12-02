import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defineCssxExtension, mergeCssxExtensionTheme } from './cssx-extension';
import type { CssxExtension } from './cssx-extension';

const themeMock = vi.hoisted(() => ({
  override: null as null | ((source: string, theme: import('../theme/theme').CssxTheme) => unknown),
}));

vi.mock('../theme/theme', async (importOriginal) => {
  const original = await importOriginal<typeof import('../theme/theme')>();
  return {
    ...original,
    parseTheme: (source = '') => {
      const parsed = original.parseTheme(source);
      return (themeMock.override?.(source, parsed) ?? parsed) as typeof parsed;
    },
  };
});

const extension: CssxExtension = {
  schemaVersion: 1,
  name: '@acme/cssx-parser-probe',
  version: '1.0.0',
  cssxApi: '^1.0.0',
  utilities: [{ name: 'parser-probe', declarations: [{ property: 'display', value: 'block' }] }],
  variants: [{ name: 'parser-state', selector: '&[data-state="open"]' }],
};

describe('CSSX extension parser boundary', () => {
  beforeEach(() => {
    themeMock.override = null;
  });

  it('rejects parser output that changes theme mode, prefix, tokens, or keyframes', () => {
    themeMock.override = (source, parsed) => (source.includes('@utility') ? { ...parsed, mode: 'static' } : parsed);
    expect(() => defineCssxExtension(extension)).toThrow('may only declare static utilities and custom variants');

    themeMock.override = (source, parsed) => (source.includes('@utility') ? { ...parsed, prefix: 'custom' } : parsed);
    expect(() => defineCssxExtension(extension)).toThrow('may only declare static utilities and custom variants');

    themeMock.override = (source, parsed) =>
      source.includes('@utility') ? { ...parsed, tokens: { ...parsed.tokens, '--color-extra': 'red' } } : parsed;
    expect(() => defineCssxExtension(extension)).toThrow('may only declare static utilities and custom variants');

    themeMock.override = (source, parsed) =>
      source.includes('@utility')
        ? { ...parsed, keyframes: { ...parsed.keyframes, extra: 'from { opacity: 0; }' } }
        : parsed;
    expect(() => defineCssxExtension(extension)).toThrow('may only declare static utilities and custom variants');
  });

  it('rejects parser output that adds definitions or changes declared utility and variant data', () => {
    themeMock.override = (source, parsed) =>
      source.includes('@utility')
        ? { ...parsed, utilities: { ...parsed.utilities, injected: parsed.utilities?.['parser-probe'] } }
        : parsed;
    expect(() => defineCssxExtension(extension)).toThrow(
      'utility declarations must stay inside their declared utility names',
    );

    themeMock.override = (source, parsed) => {
      if (!source.includes('@utility')) {
        return parsed;
      }
      const utility = parsed.utilities?.['parser-probe'];
      return {
        ...parsed,
        utilities: {
          ...parsed.utilities,
          'parser-probe': utility && {
            ...utility,
            declarations: [{ property: 'display', value: 'inline' }],
          },
        },
      };
    };
    expect(() => defineCssxExtension(extension)).toThrow('contains syntax outside its declared static declarations');

    themeMock.override = (source, parsed) =>
      source.includes('@utility')
        ? { ...parsed, customVariants: { ...parsed.customVariants, injected: { name: 'injected' } } }
        : parsed;
    expect(() => defineCssxExtension(extension)).toThrow(
      'variant declarations must stay inside their declared variant names',
    );

    themeMock.override = (source, parsed) => {
      if (!source.includes('@utility')) {
        return parsed;
      }
      const variant = parsed.customVariants?.['parser-state'];
      return {
        ...parsed,
        customVariants: {
          ...parsed.customVariants,
          'parser-state': variant && { ...variant, selector: '&:hover' },
        },
      };
    };
    expect(() => defineCssxExtension(extension)).toThrow('did not preserve its declared selector');
  });

  it('preserves parser diagnostics and labels failures while merging the combined project theme', () => {
    themeMock.override = (source) => {
      if (source.includes('@utility')) {
        throw new Error('rejected extension parse');
      }
      return undefined as never;
    };
    expect(() => defineCssxExtension(extension)).toThrow(
      'CSSX extension "@acme/cssx-parser-probe" v1.0.0: rejected extension parse',
    );

    themeMock.override = (source) => {
      if (source.includes('@utility')) {
        throw 'rejected extension parse';
      }
      return undefined as never;
    };
    expect(() => defineCssxExtension(extension)).toThrow(
      'CSSX extension "@acme/cssx-parser-probe" v1.0.0: rejected extension parse',
    );

    themeMock.override = (source) => {
      if (source.includes('@theme') && source.includes('@utility')) {
        throw new Error('rejected combined theme');
      }
      return undefined as never;
    };
    expect(() => mergeCssxExtensionTheme('@theme { --color-marker: red; }', [extension])).toThrow(
      'CSSX extension theme could not be combined: rejected combined theme',
    );
  });
});
