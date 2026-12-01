import { Router } from '@effect/ui';
import { BrowserRouter, HtmlHydrate } from '@effect/ui/html';
import { Effect } from 'effect';

import { App } from './App.ts';
import { AppRoute } from './routes.ts';

const state = JSON.parse(document.getElementById('state')!.textContent!);
const hydrate = Effect.gen(function* () {
  const root = yield* HtmlHydrate.hydrateEffect(App, Router.props(AppRoute), document.getElementById('app')!, state);
  yield* root.adopted;
  (window as typeof window & { __effectUiHydrated?: boolean }).__effectUiHydrated = true;
  return yield* Effect.never;
}).pipe(Effect.scoped, Effect.provide(BrowserRouter.layer({ routes: AppRoute })));

Effect.runFork(hydrate);
