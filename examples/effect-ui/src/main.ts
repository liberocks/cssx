import { BrowserHost } from '@effect/ui/html';
import { Effect, Layer } from 'effect';

import { Counter } from './Counter';

const app = BrowserHost.mount(Counter, {}, document.getElementById('root')!);

Layer.launch(app).pipe(Effect.runFork);
