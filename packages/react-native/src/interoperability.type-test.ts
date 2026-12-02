import { nativeButtonStyles } from '../../../examples/expo/src/design-system/native.ios';
import type { ButtonSelection } from '../../../examples/expo/src/design-system/recipe';
import { selectButtonStyles } from '../../../examples/expo/src/design-system/recipe';
import { compileWebButtonStyles } from '../../../examples/expo/src/design-system/web';
import type { CompiledNativeStyle, NativeStyle } from './native-types';

const validSelection: ButtonSelection = { intent: 'secondary', size: 'small' };
// @ts-expect-error Unsupported intent values must fail at compile time.
const invalidSelection: ButtonSelection = { intent: 'danger' };
const selectedNames = selectButtonStyles(validSelection);
const selectedNativeStyle: CompiledNativeStyle = nativeButtonStyles[selectedNames[0]!];
const selectedNativeOutput: NativeStyle = selectedNativeStyle.style;
const webBuild: Promise<{ css: string }> = compileWebButtonStyles();

void invalidSelection;
void selectedNativeOutput;
void webBuild;
