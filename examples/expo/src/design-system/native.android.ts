import { create } from '@cssxio/react-native';

/** Expo resolves this literal style map for Android before the Babel transform. */
export const nativeButtonStyles = create({
  base: 'flex-row items-center justify-center rounded-lg font-semibold',
  'intent-primary': 'bg-blue-600 text-white',
  'intent-secondary': 'border border-slate-300 bg-slate-100 text-slate-900',
  'size-small': 'px-3 py-2',
  'size-medium': 'px-4 py-3',
});
