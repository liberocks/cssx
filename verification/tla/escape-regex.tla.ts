import { escapeRegex } from '../../packages/intellisense/src/escape-regex.js';

let candidate: 'plain' | 'metacharacter' = 'plain';

export const choosePlainText = () => {
  candidate = 'plain';
};

export const chooseMetacharacterText = () => {
  candidate = 'metacharacter';
};

export const escapesCandidate = () =>
  candidate === 'plain' ? escapeRegex('plain') === 'plain' : escapeRegex('a.b') === 'a\\.b';
