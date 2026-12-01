import type { ClassNameOptions, ClassNameAllocator } from '../atoms/class-name';
import type { ReusabilityBudget } from '../composition/reusability';
import type { CssxExtension } from '../extensions';
import type { DarkMode } from '../variants/apply-variants';

/** Options for compiling style maps. */
export interface CompilerOptions {
  /** CSS theme input added to the default theme before compilation. */
  readonly theme?: string;
  /** Explicit declarative extension manifests that add static utilities and custom variants. */
  readonly extensions?: readonly CssxExtension[];
  /** Options that control generated atomic and composite class names. */
  readonly className?: ClassNameOptions;
  /** Shared allocator used to keep class names unique across compiler calls. */
  readonly classNameAllocator?: ClassNameAllocator;
  /** Controls how aggressively static styles share generated class fragments. */
  readonly reusabilityBudget?: ReusabilityBudget;
  /** Controls how the `dark` variant is activated. */
  readonly darkMode?: DarkMode;
}
