import { isCompiledStyle } from '../../packages/cssx/src/is-compiled-style.ts';

const compiledStyle = {
  $$css: 2 as const,
  c: 'button',
  _: [],
};

let candidate: 'compiled-style' | 'caller-owned-class' = 'caller-owned-class';

export const chooseCompiledStyle = () => {
  candidate = 'compiled-style';
};

export const chooseCallerOwnedClass = () => {
  candidate = 'caller-owned-class';
};

export const classificationMatchesCandidate = () =>
  candidate === 'compiled-style' ? isCompiledStyle(compiledStyle) : !isCompiledStyle('caller-owned');
