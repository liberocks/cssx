import * as cssx from '@cssxio/cssx';
import { Mount, Router, UiSchema } from '@effect/ui';
import { Html, HtmlHead, Markdown } from '@effect/ui/html';
import { Effect, Schema } from 'effect';

import marketNotes from './market-notes.md';
import { AppRoute } from './routes.ts';

const styles = cssx.create({
  page: 'min-h-screen px-8 py-10 text-slate-100 bg-slate-950',
  content: 'max-w-4xl space-y-8 mx-auto',
  nav: 'flex flex-wrap gap-5 pb-5 text-sm text-blue-300 border-b border-slate-700',
  panel: 'space-y-5 p-8 rounded-xl border-slate-700 border bg-slate-900 shadow-lg',
  title: 'tracking-tight text-4xl font-semibold text-white',
  copy: 'max-w-2xl leading-7 text-base text-slate-300',
  button: 'px-4 py-2 font-semibold text-white rounded-md bg-blue-700 hover:bg-blue-600',
  value: 'font-mono text-emerald-300',
});

const ClientDashboardData = Mount.make('ClientDashboardData', {}, () =>
  Effect.sleep('35 millis').pipe(Effect.as(undefined)),
);

const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  DashboardLoaded: {},
  Incremented: {},
});

export const App = Html.component({
  name: 'EffectUiSsrApp',
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({ route: AppRoute, dashboardLoaded: Schema.Boolean, count: Schema.Number }),
  message: AppMessage,
}).make({
  init: ($) => ({ route: $.props.route, dashboardLoaded: false, count: 0 }),
  update: ($, message) =>
    AppMessage.match(message, {
      ChangedRoute: ({ route }) => $.evolve({ route, dashboardLoaded: false }),
      DashboardLoaded: () => $.evolve({ dashboardLoaded: true }),
      Incremented: () => $.evolve({ count: (count) => count + 1 }),
    }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
  ],
  head: () => [HtmlHead.lang('en')],
  view: (h, model) =>
    h.div.class(cssx.props(styles.page).className).children(
      h.div.class(cssx.props(styles.content).className).children(
        h.nav
          .attr('aria-label', 'Primary')
          .class(cssx.props(styles.nav).className)
          .children(
            h.a.attr('href', AppRoute.print(AppRoute.Stock())).children('Stock'),
            h.a.attr('href', AppRoute.print(AppRoute.Dashboard())).children('Dashboard'),
            h.a.attr('href', AppRoute.print(AppRoute.MarketNotes())).children('Market notes'),
          ),
        AppRoute.match(model.route, {
          Stock: () =>
            h.main
              .attr('data-testid', 'stock-page')
              .class(cssx.props(styles.panel).className)
              .children(
                h.h1.class(cssx.props(styles.title).className).children('ACME stock detail'),
                h.p
                  .class(cssx.props(styles.copy).className)
                  .children('Public market data is rendered on the server for this stock detail page.'),
                h.p
                  .class(cssx.props(styles.copy).className)
                  .children('Last price: ', h.strong.class(cssx.props(styles.value).className).children('$184.20')),
                h.button
                  .attr('data-testid', 'hydration-counter')
                  .class(cssx.props(styles.button).className)
                  .on('click', AppMessage.Incremented())
                  .children(`Hydration counter: ${model.count}`),
              ),
          Dashboard: () =>
            h.main
              .attr('data-testid', 'csr-dashboard')
              .class(cssx.props(styles.panel).className)
              .children(
                h.h1.class(cssx.props(styles.title).className).children('Portfolio dashboard'),
                model.dashboardLoaded
                  ? h.div
                      .attr('data-testid', 'dashboard-data')
                      .children(h.p('ACME position: 24 shares'), h.p('ORBIT position: 12 shares'))
                  : h.p
                      .class(cssx.props(styles.copy).className)
                      .onMount(ClientDashboardData().pipe(Mount.map(() => AppMessage.DashboardLoaded())))
                      .children('Dashboard data loads in the browser.'),
              ),
          MarketNotes: () =>
            h.main
              .attr('data-testid', 'blog-page')
              .class(cssx.props(styles.panel).className)
              .children(Markdown.view(h, Markdown.decodeDocument(marketNotes))),
          NotFound: () =>
            h.main
              .class(cssx.props(styles.panel).className)
              .children(h.h1.class(cssx.props(styles.title).className).children('Page not found')),
        }),
      ),
    ),
});
