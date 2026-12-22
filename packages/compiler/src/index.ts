export { splitCandidateList } from './candidates/candidate';
export type { ClassNameAllocator, ClassNameOptions } from './atoms/class-name';
export type {
  ClassNameAllocatorSnapshot,
  ClassNameAllocatorSnapshotV2,
  LegacyClassNameAllocatorSnapshot,
} from './atoms/class-name';
export { createClassNameAllocator } from './atoms/class-name-allocator';
export { nextStableCompositeOrdinal } from './atoms/next-stable-composite-ordinal';
export { stableCompositeName } from './atoms/stable-composite-name';
export { restoreClassNameAllocator } from './atoms/restore-class-name-allocator';
export { snapshotClassNameAllocator } from './atoms/snapshot-class-name-allocator';
export { classifyUtility } from './utilities/registry/classify-utility';
export { compareCandidateVariants } from './candidates/compare-candidate-variants';
export { describeUtilityFormatting } from './utilities/registry/describe-utility-formatting';
export type { UtilityFormattingMetadata } from './utilities/registry/describe-utility-formatting';
export type { CompileMapsResult } from './composition/compile-maps-result';
export type { CompileResult } from './compiler/compile-result';
export { compileStyleMap } from './composition/compile-style-map';
export { compileStyleMaps } from './composition/compile-style-maps';
export { compileStyleRecords } from './composition/compile-style-records';
export type { CompiledStyle } from './shared/compiled-style';
export type { CompiledStyleRecordMap, CompiledStyleRecordMaps } from './composition/compiled-style-record-maps';
export { compileStyleRecordMaps } from './composition/compiled-style-record-maps';
export type { CompiledUtility } from './atoms/compiled-utility';
export type { CompilerOptions } from './compiler/compiler-options';
export { packedAtomicClasses } from './atoms/packed-atomic-classes';
export { composeCompiledStyles } from './composition/compose-compiled-styles';
export type { StyleComposition } from './composition/compose-compiled-styles';
export { composeSource } from './composition/source-class-composition';
export { liveTraces } from './composition/live-source-traces';
export { recordComposition } from './composition/record-class-composition';
export type {
  LiveSourceCompositionState,
  SourceCompositionState,
  SourceCompositionTrace,
} from './composition/source-composition-types';
export { createSelectorAliases } from './atoms/create-selector-aliases';
export { cssId } from './css/css-id';
export type { CssxRule } from './css/cssx-rule';
export { mergeCompiledStyles } from './composition/merge-compiled-styles';
export type { ReusabilityBudget } from './composition/reusability';
export { serializeCss } from './css/serialize-css';
export type { StyleCompilerOptions } from './compiler/style-compiler';
export type {
  CssxCustomVariant,
  CssxTheme,
  CssxUtilityDeclaration,
  CssxUtilityDefinition,
  CssxUtilitySourceLocation,
  ThemeOutputMode,
} from './theme/theme';
export { parseTheme } from './theme/theme';
export {
  CSSX_EXTENSION_API_VERSION,
  defineCssxExtension,
  mergeCssxExtensionTheme,
  resolveCssxExtensions,
} from './extensions';
export type {
  CssxExtension,
  CssxExtensionDependency,
  CssxExtensionResolution,
  CssxExtensionUtility,
  CssxExtensionVariant,
} from './extensions';
export { serializeThemeTokens } from './theme/serialize-theme-tokens';
export {
  compileSourceUtilities,
  compileUtilities,
  describeUtilityRecipe,
  validateUtilityCandidate,
} from './compiler/utilities';
export type {
  UtilityDeclaration,
  UtilityCompilation,
  UtilityCssEntry,
  UtilityRecipe,
  UtilityRecipeResources,
  UtilityWriteSet,
} from './compiler/utilities';
export type { UtilityConflictRecord } from './utilities/registry/utility-conflict-record';
export type { DarkMode } from './variants/apply-variants';
export { evaluateCssxPolicy } from './policy/evaluate-cssx-policy';
export { assertCssxPolicy } from './policy/assert-cssx-policy';
export { cssxPolicyRuleId } from './policy/cssx-policy-rule-id';
export { validateCssxPolicy } from './policy/validate-cssx-policy';
export type {
  CssxPolicyAllowRule,
  CssxPolicyCandidate,
  CssxPolicyDeprecatedRule,
  CssxPolicyDiagnostic,
  CssxPolicyException,
  CssxPolicyLocation,
  CssxPolicyOptions,
  CssxPolicyReport,
  CssxPolicyRuleId,
  CssxPolicyRuleKey,
  CssxPolicySeverity,
  CssxPolicySuppression,
  EvaluateCssxPolicyOptions,
} from './policy/policy-types';
export type { CssxPolicyConfigIssue } from './policy/validate-cssx-policy';
