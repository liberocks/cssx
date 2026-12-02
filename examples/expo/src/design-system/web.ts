import { compileStyleMap, serializeCss } from '@cssxio/compiler';

import { buttonStyleSources } from './recipe';

/** Compiles the shared recipe to CSS using the public CSSX compiler API. */
export async function compileWebButtonStyles() {
  const result = await compileStyleMap(buttonStyleSources('web'));
  return { ...result, css: serializeCss(result.rules) };
}
