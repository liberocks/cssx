import { classSelectors } from '../atoms/class-selectors';
import { cssOrder } from '../css/css-order';
import type { CompiledUtility } from '../utilities/registry/utility-recipe-types';
import type { UtilityDeclaration } from '../utilities/registry/utility-types';
import { applyVariants } from '../variants/apply-variants';
import type { CompileCandidateOptions } from './compile-candidate-options';

/**
 * Renders all declaration atoms under one generated class selector.
 *
 * @param options Candidate data assigned a single generated class.
 * @returns The ordered rule for the generated class.
 */
export function compileSingleClassCandidate(options: CompileCandidateOptions): readonly CompiledUtility[] {
  const {
    candidateSource,
    classNames,
    theme,
    atoms,
    candidate,
    semanticGroup,
    selectorAliases,
    includedClasses,
    variantOptions,
  } = options;
  const declarations = atoms.length === 1 ? atoms[0]! : atoms.flat();
  const className = classNames[0]!;
  const selectors = classSelectors(className, selectorAliases, includedClasses);
  const declarationsBySelector = new Map<string, UtilityDeclaration[]>();
  for (const declaration of declarations) {
    const selectorSuffix = declaration.selectorSuffix ?? '';
    const scopeDeclarations = declarationsBySelector.get(selectorSuffix) ?? [];
    scopeDeclarations.push(declaration);
    declarationsBySelector.set(selectorSuffix, scopeDeclarations);
  }
  return [...declarationsBySelector].map(([selectorSuffix, scopedDeclarations]) => ({
    candidate: candidateSource,
    className,
    css: applyVariants(selectors, scopedDeclarations, candidate.variants, theme, variantOptions),
    order: `${cssOrder(candidate, semanticGroup, scopedDeclarations)}\u0000${selectorSuffix}`,
  }));
}
