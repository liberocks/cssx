/// <reference types="vite/client" />
/// <reference types="@effect/ui/html/HtmlServerViteDocument" />
/// <reference types="@effect/ui/html/MarkdownContent" />
import { layerHttp } from '@effect/ui/html/HtmlServerHttp';
import { document } from 'virtual:@effect/ui/document';

import { App } from './App.ts';
import { AppRoute } from './routes.ts';

export default layerHttp(App, {
  routes: AppRoute,
  base: import.meta.env.BASE_URL,
  document,
});

export const prerender = [AppRoute.print(AppRoute.MarketNotes())];
