import * as cssx from '@cssxio/cssx';
import { UiSchema } from '@effect/ui';
import { Html } from '@effect/ui/html';
import { Schema } from 'effect';

const CounterModel = Schema.Struct({ count: Schema.Number });

const CounterMessage = UiSchema.TaggedEnum({ ClickedIncrement: {} });

const styles = cssx.create({
  page: 'min-h-screen flex flex-col items-center justify-center gap-6 p-8 text-center text-slate-100 bg-slate-950',
  card: 'flex flex-col items-center gap-4',
  title: 'text-4xl font-semibold',
  button: 'rounded-md bg-brand px-4 py-2 font-medium text-white hover:bg-blue-700',
  copy: 'text-sm text-slate-300',
  active: 'scale-105',
});

export const Counter = Html.component({
  name: 'Counter',
  model: CounterModel,
  message: CounterMessage,
}).make({
  init: () => ({ count: 0 }),
  update: {
    ClickedIncrement: ($) => $.evolve({ count: (count) => count + 1 }),
  },
  view: (h, model) =>
    h.main
      .class(cssx.sx(cssx.props(styles.page).className, model.count > 0 && cssx.props(styles.active).className))
      .children(
        h.h1.class(cssx.props(styles.title).className).children('Effect UI + CSSX'),
        h.div
          .class(cssx.props(styles.card).className)
          .children(
            h.button
              .class(cssx.props(styles.button).className)
              .on('click', CounterMessage.ClickedIncrement())
              .children(`count is ${model.count}`),
            h.p
              .class(cssx.sx(cssx.props(styles.copy).className, 'text-brand'))
              .children('CSSX classes pass directly to the Effect UI HTML builder.'),
          ),
      ),
});
