/**
 * Normalized class fixtures reviewed against the shadcn/ui new-york registry
 * at shadcn-ui/ui@3ba91b1cc83e1bbe4ab35a422ff2a694849c5048. They are a
 * representative subset with clearly documented CSSX adaptation branches,
 * not byte-for-byte copies of the registry payloads. The registry endpoints
 * are mutable; keep this inventory checked in so tests do not fetch at runtime.
 */
export const shadcnReference = {
  repository: 'https://github.com/shadcn-ui/ui/tree/3ba91b1cc83e1bbe4ab35a422ff2a694849c5048',
  style: 'new-york',
  capturedAt: '2026-12-01',
  tailwindVersion: '4.3.3',
  declaredVersions: {
    shadcn: '4.21.0',
    react: '19.2.3',
    '@base-ui/react': '1.6.0',
    radixUi: '^1.4.3',
    'class-variance-authority': '^0.7.1',
    cmdk: '^1.1.1',
    cn: '^0.2.2',
    'lucide-react': '0.474.0',
    tailwindcss: '^4.3.0',
    'tw-animate-css': '^1.4.0',
  },
  cssxAdaptations: [
    'radius-scale: custom rounded-* utilities read the host --radius-* tokens',
    'shadow-scale: explicit shadow, shadow-sm, shadow-md, and shadow-lg utilities mirror Tailwind CSS 4.3.3',
    'dialog-state: explicit open/closed opacity and reduced-motion transitions',
    'sidebar-rtl: explicit rtl:pl-8 state coverage',
    'external-motion: import tw-animate-css in the host stylesheet; the class stays raw input',
  ],
  registry: {
    button: 'https://ui.shadcn.com/r/styles/new-york/button.json',
    badge: 'https://ui.shadcn.com/r/styles/new-york/badge.json',
    card: 'https://ui.shadcn.com/r/styles/new-york/card.json',
    input: 'https://ui.shadcn.com/r/styles/new-york/input.json',
    dialog: 'https://ui.shadcn.com/r/styles/new-york/dialog.json',
    select: 'https://ui.shadcn.com/r/styles/new-york/select.json',
    'dropdown-menu': 'https://ui.shadcn.com/r/styles/new-york/dropdown-menu.json',
    popover: 'https://ui.shadcn.com/r/styles/new-york/popover.json',
    tabs: 'https://ui.shadcn.com/r/styles/new-york/tabs.json',
    sheet: 'https://ui.shadcn.com/r/styles/new-york/sheet.json',
    sidebar: 'https://ui.shadcn.com/r/styles/new-york/sidebar.json',
    command: 'https://ui.shadcn.com/r/styles/new-york/command.json',
    'data-table': 'https://ui.shadcn.com/docs/components/data-table',
  },
} as const;

/** Semantic token adapter for the official neutral theme scaffold. */
export const shadcnTheme = `@theme reference {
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
  --radius: 0.625rem;
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
  --radius-sm: calc(var(--radius) * 0.6);
  --radius-md: calc(var(--radius) * 0.8);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.4);
  --radius-2xl: calc(var(--radius) * 1.8);
  --radius-3xl: calc(var(--radius) * 2.2);
  --radius-4xl: calc(var(--radius) * 2.6);
}

@utility rounded-sm { border-radius: var(--radius-sm); }
@utility rounded-md { border-radius: var(--radius-md); }
@utility rounded-lg { border-radius: var(--radius-lg); }
@utility rounded-xl { border-radius: var(--radius-xl); }
@utility rounded-2xl { border-radius: var(--radius-2xl); }

/* Tailwind CSS 4.3.3 shadow values differ from CSSX's built-in defaults. */
@utility shadow {
  --cssx-shadow: 0 1px 3px 0 rgb(0 0 0 / .1), 0 1px 2px -1px rgb(0 0 0 / .1);
  box-shadow: var(--cssx-shadow, 0 0 #0000), var(--cssx-ring-offset-shadow, 0 0 #0000), var(--cssx-ring-shadow, 0 0 #0000);
}
@utility shadow-sm {
  --cssx-shadow: 0 1px 3px 0 rgb(0 0 0 / .1), 0 1px 2px -1px rgb(0 0 0 / .1);
  box-shadow: var(--cssx-shadow, 0 0 #0000), var(--cssx-ring-offset-shadow, 0 0 #0000), var(--cssx-ring-shadow, 0 0 #0000);
}
@utility shadow-md {
  --cssx-shadow: 0 4px 6px -1px rgb(0 0 0 / .1), 0 2px 4px -2px rgb(0 0 0 / .1);
  box-shadow: var(--cssx-shadow, 0 0 #0000), var(--cssx-ring-offset-shadow, 0 0 #0000), var(--cssx-ring-shadow, 0 0 #0000);
}
@utility shadow-lg {
  --cssx-shadow: 0 10px 15px -3px rgb(0 0 0 / .1), 0 4px 6px -4px rgb(0 0 0 / .1);
  box-shadow: var(--cssx-shadow, 0 0 #0000), var(--cssx-ring-offset-shadow, 0 0 #0000), var(--cssx-ring-shadow, 0 0 #0000);
}`;

/**
 * CSS utility branches are intentionally separate from external animation
 * helpers. Components and their React primitives stay owned by the host app.
 */
export const shadcnUtilityFixtures = {
  button: [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
    'bg-primary text-primary-foreground shadow hover:bg-primary/90',
    'border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground',
    'bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary/80',
    'hover:bg-accent hover:text-accent-foreground',
    'text-primary underline-offset-4 hover:underline',
    'h-9 px-4 py-2 h-8 rounded-md px-3 text-xs h-10 px-8 w-9',
  ],
  badge: [
    'inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
    'border-transparent bg-primary text-primary-foreground shadow hover:bg-primary/80',
    'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80',
    'border-transparent bg-destructive text-destructive-foreground shadow',
  ],
  card: [
    'rounded-xl border bg-card text-card-foreground shadow',
    'flex flex-col space-y-1.5 p-6 font-semibold leading-none tracking-tight',
    'text-sm text-muted-foreground p-6 pt-0 flex items-center',
  ],
  input: [
    'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
    'file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground',
  ],
  dialog: [
    'fixed inset-0 z-50 bg-black/80 data-[state=open]:opacity-100 data-[state=closed]:opacity-0',
    'fixed left-1/2 top-1/2 z-50 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 border bg-background p-6 shadow-lg transition-opacity duration-200 motion-reduce:transition-none data-[state=open]:opacity-100 data-[state=closed]:opacity-0 sm:rounded-lg',
  ],
  select: [
    'flex h-9 w-full items-center justify-between whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm data-[placeholder]:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
    'relative z-50 max-h-[--radix-select-content-available-height] min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover text-popover-foreground shadow-md data-[state=open]:opacity-100 data-[state=closed]:opacity-0',
    'relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
  ],
  'dropdown-menu': [
    'z-50 min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:opacity-100 data-[state=closed]:opacity-0 data-[side=bottom]:translate-y-1',
    'relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
  ],
  popover: [
    'z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none data-[state=open]:opacity-100 data-[state=closed]:opacity-0',
  ],
  tabs: [
    'inline-flex h-9 items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground',
    'inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow',
  ],
  sheet: [
    'fixed inset-y-0 right-0 z-50 h-full w-3/4 border-l bg-background p-6 shadow-lg transition ease-in-out data-[state=open]:translate-x-0 data-[state=closed]:translate-x-full sm:max-w-sm',
  ],
  sidebar: [
    'flex h-full w-full flex-col bg-sidebar text-sidebar-foreground',
    'rounded-md bg-sidebar-accent text-sidebar-accent-foreground',
    'data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground rtl:pl-8',
  ],
  command: [
    'flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground',
    'flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
    'relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50',
  ],
  'data-table': [
    'w-full caption-bottom text-sm border-b',
    'h-12 px-4 text-left align-middle font-medium text-muted-foreground',
    'p-4 align-middle',
    'data-[state=selected]:bg-muted',
  ],
} as const;

/** Classes supplied by `tw-animate-css` remain ordinary external CSS classes. */
export const shadcnExternalUtilities = [
  'animate-in',
  'animate-out',
  'fade-in-0',
  'fade-out-0',
  'zoom-in-95',
  'zoom-out-95',
  'slide-in-from-top-2',
  'slide-out-to-left-1/2',
] as const;

/** Host-owned output examples; these never enter the CSSX candidate list. */
export const shadcnHostOnlyClasses = {
  pluginOutput: ['prose'],
  unsupportedArbitrarySelector: '[hover]:bg-primary',
} as const;
