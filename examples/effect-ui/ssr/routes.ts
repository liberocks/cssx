import { Route } from '@effect/ui';

export const AppRoute = Route.union({
  Stock: Route.make('/stocks/ACME'),
  Dashboard: Route.make('/dashboard'),
  MarketNotes: Route.make('/blog/market-notes'),
  NotFound: Route.make('/*'),
});
