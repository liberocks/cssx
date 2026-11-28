import * as cssx from '@cssxio/cssx';
import { UiSchema } from '@effect/ui';
import { BrowserHost, Html } from '@effect/ui/html';
import { Effect, Layer, Schema } from 'effect';

import { Corpus } from './corpus';

const Model = Schema.Struct({ count: Schema.Number });
const Message = UiSchema.TaggedEnum({ ClickedIncrement: {} });

const App = Html.component({ name: 'Benchmark', model: Model, message: Message }).make({
  init: () => ({ count: 0 }),
  update: {
    ClickedIncrement: ($) => $.evolve({ count: (count) => count + 1 }),
  },
  view: (h, model) =>
    h.main
      .class(cssx.sx(cssx.props('p-2').className))
      .children(h.button.on('click', Message.ClickedIncrement()).children(String(model.count)), Corpus(h)),
});

Layer.launch(BrowserHost.mount(App, {}, document.getElementById('root')!)).pipe(Effect.runFork);
