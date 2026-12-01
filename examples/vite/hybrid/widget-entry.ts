import { create, props } from '@cssxio/cssx';

import './widget.css';

const styles = create({
  widget: 'p-4 text-cyan-100 rounded-lg border-cyan-700 border bg-slate-950',
});

/** Mounts an imperative stand-in for a client-only chart or quote vendor. */
export function mountQuoteWidget(host: HTMLElement): () => void {
  const widget = document.createElement('div');
  widget.className = props(styles.widget).className;
  widget.dataset.testid = 'quote-widget-loaded';
  widget.textContent = 'Live quote widget placeholder';
  host.replaceChildren(widget);
  return () => widget.remove();
}
