import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import { migrateSource } from '../../src/migrate';

describe('migrateSource', () => {
  it('wraps static JSX class strings in CSSX and is idempotent', () => {
    const source = `import React from 'react';
export function Card() {
  return <article className="rounded-lg bg-white p-4" data-testid="card" title="unrelated" />;
}
`;
    const result = migrateSource(source, { filename: 'Card.tsx' });
    expect(result.changed).toBe(true);
    expect(result.transformed).toBe(1);
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('import * as cssxMigrate from "@cssxio/cssx";');
    expect(result.code).toContain('className={cssxMigrate.sx("rounded-lg bg-white p-4")}');
    expect(result.code).toContain('data-testid="card" title="unrelated"');
    expect(result.code).toContain("import React from 'react';");
    const rerun = migrateSource(result.code, { filename: 'Card.tsx' });
    expect(rerun.code).toBe(result.code);
    expect(rerun.changed).toBe(false);
  });

  it('converts supported conditionals, arrays, and imported clsx object maps', () => {
    const source = `import classNames from 'classnames';
import { clsx as cx } from 'clsx';
export const Example = ({ active }: { active: boolean }) => <>
  <div className={active ? 'p-2' : 'p-4'} />
  <div className={cx('px-2', active && 'bg-primary', ['text-sm', false])} />
  <div className={classNames({ 'font-bold': active, 'opacity-50': !active })} />
</>;
`;
    const result = migrateSource(source, { filename: 'Example.tsx' });
    expect(result.changed).toBe(true);
    expect(result.transformed).toBe(3);
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain("cssxMigrate.sx(active ? 'p-2' : 'p-4')");
    expect(result.code).toContain("cssxMigrate.sx('px-2', active && 'bg-primary', ['text-sm', false])");
    expect(result.code).toContain('cssxMigrate.sx(Boolean(active) && "font-bold", Boolean(!active) && "opacity-50")');
    expect(result.code).not.toContain("from 'clsx'");
    expect(result.code).not.toContain("from 'classnames'");
    expect(migrateSource(result.code, { filename: 'Example.tsx' }).code).toBe(result.code);
  });

  it('converts a static CVA recipe used only as a JSX className to variants and props', () => {
    const source = `import { cva } from 'class-variance-authority';
const buttonVariants = cva('inline-flex items-center', {
  variants: { intent: { primary: 'bg-primary text-white', outline: 'border bg-transparent' } },
  defaultVariants: { intent: 'primary' },
});
export function Button({ intent }: { intent: 'primary' | 'outline' }) {
  return <button className={buttonVariants({ intent })} data-testid="button" />;
}
`;
    const result = migrateSource(source, { filename: 'Button.tsx' });
    expect(result.changed).toBe(true);
    expect(result.transformed).toBe(2);
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain("cssxMigrate.variants({ base: 'inline-flex items-center', variants:");
    expect(result.code).toContain('className={cssxMigrate.props(buttonVariants({ intent })).className}');
    expect(result.code).toContain('data-testid="button"');
    expect(result.code).not.toContain("from 'class-variance-authority'");
    expect(migrateSource(result.code, { filename: 'Button.tsx' }).code).toBe(result.code);
  });

  it('leaves computed classes, runtime templates, unknown helpers, and unsupported CVA uses unchanged with ranges', () => {
    const source = `import { cva } from 'class-variance-authority';
const variants = cva('block', { variants: { size: { sm: 'p-2' } } });
const retained = variants({ size: 'sm' });
export const Example = ({ extra }: { extra: string }) => <>
  <div className={\`p-2 \${extra}\`} />
  <div className={cn('p-2', extra)} />
  <div className={extra} />
</>;
`;
    const result = migrateSource(source, { filename: 'Example.tsx' });
    expect(result.changed).toBe(false);
    expect(result.code).toBe(source);
    expect(result.diagnostics.map(({ code }) => code)).toEqual([
      'CSSX_MIGRATE_CVA',
      'CSSX_MIGRATE_DYNAMIC',
      'CSSX_MIGRATE_HELPER',
      'CSSX_MIGRATE_DYNAMIC',
    ]);
    expect(
      result.diagnostics.every(
        ({ line, column, start, end, followUp }) => line > 0 && column > 0 && end >= start && followUp.length > 0,
      ),
    ).toBe(true);
  });

  it('keeps parser failures byte-for-byte unchanged and ignores unsupported filename extensions', () => {
    const broken = `export const Example = () => <div className="p-2";`;
    const parsed = migrateSource(broken, { filename: 'Broken.tsx' });
    expect(parsed.code).toBe(broken);
    expect(parsed.changed).toBe(false);
    expect(parsed.diagnostics[0]?.code).toBe('CSSX_MIGRATE_PARSE');
    const markdown = '<div className="p-2" />';
    expect(migrateSource(markdown, { filename: 'README.md' })).toEqual({
      code: markdown,
      changed: false,
      transformed: 0,
      diagnostics: [],
    });
  });

  it('does not migrate a shadowed class helper or an exported CVA recipe', () => {
    const shadowed = `import { clsx } from 'clsx';
export function Button(clsx: (input: string) => string) {
  return <button className={clsx('px-4')} />;
}`;
    const shadowedResult = migrateSource(shadowed, { filename: 'Button.tsx' });
    expect(shadowedResult.code).toBe(shadowed);
    expect(shadowedResult.diagnostics[0]?.code).toBe('CSSX_MIGRATE_HELPER');

    const exported = `import { cva } from 'class-variance-authority';
export const buttonVariants = cva('inline-flex', { variants: { intent: { primary: 'bg-primary' } } });
export const Button = () => <button className={buttonVariants({ intent: 'primary' })} />;`;
    const exportedResult = migrateSource(exported, { filename: 'Button.tsx' });
    expect(exportedResult.code).toBe(exported);
    expect(exportedResult.diagnostics[0]?.code).toBe('CSSX_MIGRATE_CVA');
  });

  it('migrates the pinned shadcn Button fixture while preserving component props and caller classes', async () => {
    const source = await readFile(new URL('../fixtures/shadcn-button.before.tsx', import.meta.url), 'utf8');
    const result = migrateSource(source, { filename: 'shadcn-button.tsx' });
    const typecheckedOutput = await readFile(new URL('../fixtures/shadcn-button.after.tsx', import.meta.url), 'utf8');
    expect(result.changed).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('cssxMigrate.variants({ base:');
    expect(result.code).toContain('cssxMigrate.props(buttonVariants({');
    expect(result.code).toContain('className: props.className');
    expect(result.code).toContain("data-testid={props['data-testid']}");
    expect(result.code).toContain('disabled={props.disabled}');
    expect(result.code).not.toContain('class-variance-authority');
    expect(typecheckedOutput).toContain("import * as cssxMigrate from '@cssxio/cssx';");
    expect(typecheckedOutput).toContain('className: props.className');
  });
});
