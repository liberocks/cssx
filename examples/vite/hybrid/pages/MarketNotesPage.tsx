import { create, props } from '@cssxio/cssx';

import { PageShell } from '../PageShell';
import marketNotesMarkdown from '../content/market-notes.md?raw';
import type { RoutePageProps } from '../route-types';

const styles = create({
  brand: 'tracking-[0.18em] text-sm font-semibold text-cyan-300 uppercase',
  heading: 'tracking-tight text-4xl font-semibold',
  summary: 'max-w-2xl leading-7 text-base text-slate-300',
  article: 'flex flex-col max-w-2xl gap-5 p-6 rounded-xl border-slate-700 border bg-slate-900',
});

/** Static Markdown page rendered on the server and during prerendering. */
export function MarketNotesPage({ onNavigate }: RoutePageProps) {
  const [markdownTitle = '# Market notes', ...markdownParagraphs] = marketNotesMarkdown.trim().split(/\n\s*\n/);
  const title = markdownTitle.replace(/^#\s+/, '');

  return (
    <PageShell testId="blog-page" onNavigate={onNavigate}>
      <article {...props(styles.article)}>
        <p {...props(styles.brand)}>Static Markdown / market notes</p>
        <h1 {...props(styles.heading)}>{title}</h1>
        {markdownParagraphs.map((paragraph) => (
          <p key={paragraph} {...props(styles.summary)}>
            {paragraph.replace(/\s*\n\s*/g, ' ')}
          </p>
        ))}
      </article>
    </PageShell>
  );
}
