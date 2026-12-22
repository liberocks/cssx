import type { ClassNameAllocator, ClassNameOptions } from '../atoms/class-name';
import type { ReusabilityBudget } from '../composition/reusability';
import type { CssxExtension } from '../extensions';

/** Options for creating compiled style records. */
export interface StyleCompilerOptions {
  /** Keeps authored utilities as HTML class tokens for web development. */
  readonly sourceClassNames?: boolean;
  /** CSS theme input used when generating class names. */
  readonly theme?: string;
  /** Explicit declarative extension manifests that add static utilities and custom variants. */
  readonly extensions?: readonly CssxExtension[];
  /** Options that control generated atomic and composite class names. */
  readonly className?: ClassNameOptions;
  /** Shared allocator used to keep class names unique across compiler calls. */
  readonly classNameAllocator?: ClassNameAllocator;
  /** Controls how aggressively static styles share generated class fragments. */
  readonly reusabilityBudget?: ReusabilityBudget;
}
