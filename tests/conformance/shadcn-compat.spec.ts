import { expect, test } from '@playwright/test';

import { createUtilityParityFixture } from '../../benchmarks/scripts/parity-fixture.mjs';
import {
  shadcnExternalUtilities,
  shadcnHostOnlyClasses,
  shadcnReference,
  shadcnTheme,
  shadcnUtilityFixtures,
} from './shadcn-reference';

const componentNames = Object.keys(shadcnUtilityFixtures) as (keyof typeof shadcnUtilityFixtures)[];
const candidates = [
  ...new Set(componentNames.flatMap((name) => shadcnUtilityFixtures[name].flatMap((group) => group.split(/\s+/)))),
];
const hostOnlyClassNames = [
  ...shadcnExternalUtilities,
  ...shadcnHostOnlyClasses.pluginOutput,
  shadcnHostOnlyClasses.unsupportedArbitrarySelector,
];

function classesFor(
  fixture: Awaited<ReturnType<typeof createUtilityParityFixture>>,
  component: keyof typeof shadcnUtilityFixtures,
  groups: number[],
  engine: 'cssx' | 'tailwind',
): string {
  return groups
    .flatMap((index) => shadcnUtilityFixtures[component][index]?.split(/\s+/) ?? [])
    .map((candidate) => (engine === 'cssx' ? fixture.cssx.classNames[candidate] : candidate))
    .join(' ');
}

const tokenStyles = `
  :root {
    color-scheme: light;
    --radius: 0.625rem;
    --radius-sm: calc(var(--radius) * 0.6);
    --radius-md: calc(var(--radius) * 0.8);
    --radius-lg: var(--radius);
    --radius-xl: calc(var(--radius) * 1.4);
    --radius-2xl: calc(var(--radius) * 1.8);
    --radius-3xl: calc(var(--radius) * 2.2);
    --radius-4xl: calc(var(--radius) * 2.6);
    --background: oklch(1 0 0);
    --foreground: oklch(0.145 0 0);
    --card: oklch(1 0 0);
    --card-foreground: oklch(0.145 0 0);
    --popover: oklch(1 0 0);
    --popover-foreground: oklch(0.145 0 0);
    --primary: oklch(0.205 0 0);
    --primary-foreground: oklch(0.985 0 0);
    --secondary: oklch(0.97 0 0);
    --secondary-foreground: oklch(0.205 0 0);
    --muted: oklch(0.97 0 0);
    --muted-foreground: oklch(0.556 0 0);
    --accent: oklch(0.97 0 0);
    --accent-foreground: oklch(0.205 0 0);
    --destructive: oklch(0.577 0.245 27.325);
    --destructive-foreground: oklch(0.985 0 0);
    --border: oklch(0.922 0 0);
    --input: oklch(0.922 0 0);
    --ring: oklch(0.708 0 0);
    --sidebar: oklch(0.985 0 0);
    --sidebar-foreground: oklch(0.145 0 0);
    --sidebar-accent: oklch(0.97 0 0);
    --sidebar-accent-foreground: oklch(0.205 0 0);
    --sidebar-primary: oklch(0.205 0 0);
    --sidebar-primary-foreground: oklch(0.985 0 0);
    --sidebar-border: oklch(0.922 0 0);
    --sidebar-ring: oklch(0.708 0 0);
  }
  .dark {
    color-scheme: dark;
    --background: oklch(0.145 0 0);
    --foreground: oklch(0.985 0 0);
    --card: oklch(0.205 0 0);
    --card-foreground: oklch(0.985 0 0);
    --popover: oklch(0.205 0 0);
    --popover-foreground: oklch(0.985 0 0);
    --primary: oklch(0.922 0 0);
    --primary-foreground: oklch(0.205 0 0);
    --secondary: oklch(0.269 0 0);
    --secondary-foreground: oklch(0.985 0 0);
    --muted: oklch(0.269 0 0);
    --muted-foreground: oklch(0.708 0 0);
    --accent: oklch(0.269 0 0);
    --accent-foreground: oklch(0.985 0 0);
    --destructive: oklch(0.704 0.191 22.216);
    --destructive-foreground: oklch(0.985 0 0);
    --border: oklch(1 0 0 / 10%);
    --input: oklch(1 0 0 / 15%);
    --ring: oklch(0.556 0 0);
    --sidebar: oklch(0.205 0 0);
    --sidebar-foreground: oklch(0.985 0 0);
    --sidebar-accent: oklch(0.269 0 0);
    --sidebar-accent-foreground: oklch(0.985 0 0);
    --sidebar-primary: oklch(0.488 0.243 264.376);
    --sidebar-primary-foreground: oklch(0.985 0 0);
    --sidebar-border: oklch(1 0 0 / 10%);
    --sidebar-ring: oklch(0.439 0 0);
  }
  html, body { margin: 0; min-height: 100%; }
  body { font: 14px/1.5 ui-sans-serif, system-ui, sans-serif; background: var(--background); color: var(--foreground); }
  *, *::before, *::after { box-sizing: border-box; }
  button, input { font: inherit; }
  .app-caller-override { outline-offset: 2px; }
  .animate-in { --external-animation-class: 1; }
  .prose { --host-plugin-output: 1; }
  dialog { margin: 0; padding: 0; color: inherit; background: transparent; border: 0; }
  .columns { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; padding: 24px; }
  .column { display: grid; align-content: start; gap: 14px; }
  .sample { min-height: 44px; }
  .card-sample { width: 320px; }
  .input-sample { max-width: 320px; }
  .dialog-sample { width: 320px; }
  .overlay-sample { pointer-events: none; }
  .static-portal { pointer-events: none; }
  .table-sample { border-collapse: collapse; }
  h2 { margin: 0; font-size: 14px; }
`;

async function buildFixture() {
  const fixture = await createUtilityParityFixture(candidates, shadcnTheme);
  const render = (engine: 'cssx' | 'tailwind') => {
    const cls = (component: keyof typeof shadcnUtilityFixtures, ...groups: number[]) =>
      classesFor(fixture, component, groups, engine);

    return `
      <h2>${engine === 'cssx' ? 'CSSX adapter' : 'Tailwind reference'}</h2>
      <button class="sample ${cls('button', 0, 1)}" type="button">Save changes</button>
      <button class="sample ${cls('button', 0, 2)}" type="button">Cancel</button>
      <button class="sample ${cls('button', 0, 1)}" type="button" disabled>Disabled action</button>
      <span class="sample ${cls('badge', 0, 1)}">Active</span>
      <section class="sample card-sample ${cls('card', 0)}">
        <header class="${cls('card', 1)}"><strong>Account</strong><p class="${cls('card', 2)}">Billing settings</p></header>
        <div class="${cls('card', 2)} prose">Manage your subscription.</div>
      </section>
      <label class="column"><span>Display name</span><input aria-label="Display name" class="input-sample ${cls('input', 0, 1)} app-caller-override ${shadcnHostOnlyClasses.unsupportedArbitrarySelector}" value="Ada Lovelace" /></label>
      <button type="button" data-modal-trigger aria-haspopup="dialog" aria-controls="${engine}-native-dialog">Open native dialog</button>
      <dialog id="${engine}-native-dialog" data-state="closed" aria-labelledby="${engine}-native-dialog-title" class="dialog-sample ${cls('dialog', 1)}">
        <h3 id="${engine}-native-dialog-title">Native profile dialog</h3>
        <button type="button" data-modal-close autofocus>Close native dialog</button>
      </dialog>
      <div data-testid="dialog-overlay" data-portal="true" data-state="open" class="sample overlay-sample ${cls('dialog', 0)}" aria-hidden="true"></div>
      <section role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-state="open" class="sample dialog-sample static-portal ${cls('dialog', 1)} ${shadcnExternalUtilities[0]}"><h3 id="dialog-title">Edit profile</h3><button type="button">Close</button></section>
      <select aria-label="Choose plan" data-placeholder="" class="sample ${cls('select', 0)}"><option value="" selected disabled>Choose plan</option><option value="starter">Starter</option><option value="pro">Pro</option></select>
      <div role="option" data-state="checked" class="sample ${cls('select', 2)}">Pro</div>
      <div role="option" data-disabled="true" aria-disabled="true" class="sample ${cls('select', 2)}">Unavailable</div>
      <div role="menu" data-portal="true" data-state="open" data-side="bottom" class="sample static-portal ${cls('dropdown-menu', 0)}"><div role="menuitem" class="${cls('dropdown-menu', 1)}">Account</div><div role="menuitem" data-disabled="true" aria-disabled="true" class="${cls('dropdown-menu', 1)}">Delete</div></div>
      <section role="tooltip" data-state="open" data-side="bottom" class="sample static-portal ${cls('popover', 0)}">Profile details</section>
      <div role="tablist" class="sample ${cls('tabs', 0)}"><button role="tab" aria-selected="true" data-state="active" class="${cls('tabs', 1)}">Overview</button></div>
      <aside role="dialog" aria-modal="true" data-state="open" data-side="right" dir="ltr" class="sample static-portal ${cls('sheet', 0)}">Navigation panel</aside>
      <nav aria-label="Primary" dir="ltr" class="sample ${cls('sidebar', 0)}"><a href="#overview" aria-current="page" data-active="true" class="${cls('sidebar', 1, 2)}">Overview</a></nav>
      <div role="listbox" aria-label="Commands" class="sample ${cls('command', 0)}"><div role="option" aria-selected="true" data-selected="true" class="${cls('command', 2)}">Open settings</div></div>
      <table aria-label="Users" class="sample table-sample ${cls('data-table', 0)}">
        <thead><tr><th><input type="checkbox" aria-label="Select all users" /></th><th class="${cls('data-table', 1)}">Name</th><th class="${cls('data-table', 1)}">Actions</th></tr></thead>
        <tbody><tr data-testid="data-table-row" data-state="unselected" class="${cls('data-table', 3)}"><td class="${cls('data-table', 2)}"><input type="checkbox" aria-label="Select Ada Lovelace" /></td><td class="${cls('data-table', 2)}">Ada Lovelace</td><td class="${cls('data-table', 2)}"><details data-testid="data-table-row-menu"><summary aria-haspopup="menu" aria-expanded="false">Row actions</summary><div role="menu" data-portal="true" data-state="closed" hidden><div role="menuitem">Edit row</div></div></details></td></tr></tbody>
      </table>
    `;
  };

  const script = `<script>
    document.querySelectorAll('[data-engine]').forEach((root) => {
      const dialog = root.querySelector('dialog');
      root.querySelector('[data-modal-trigger]').addEventListener('click', () => {
        dialog.dataset.state = 'open';
        dialog.showModal();
      });
      root.querySelector('[data-modal-close]').addEventListener('click', () => dialog.close());
      root.querySelector('select[aria-label="Choose plan"]').addEventListener('change', (event) => {
        event.currentTarget.removeAttribute('data-placeholder');
      });
      const row = root.querySelector('[data-testid="data-table-row"]');
      row.querySelector('input[type="checkbox"]').addEventListener('change', (event) => {
        row.dataset.state = event.currentTarget.checked ? 'selected' : 'unselected';
      });
      const rowMenu = root.querySelector('[data-testid="data-table-row-menu"]');
      rowMenu.addEventListener('toggle', () => {
        const open = rowMenu.open;
        rowMenu.querySelector('summary').setAttribute('aria-expanded', String(open));
        rowMenu.querySelector('[role="menu"]').dataset.state = open ? 'open' : 'closed';
        rowMenu.querySelector('[role="menu"]').hidden = !open;
      });
      dialog.addEventListener('cancel', () => { dialog.dataset.state = 'closed'; });
      dialog.addEventListener('close', () => { dialog.dataset.state = 'closed'; });
    });
  </script>`;
  return {
    fixture,
    markup: `<main class="columns"><section class="column" data-engine="cssx">${render('cssx')}</section><section class="column" data-engine="tailwind">${render('tailwind')}</section></main>${script}`,
  };
}

test('pins shadcn utility sources and compares paired component styles', async ({ page }) => {
  expect(shadcnReference.style).toBe('new-york');
  expect(shadcnReference.tailwindVersion).toBe('4.3.3');
  expect(shadcnReference.declaredVersions.react).toBe('19.2.3');
  expect(shadcnReference.declaredVersions['@base-ui/react']).toBe('1.6.0');
  expect(shadcnReference.declaredVersions.radixUi).toBe('^1.4.3');
  expect(shadcnReference.declaredVersions['tw-animate-css']).toBe('^1.4.0');
  expect(Object.keys(shadcnReference.registry)).toHaveLength(13);
  const { fixture, markup } = await buildFixture();
  await page.setContent(
    `<style>${tokenStyles}</style><style>${fixture.cssx.css}</style><style>${fixture.tailwind.css}</style><style>dialog:not([open]){display:none}</style>${markup}`,
  );
  for (const className of hostOnlyClassNames) {
    expect(candidates).not.toContain(className);
    expect(fixture.cssx.classNames).not.toHaveProperty(className);
    expect(fixture.cssx.css).not.toContain(className);
  }

  const cssx = page.locator('[data-engine="cssx"]');
  const tailwind = page.locator('[data-engine="tailwind"]');
  const pairs = [
    ['button.sample', 0],
    ['button.sample', 1],
    ['span.sample', 0],
    ['section.card-sample', 0],
    ['input[aria-label="Display name"]', 0],
    ['[role="dialog"][aria-labelledby]', 0],
    ['select[aria-label="Choose plan"]', 0],
    ['[role="option"]', 0],
    ['[role="menu"]', 0],
    ['[role="tooltip"]', 0],
    ['[role="tab"]', 0],
    ['aside[role="dialog"]', 0],
    ['nav[aria-label="Primary"]', 0],
    ['[role="listbox"]', 0],
    ['table[aria-label="Users"]', 0],
  ] as const;

  for (const [selector, index] of pairs) {
    const left = cssx.locator(selector).nth(index);
    const right = tailwind.locator(selector).nth(index);
    if (!(await left.count()) || !(await right.count())) {
      throw new Error(`Missing shadcn reference fixture node: ${selector}[${index}]`);
    }
    await expect(left).toHaveCSS('display', await right.evaluate((element) => getComputedStyle(element).display));
    // Both engines share one browser and the same pinned theme tokens, so
    // serialized computed colors are required to match exactly (zero tolerance).
    await expect(left).toHaveCSS(
      'background-color',
      await right.evaluate((element) => getComputedStyle(element).backgroundColor),
    );
    await expect(left).toHaveCSS('color', await right.evaluate((element) => getComputedStyle(element).color));
    await expect(left).toHaveCSS(
      'border-radius',
      await right.evaluate((element) => getComputedStyle(element).borderRadius),
    );
    await expect(left).toHaveCSS('padding', await right.evaluate((element) => getComputedStyle(element).padding));
    await expect(left).toHaveCSS('box-shadow', await right.evaluate((element) => getComputedStyle(element).boxShadow));
  }
  for (const root of [cssx, tailwind]) {
    const input = root.getByRole('textbox', { name: 'Display name' });
    await expect(input).toHaveClass(/app-caller-override/);
    expect(await input.getAttribute('class')).toContain(shadcnHostOnlyClasses.unsupportedArbitrarySelector);
    await expect(input).toHaveCSS('outline-offset', '2px');
    const pluginOutput = root.locator('section.card-sample div.prose');
    expect(await pluginOutput.getAttribute('class')).toContain('prose');
    await expect(pluginOutput).toHaveCSS('--host-plugin-output', '1');
  }

  await expect(cssx.getByRole('dialog', { name: 'Edit profile' })).toHaveAttribute('aria-modal', 'true');
  await expect(tailwind.getByRole('dialog', { name: 'Edit profile' })).toHaveAttribute('aria-modal', 'true');
  await expect(cssx.getByRole('tab', { name: 'Overview' })).toHaveAttribute('data-state', 'active');
  await expect(tailwind.getByRole('tab', { name: 'Overview' })).toHaveAttribute('data-state', 'active');

  await expect(cssx.locator('[data-testid="dialog-overlay"]')).toHaveCSS('opacity', '1');
  await expect(cssx.locator('[data-testid="dialog-overlay"]')).toHaveAttribute('data-portal', 'true');
  await cssx
    .locator('[data-testid="dialog-overlay"]')
    .evaluate((element) => element.setAttribute('data-state', 'closed'));
  await expect(cssx.locator('[data-testid="dialog-overlay"]')).toHaveCSS('opacity', '0');
  await cssx
    .locator('[data-testid="dialog-overlay"]')
    .evaluate((element) => element.setAttribute('data-state', 'open'));
  await expect(cssx.getByRole('button', { name: 'Disabled action' })).toBeDisabled();
  await expect(cssx.getByRole('button', { name: 'Disabled action' })).toHaveCSS('opacity', '0.5');
  await expect(tailwind.getByRole('button', { name: 'Disabled action' })).toHaveCSS('opacity', '0.5');
  await expect(cssx.getByRole('option', { name: 'Unavailable' })).toHaveAttribute('data-disabled', 'true');
  await expect(cssx.getByRole('option', { name: 'Unavailable' })).toHaveCSS('opacity', '0.5');
  await expect(cssx.getByRole('menuitem', { name: 'Delete' })).toHaveAttribute('aria-disabled', 'true');
  await expect(cssx.getByRole('menuitem', { name: 'Delete' })).toHaveCSS('opacity', '0.5');
  await expect(cssx.getByRole('menu')).toHaveAttribute('data-side', 'bottom');
  await expect(cssx.locator('aside[role="dialog"]')).toHaveAttribute('data-side', 'right');

  await expect(cssx.getByRole('dialog', { name: 'Edit profile' })).toHaveClass(new RegExp(shadcnExternalUtilities[0]));
  await expect(cssx.getByRole('dialog', { name: 'Edit profile' })).toHaveCSS('--external-animation-class', '1');

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(cssx.getByRole('textbox', { name: 'Display name' })).toHaveCSS('font-size', '16px');
  await expect(tailwind.getByRole('textbox', { name: 'Display name' })).toHaveCSS('font-size', '16px');
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(cssx.getByRole('textbox', { name: 'Display name' })).toHaveCSS('font-size', '14px');
  await expect(tailwind.getByRole('textbox', { name: 'Display name' })).toHaveCSS('font-size', '14px');

  for (const root of [cssx, tailwind]) {
    await root.locator('nav[aria-label="Primary"]').evaluate((element) => element.setAttribute('dir', 'rtl'));
    await expect(root.locator('nav[aria-label="Primary"] a')).toHaveCSS('padding-left', '32px');
  }

  await page.setViewportSize({ width: 1440, height: 1100 });
  // Visual baselines are generated on macOS; computed-style assertions above remain cross-platform.
  if (process.platform === 'darwin') {
    await expect(page).toHaveScreenshot('shadcn-compat-light.png', { fullPage: true });
  }
  await page.locator('html').evaluate((element) => element.classList.add('dark'));
  await expect(cssx.getByRole('button', { name: 'Save changes' })).toHaveCSS(
    'background-color',
    await tailwind
      .getByRole('button', { name: 'Save changes' })
      .evaluate((element) => getComputedStyle(element).backgroundColor),
  );
  if (process.platform === 'darwin') {
    await expect(page).toHaveScreenshot('shadcn-compat-dark.png', { fullPage: true });
  }
});

test('keeps host primitive state and accessibility markers in the reference markup', async ({ page }) => {
  const { fixture, markup } = await buildFixture();
  await page.setContent(
    `<style>${tokenStyles}</style><style>${fixture.cssx.css}</style><style>${fixture.tailwind.css}</style><style>dialog:not([open]){display:none}</style>${markup}`,
  );

  for (const engine of ['cssx', 'tailwind']) {
    const root = page.locator(`[data-engine="${engine}"]`);
    await expect(root.getByRole('dialog', { name: 'Edit profile' })).toHaveAttribute('aria-modal', 'true');
    const select = root.getByRole('combobox', { name: 'Choose plan' });
    await expect(select).toHaveAttribute('data-placeholder', '');
    await expect(root.getByRole('menuitem', { name: 'Account' })).toBeVisible();
    await expect(root.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    await expect(root.getByRole('listbox', { name: 'Commands' })).toBeVisible();
    await expect(root.getByRole('table', { name: 'Users' })).toBeVisible();
    await select.selectOption('pro');
    await expect(select).toHaveValue('pro');
    await expect(select).not.toHaveAttribute('data-placeholder');
  }

  for (const engine of ['tailwind', 'cssx'] as const) {
    const root = page.locator(`[data-engine="${engine}"]`);
    const save = root.getByRole('button', { name: 'Save changes' });
    const cancel = root.getByRole('button', { name: 'Cancel' });
    await save.focus();
    await page.keyboard.press('Tab');
    await expect(cancel).toBeFocused();
    const focusShadow = await cancel.evaluate((element) => getComputedStyle(element).boxShadow);
    expect(focusShadow).toContain('oklch(0.708 0 0) 0px 0px 0px 1px');
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const engine of ['cssx', 'tailwind']) {
    const root = page.locator(`[data-engine="${engine}"]`);
    const trigger = root.getByRole('button', { name: 'Open native dialog' });
    const dialog = root.locator('dialog');
    await trigger.focus();
    await trigger.press('Enter');
    await expect(root.getByRole('dialog', { name: 'Native profile dialog' })).toBeVisible();
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('data-state', 'open');
    await expect(dialog).toHaveCSS('opacity', '1');
    await expect(dialog).toHaveCSS('transition-property', 'none');
    await expect(root.getByRole('button', { name: 'Close native dialog' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(root.locator('dialog')).toHaveAttribute('data-state', 'closed');
    await expect(dialog).toHaveCSS('opacity', '0');
    await expect(trigger).toBeFocused();
  }

  for (const engine of ['cssx', 'tailwind']) {
    const root = page.locator(`[data-engine="${engine}"]`);
    const row = root.getByTestId('data-table-row');
    const checkbox = root.getByRole('checkbox', { name: 'Select Ada Lovelace' });
    await checkbox.check();
    await expect(row).toHaveAttribute('data-state', 'selected');

    const rowMenu = root.getByTestId('data-table-row-menu');
    await rowMenu.locator('summary').click();
    await expect(rowMenu.locator('summary')).toHaveAttribute('aria-expanded', 'true');
    await expect(rowMenu.getByRole('menu')).toBeVisible();
    await expect(rowMenu.getByRole('menu')).toHaveAttribute('data-state', 'open');
    await expect(rowMenu.getByRole('menu')).toHaveAttribute('data-portal', 'true');
  }

  await expect(page.locator('[data-engine="cssx"] [data-testid="data-table-row"]')).toHaveCSS(
    'background-color',
    await page
      .locator('[data-engine="tailwind"] [data-testid="data-table-row"]')
      .evaluate((element) => getComputedStyle(element).backgroundColor),
  );
});
