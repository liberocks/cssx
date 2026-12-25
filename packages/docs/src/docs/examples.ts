export interface DocCodeBlock {
  code: string;
  lang: string;
}

export const docExamples = {
  'getting-started/quick-start': [
    {
      code: 'pnpm add @cssxio/cssx @cssxio/unplugin',
      lang: 'sh',
    },
    {
      code: "import cssx from '@cssxio/unplugin/vite';\nimport { defineConfig } from 'vite';\n\nexport default defineConfig({\n  plugins: [cssx({ cssFileName: 'assets/cssx.css' })],\n});",
      lang: 'ts',
    },
    {
      code: "import { sx } from '@cssxio/cssx';\n\nexport function Button() {\n  return (\n    <button className={sx('rounded-lg bg-blue-600 px-4 py-2 text-white', 'hover:bg-blue-700')}>Save changes</button>\n  );\n}",
      lang: 'tsx',
    },
  ],
  'getting-started/cssx-vs-tailwind': [
    {
      code: "// Tailwind CSS: keep complete candidates in source files.\nexport function Button({ tone }) {\n  const classes = {\n    primary: 'rounded-md bg-blue-600 px-4 py-2 text-white',\n    quiet: 'rounded-md bg-slate-100 px-4 py-2 text-slate-900',\n  };\n\n  return <button className={classes[tone]} />;\n}",
      lang: 'tsx',
    },
    {
      code: "import { sx } from '@cssxio/cssx';\n\nconst buttonStyles = {\n  primary: sx('rounded-md bg-blue-600 px-4 py-2 text-white'),\n  quiet: sx('rounded-md bg-slate-100 px-4 py-2 text-slate-900'),\n};\n\nexport function Button({ tone }) {\n  return <button className={buttonStyles[tone]} />;\n}",
      lang: 'tsx',
    },
  ],
  'getting-started/troubleshooting': [
    {
      code: 'pnpm exec cssx validate --json src',
      lang: 'sh',
    },
  ],
  'utilities/arbitrary-declarations': [],
  'utilities/backgrounds-gradients': [
    {
      code: "const styles = cssx.create({\n  banner: 'bg-linear-to-r/oklch from-blue-500 via-violet-500 to-pink-500 bg-[linear-gradient(to right,red,blue)] bg-cover',\n});\n\n<section {...cssx.props(styles.banner)} />;",
      lang: 'tsx',
    },
  ],
  'utilities/borders-radii-outlines-rings': [
    {
      code: "const styles = cssx.create({\n  panel: 'border border-blue-500 rounded-lg corner-[round scoop] corner-tl-scoop corner-br-[superellipse(-2.5)] outline outline-2 outline-blue-500 ring-2 ring-blue-500/50',\n});\n\n<section {...cssx.props(styles.panel)} />;",
      lang: 'tsx',
    },
  ],
  'utilities/colors': [
    {
      code: 'const styles = cssx.create({\n  input: \'bg-blue-600 text-white border-blue-700/50 placeholder-slate-500\',\n});\n\n<input {...cssx.props(styles.input)} placeholder="Project name" />;',
      lang: 'tsx',
    },
  ],
  'utilities/composition': [
    {
      code: "const styles = cssx.create({\n  base: 'px-4 scale-95',\n  override: 'pr-2 scale-x-105',\n});\n\n<div {...cssx.props(styles.base, styles.override)} />;",
      lang: 'tsx',
    },
  ],
  'utilities/component-recipes': [
    {
      code: `import * as cssx from '@cssxio/cssx';

const button = cssx.variants({
  base: 'inline-flex items-center rounded-md font-medium',
  variants: {
    intent: {
      primary: 'bg-blue-600 text-white',
      outline: 'border border-slate-300 bg-transparent text-slate-900',
    },
    size: {
      sm: 'h-8 px-3 text-sm',
      lg: 'h-12 px-5 text-base',
    },
    disabled: {
      true: 'cursor-not-allowed opacity-50',
      false: null,
    },
  },
  defaultVariants: { intent: 'primary', size: 'sm', disabled: false },
  compoundVariants: [
    { intent: 'outline', disabled: true, class: 'border-slate-400' },
  ],
});

type ButtonProps = NonNullable<Parameters<typeof button>[0]>;

export function Button(props: ButtonProps) {
  const className = cssx.props(button({ ...props, className: 'app-button' })).className;
  return <button disabled={props.disabled ?? false} className={className}>Save changes</button>;
}`,
      lang: 'tsx',
    },
    {
      code: `// CVA returns a class string.
const cvaClassName = cvaButton({ intent: 'outline' });

// CSSX returns compiled style inputs; compose them through props().
const cssxClassName = cssx.props(cssxButton({ intent: 'outline' })).className;`,
      lang: 'ts',
    },
  ],
  'utilities/shadcn-compatibility': [
    {
      code: `import * as cssx from '@cssxio/cssx';

const button = cssx.variants({
  base: 'inline-flex items-center justify-center rounded-md text-sm font-medium',
  variants: {
    intent: {
      primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
      outline: 'border border-input bg-background hover:bg-accent',
    },
    size: {
      default: 'h-9 px-4 py-2',
      icon: 'size-9',
    },
  },
  defaultVariants: { intent: 'primary', size: 'default' },
});

export function Button({ intent, size, className, children }) {
  return (
    <button
      className={cssx.props(button({
        intent,
        size,
        className: ['animate-in', className].filter(Boolean).join(' '),
      })).className}
    >
      {children}
    </button>
  );
}`,
      lang: 'tsx',
    },
    {
      code: `@theme reference {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --radius-md: calc(var(--radius) * 0.8);
}

@utility rounded-md {
  border-radius: var(--radius-md);
}

/* Tailwind CSS 4.3.3 uses a different shadow scale from CSSX defaults. */
@utility shadow-sm {
  --cssx-shadow: 0 1px 3px 0 rgb(0 0 0 / .1), 0 1px 2px -1px rgb(0 0 0 / .1);
  box-shadow: var(--cssx-shadow, 0 0 #0000), var(--cssx-ring-offset-shadow, 0 0 #0000), var(--cssx-ring-shadow, 0 0 #0000);
}`,
      lang: 'css',
    },
  ],
  'utilities/containment-rendering': [
    {
      code: 'const styles = cssx.create({\n  logo: \'[mask-type:luminance] text-[14px] contain-[layout paint] bg-[url("/hero.svg")]\',\n});\n\n<div {...cssx.props(styles.logo)} />;',
      lang: 'tsx',
    },
  ],
  'utilities/display-and-visibility': [
    {
      code: "const styles = cssx.create({\n  label: 'sr-only',\n  menu: 'hidden md:flex',\n});\n\n<>\n  <span {...cssx.props(styles.label)}>Navigation</span>\n  <nav {...cssx.props(styles.menu)} />\n</>;",
      lang: 'tsx',
    },
  ],
  'utilities/effects-filters-masks': [
    {
      code: 'const styles = cssx.create({\n  portrait: \'shadow-md opacity-90 blur-sm backdrop-blur-md mask-[url("/mask.svg")] mask-cover\',\n});\n\n<img {...cssx.props(styles.portrait)} alt="" />;',
      lang: 'tsx',
    },
  ],
  'utilities/flexbox-alignment': [
    {
      code: "const styles = cssx.create({\n  toolbar: 'flex flex-col md:flex-row items-center justify-between gap-4',\n  search: 'basis-1/2 grow',\n});\n\n<div {...cssx.props(styles.toolbar)}>\n  <input {...cssx.props(styles.search)} />\n</div>;",
      lang: 'tsx',
    },
  ],
  'utilities/general-layout': [
    {
      code: 'const styles = cssx.create({\n  image: \'columns-3 break-inside-avoid overflow-x-auto object-cover object-center\',\n});\n\n<img {...cssx.props(styles.image)} alt="" />;',
      lang: 'tsx',
    },
  ],
  'utilities/grid': [
    {
      code: "const styles = cssx.create({\n  gallery: 'grid grid-cols-3 grid-flow-row-dense auto-rows-fr gap-4',\n  feature: 'col-span-2 row-start-3',\n});\n\n<div {...cssx.props(styles.gallery)}>\n  <article {...cssx.props(styles.feature)} />\n</div>;",
      lang: 'tsx',
    },
  ],
  'utilities/interaction-form-controls': [
    {
      code: "const styles = cssx.create({\n  textarea: 'cursor-text touch-manipulation select-none accent-blue-500 appearance-none resize-y',\n});\n\n<textarea {...cssx.props(styles.textarea)} />;",
      lang: 'tsx',
    },
  ],
  'utilities/position-sizing': [
    {
      code: "const styles = cssx.create({\n  media: 'relative inset-s-4 top-2 z-10 inline-full max-inline-lg aspect-video',\n});\n\n<video {...cssx.props(styles.media)} />;",
      lang: 'tsx',
    },
  ],
  'utilities/scrolling-scrollbars': [
    {
      code: "const styles = cssx.create({\n  gallery: 'overflow-x-auto scroll-smooth snap-x snap-mandatory snap-always scrollbar-thin scrollbar-thumb-slate-500',\n});\n\n<div {...cssx.props(styles.gallery)} />;",
      lang: 'tsx',
    },
  ],
  'utilities/spacing': [
    {
      code: "const styles = cssx.create({\n  card: 'px-4 py-2 -mt-2',\n  stack: 'space-y-2',\n});\n\n<section {...cssx.props(styles.card)}>\n  <div {...cssx.props(styles.stack)} />\n</section>;",
      lang: 'tsx',
    },
  ],
  'utilities/svg-forced-colors': [
    {
      code: 'const styles = cssx.create({\n  icon: \'fill-blue-500 stroke-white stroke-[1.5px] forced-color-adjust-auto\',\n});\n\n<svg {...cssx.props(styles.icon)} aria-hidden="true" />;',
      lang: 'tsx',
    },
  ],
  'utilities/syntax-and-values': [
    {
      code: "const styles = cssx.create({\n  card: 'sm:!-mt-2 bg-position-(--hero-position)',\n});\n\n<article {...cssx.props(styles.card)} />;",
      lang: 'tsx',
    },
  ],
  'utilities/tables': [
    {
      code: "const styles = cssx.create({\n  report: 'border-separate border-spacing-x-4 border-spacing-y-2 table-fixed',\n});\n\n<table {...cssx.props(styles.report)} />;",
      lang: 'tsx',
    },
  ],
  'utilities/transitions-animation-transforms': [
    {
      code: "const styles = cssx.create({\n  button: 'transition-transform-opacity duration-normal ease-spring-snappy hover:scale-105',\n  dialog: 'open:starting:opacity-0 open:starting:translate-y-2 motion-reduce:duration-instant',\n});\n\n<button {...cssx.props(styles.button)}>Save</button>;",
      lang: 'tsx',
    },
  ],
  'utilities/typography': [
    {
      code: "const styles = cssx.create({\n  title: 'font-sans text-lg font-semibold leading-tight tracking-wide tabular-nums',\n  required: \"before:content-['required'] before:text-red-600\",\n});\n\n<h2 {...cssx.props(styles.title, styles.required)}>Invoice 0042</h2>;",
      lang: 'tsx',
    },
  ],
  'utilities/variants': [
    {
      code: 'const styles = cssx.create({\n  trigger: \'sm:hover:bg-blue-600 group-focus:text-white data-[state=open]:block [&>svg]:size-4\',\n});\n\n<button {...cssx.props(styles.trigger)} data-state="open">\n  <svg />\n</button>;',
      lang: 'tsx',
    },
  ],
  'utilities/extension-sdk': [
    {
      code: `import { defineCssxExtension } from '@cssxio/compiler';

export const extension = defineCssxExtension({
  schemaVersion: 1,
  name: '@acme/cssx-kit',
  version: '1.2.0',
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
});`,
      lang: 'ts',
    },
    {
      code: `import cssx from '@cssxio/unplugin/vite';
import { extension } from '@acme/cssx-kit';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [cssx({ extensions: [extension] })],
});`,
      lang: 'ts',
    },
    {
      code: `{
  "schemaVersion": 1,
  "name": "@acme/cssx-kit",
  "version": "1.2.0",
  "cssxApi": "^1.0.0",
  "utilities": [
    { "name": "scrollbar-hidden", "declarations": [{ "property": "scrollbar-width", "value": "none" }] }
  ],
  "variants": [{ "name": "data-open", "selector": "&:where([data-state=\\"open\\"])" }]
}`,
      lang: 'json',
    },
  ],
} satisfies Record<string, DocCodeBlock[]>;
