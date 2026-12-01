import type { NodePath } from '@babel/core';
import type * as babelTypes from '@babel/types';

import { diagnosticError } from '../state/diagnostic-error';
import { objectPropertyName } from './object-property-name';
import { readStaticString } from './read-static-string';

/** Static style names and selection metadata read from one variants() call. */
export interface ParsedVariantRecipe {
  readonly styles: Readonly<Record<string, string>>;
  readonly base?: string;
  readonly variants: Readonly<Record<string, Readonly<Record<string, string | null>>>>;
  readonly defaultVariants: Readonly<Record<string, string | boolean | null>>;
  readonly compoundVariants: readonly {
    readonly conditions: Readonly<Record<string, string | boolean | readonly (string | boolean)[]>>;
    readonly class?: string;
    readonly className?: string;
  }[];
}

/** Reads and validates a static variants() recipe config and collects its utility strings. */
export function readVariantRecipe(
  path: NodePath<import('@babel/types').CallExpression>,
  types: typeof babelTypes,
  recordCssRange: (range: { readonly start: number; readonly end: number }) => void,
): ParsedVariantRecipe {
  const argument = path.get('arguments.0');
  if (path.node.arguments.length !== 1 || !argument.isObjectExpression()) {
    throw diagnosticError(path, 'cssx.variants() expects one static object literal argument.');
  }

  let nextStyle = 0;
  const styles: Record<string, string> = Object.create(null) as Record<string, string>;

  /** Reads plain unique properties and rejects spreads, methods, and computed keys. */
  function readProperties(objectPath: NodePath<babelTypes.ObjectExpression>, label: string) {
    const properties = new Map<string, NodePath<babelTypes.ObjectProperty>>();
    for (const property of objectPath.get('properties')) {
      if (!property.isObjectProperty() || property.node.computed) {
        throw diagnosticError(property, `cssx.variants() ${label} only supports plain object properties.`);
      }
      const name = objectPropertyName(property.node, types);
      if (name === null) {
        throw diagnosticError(property, `cssx.variants() ${label} contains an unsupported property name.`);
      }
      if (properties.has(name)) {
        throw diagnosticError(property, `cssx.variants() ${label} contains duplicate property "${name}".`);
      }
      properties.set(name, property as NodePath<babelTypes.ObjectProperty>);
    }
    return properties;
  }

  /** Reads one source literal used for an axis or compound selector. */
  function readConditionValue(valuePath: NodePath, label: string): string | boolean | null {
    const stringValue = readStaticString(valuePath);
    if (stringValue !== null) {
      return stringValue;
    }
    if (valuePath.isBooleanLiteral()) {
      return valuePath.node.value;
    }
    if (valuePath.isIdentifier()) {
      const binding = valuePath.scope.getBinding(valuePath.node.name);
      if (binding?.constant && binding.constantViolations.length === 0 && binding.path.isVariableDeclarator()) {
        const initializer = binding.path.get('init');
        if (initializer.isBooleanLiteral()) {
          return initializer.node.value;
        }
      }
    }
    if (valuePath.isNullLiteral()) {
      return null;
    }
    throw diagnosticError(valuePath, `cssx.variants() ${label} values must be string, boolean, or null literals.`);
  }

  /** Returns an alias initializer only when the style reference is its sole use. */
  function staticStringSourcePath(valuePath: NodePath): NodePath {
    if (!valuePath.isIdentifier()) {
      return valuePath;
    }
    const binding = valuePath.scope.getBinding(valuePath.node.name);
    if (
      !binding?.constant ||
      binding.constantViolations.length !== 0 ||
      binding.referencePaths.length !== 1 ||
      binding.referencePaths[0]?.node !== valuePath.node ||
      !binding.path.isVariableDeclarator()
    ) {
      return valuePath;
    }
    const initializer = binding.path.get('init');
    return initializer as NodePath;
  }

  /** Stores one static utility string and returns its generated config key. */
  function readStyle(valuePath: NodePath, label: string, allowNull: true): string | null;
  function readStyle(valuePath: NodePath, label: string, allowNull: false): string;
  function readStyle(valuePath: NodePath, label: string, allowNull: boolean): string | null;
  /** Validates and records one static utility style. */
  function readStyle(valuePath: NodePath, label: string, allowNull: boolean): string | null {
    if (allowNull && valuePath.isNullLiteral()) {
      return null;
    }
    const utilityString = readStaticString(valuePath);
    if (utilityString === null) {
      throw diagnosticError(valuePath, `cssx.variants() ${label} must be a static utility string.`);
    }
    const sourcePath = staticStringSourcePath(valuePath);
    const start = sourcePath.node.start;
    const end = sourcePath.node.end;
    if (typeof start === 'number' && typeof end === 'number') {
      recordCssRange({ start, end });
    }
    const key = `style-${nextStyle++}`;
    styles[key] = utilityString;
    return key;
  }

  const topLevel = readProperties(argument, 'recipe config');
  for (const name of topLevel.keys()) {
    if (!['base', 'variants', 'defaultVariants', 'compoundVariants'].includes(name)) {
      throw diagnosticError(topLevel.get(name)!, `cssx.variants() does not support recipe property "${name}".`);
    }
  }
  const sourceVariants = topLevel.get('variants');
  if (!sourceVariants?.get('value').isObjectExpression()) {
    throw diagnosticError(sourceVariants ?? argument, 'cssx.variants() requires a static "variants" object.');
  }

  const baseProperty = topLevel.get('base');
  const base = baseProperty ? readStyle(baseProperty.get('value'), 'base', false) : undefined;
  const sourceAxes = readProperties(sourceVariants.get('value') as NodePath<babelTypes.ObjectExpression>, 'variants');
  if (sourceAxes.size === 0) {
    throw diagnosticError(sourceVariants, 'cssx.variants() requires at least one declared axis.');
  }
  const variants: Record<string, Record<string, string | null>> = Object.create(null) as Record<
    string,
    Record<string, string | null>
  >;
  for (const [axisName, axisProperty] of sourceAxes) {
    if (axisName === 'class' || axisName === 'className' || axisName === '__proto__') {
      throw diagnosticError(axisProperty, `cssx.variants() axis name "${axisName}" is reserved.`);
    }
    const sourceOptions = axisProperty.get('value');
    if (!sourceOptions.isObjectExpression()) {
      throw diagnosticError(sourceOptions, `cssx.variants() axis "${axisName}" must be a static object.`);
    }
    const options: Record<string, string | null> = Object.create(null) as Record<string, string | null>;
    for (const [optionName, optionProperty] of readProperties(sourceOptions, `axis "${axisName}"`)) {
      if (optionName === '__proto__') {
        throw diagnosticError(optionProperty, `cssx.variants() option name "${optionName}" is reserved.`);
      }
      options[optionName] = readStyle(optionProperty.get('value'), `branch "${axisName}.${optionName}"`, true);
    }
    if (Object.keys(options).length === 0) {
      throw diagnosticError(sourceOptions, `cssx.variants() axis "${axisName}" must declare at least one option.`);
    }
    variants[axisName] = options;
  }

  const defaultVariants: Record<string, string | boolean | null> = Object.create(null) as Record<
    string,
    string | boolean | null
  >;
  const defaultProperty = topLevel.get('defaultVariants');
  if (defaultProperty) {
    const sourceDefaults = defaultProperty.get('value');
    if (!sourceDefaults.isObjectExpression()) {
      throw diagnosticError(sourceDefaults, 'cssx.variants() "defaultVariants" must be a static object.');
    }
    for (const [axisName, property] of readProperties(sourceDefaults, 'defaultVariants')) {
      const value = readConditionValue(property.get('value'), `default for "${axisName}"`);
      const options = variants[axisName];
      if (!options || (value !== null && !Object.hasOwn(options, String(value)))) {
        throw diagnosticError(property, `cssx.variants() default for "${axisName}" is not a declared option.`);
      }
      defaultVariants[axisName] = value;
    }
  }

  const compoundVariants: {
    conditions: Record<string, string | boolean | readonly (string | boolean)[]>;
    class?: string;
    className?: string;
  }[] = [];
  const compoundProperty = topLevel.get('compoundVariants');
  if (compoundProperty) {
    const sourceCompounds = compoundProperty.get('value');
    if (!sourceCompounds.isArrayExpression()) {
      throw diagnosticError(sourceCompounds, 'cssx.variants() "compoundVariants" must be a static array.');
    }
    const elements = sourceCompounds.get('elements');
    for (const [index, elementNode] of sourceCompounds.node.elements.entries()) {
      const element = elements[index]! as NodePath<babelTypes.Node>;
      if (!elementNode) {
        throw diagnosticError(sourceCompounds, `cssx.variants() compound ${index} must be an object.`);
      }
      if (!element.isObjectExpression()) {
        throw diagnosticError(element, `cssx.variants() compound ${index} must be an object.`);
      }
      const conditions: Record<string, string | boolean | readonly (string | boolean)[]> = Object.create(
        null,
      ) as Record<string, string | boolean | readonly (string | boolean)[]>;
      let classKey: string | undefined;
      let classNameKey: string | undefined;
      let hasCondition = false;
      for (const [name, property] of readProperties(element, `compound ${index}`)) {
        if (name === 'class' || name === 'className') {
          const styleKey = readStyle(property.get('value'), `compound ${index} ${name}`, false);
          if (name === 'class') {
            classKey = styleKey;
          } else {
            classNameKey = styleKey;
          }
          continue;
        }
        const options = variants[name];
        if (!options) {
          throw diagnosticError(property, `cssx.variants() compound ${index} refers to unknown axis "${name}".`);
        }
        const valuePath = property.get('value');
        const values = valuePath.isArrayExpression()
          ? valuePath.get('elements').map((value) => {
              if (!value || value.node === null) {
                throw diagnosticError(valuePath, `cssx.variants() compound ${index} cannot contain array holes.`);
              }
              return readConditionValue(value as NodePath<babelTypes.Node>, `compound ${index} condition`);
            })
          : [readConditionValue(valuePath, `compound ${index} condition`)];
        if (values.length === 0 || values.some((value) => value === null || !Object.hasOwn(options, String(value)))) {
          throw diagnosticError(property, `cssx.variants() compound ${index} uses an undeclared option for "${name}".`);
        }
        conditions[name] = valuePath.isArrayExpression() ? (values as (string | boolean)[]) : values[0]!;
        hasCondition = true;
      }
      if (!hasCondition) {
        throw diagnosticError(element, `cssx.variants() compound ${index} must declare at least one axis condition.`);
      }
      if (classKey === undefined && classNameKey === undefined) {
        throw diagnosticError(element, `cssx.variants() compound ${index} must define "class" or "className".`);
      }
      compoundVariants.push({
        conditions,
        ...(classKey ? { class: classKey } : {}),
        ...(classNameKey ? { className: classNameKey } : {}),
      });
    }
  }

  return {
    styles,
    ...(base ? { base } : {}),
    variants,
    defaultVariants,
    compoundVariants,
  };
}
