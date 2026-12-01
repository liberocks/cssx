'use strict';
/* eslint-disable @typescript-eslint/no-require-imports */

/** The compiler parser and resolver shared with builds. */
const { describeUtilityRecipe, parseTheme, validateUtilityCandidate } = require('@cssxio/compiler');
/** Built-in completion catalog and color utility families. */
const { ALL_ENTRIES, COLOR_FAMILIES } = require('./catalog-entries');
/** Candidate syntax helpers shared with diagnostics and hover. */
const { stripVariants } = require('./catalog-documentation');

const PROJECT_PROTOCOL_VERSION = 1;
const SPACING_PREFIXES = [
  'gap-',
  'gap-x-',
  'gap-y-',
  'inset-',
  'inset-x-',
  'inset-y-',
  'inset-s-',
  'inset-e-',
  'top-',
  'right-',
  'bottom-',
  'left-',
  'start-',
  'end-',
  'w-',
  'min-w-',
  'max-w-',
  'h-',
  'min-h-',
  'max-h-',
  'p-',
  'px-',
  'py-',
  'ps-',
  'pe-',
  'pt-',
  'pr-',
  'pb-',
  'pl-',
  'm-',
  'mx-',
  'my-',
  'ms-',
  'me-',
  'mt-',
  'mr-',
  'mb-',
  'ml-',
  'scroll-m-',
  'scroll-mx-',
  'scroll-my-',
  'scroll-mt-',
  'scroll-mr-',
  'scroll-mb-',
  'scroll-ml-',
  'scroll-p-',
  'scroll-px-',
  'scroll-py-',
  'scroll-pt-',
  'scroll-pr-',
  'scroll-pb-',
  'scroll-pl-',
  'space-x-',
  'space-y-',
];
const THEME_PREFIXES = [
  [/^--text-/, 'text-'],
  [/^--font-weight-/, 'font-'],
  [/^--font-/, 'font-'],
  [/^--leading-/, 'leading-'],
  [/^--tracking-/, 'tracking-'],
  [/^--radius-/, 'rounded-'],
  [/^--shadow-/, 'shadow-'],
  [/^--duration-/, 'duration-'],
  [/^--delay-/, 'delay-'],
  [/^--ease-/, 'ease-'],
  [/^--animate-/, 'animate-'],
  [/^--stagger-/, 'stagger-'],
];

/** Parses one immutable theme snapshot using the same parser as the compiler. */
function createProjectSnapshot(source = '', options = {}) {
  let theme;
  let error = options.error;
  if (!error) {
    try {
      theme = parseTheme(source);
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure);
    }
  }
  const snapshot = {
    protocolVersion: PROJECT_PROTOCOL_VERSION,
    source,
    theme,
    error,
    sourceUri: options.sourceUri,
  };
  if (theme) {
    snapshot.entries = createProjectEntries(theme);
  } else {
    snapshot.entries = ALL_ENTRIES;
  }
  return Object.freeze(snapshot);
}

/** Resolves the complete utility and variant candidate using compiler semantics. */
function resolveProjectCandidate(candidate, snapshot) {
  if (!snapshot || snapshot.protocolVersion !== PROJECT_PROTOCOL_VERSION || !snapshot.theme || snapshot.error) {
    return { valid: false, error: snapshot?.error ?? 'CSSX project theme is unavailable.' };
  }
  try {
    validateUtilityCandidate(candidate, snapshot.theme);
    return { valid: true };
  } catch (failure) {
    return { valid: false, error: failure instanceof Error ? failure.message : String(failure) };
  }
}

/** Returns project-aware completion entries with stable labels and details. */
function projectEntries(prefix, snapshot) {
  const entries = snapshot?.protocolVersion === PROJECT_PROTOCOL_VERSION ? snapshot.entries : ALL_ENTRIES;
  return entries.filter((entry) => entry.label.startsWith(prefix));
}

/** Resolves declarations and token references for a complete candidate. */
function describeProjectCandidate(candidate, snapshot) {
  const resolved = resolveProjectCandidate(candidate, snapshot);
  if (!resolved.valid) {
    return undefined;
  }
  try {
    const recipe = describeUtilityRecipe(candidate, snapshot.theme);
    const declarations = recipe.atoms.flatMap((atom) => atom.map(({ property, value }) => ({ property, value })));
    const tokenReferences = [
      ...new Set(
        declarations.flatMap(({ value }) => {
          const direct = value.match(/--[a-z0-9_-]+/gi) ?? [];
          const resolved = Object.entries(snapshot.theme.tokens)
            .filter(([, tokenValue]) => tokenValue === value)
            .map(([name]) => name);
          return [...direct, ...resolved];
        }),
      ),
    ];
    return { recipe, declarations, tokenReferences };
  } catch {
    return undefined;
  }
}

/** Finds the nearest known project candidate for a compiler diagnostic. */
function suggestProjectCandidate(candidate, snapshot) {
  const utility = stripVariants(candidate).replace(/^!/, '').replace(/^-/, '');
  if (!utility || utility.length > 80) {
    return undefined;
  }
  const separator = candidate.lastIndexOf(utility);
  const prefix = separator < 0 ? '' : candidate.slice(0, separator);
  const candidates = projectEntries('', snapshot)
    .map(({ label }) => label)
    .filter((label) => label && !label.endsWith(':') && label.length <= 80);
  let best;
  for (const suggestion of candidates) {
    const distance = editDistance(utility, suggestion, Math.min(3, Math.floor(utility.length / 3) + 1));
    if (distance === undefined) {
      continue;
    }
    if (!best || distance < best.distance || (distance === best.distance && suggestion < best.suggestion)) {
      best = { distance, suggestion };
    }
  }
  if (!best) {
    return undefined;
  }
  const threshold = Math.max(1, Math.min(3, Math.floor(utility.length / 3) + 1));
  return best.distance <= threshold ? `${prefix}${best.suggestion}` : undefined;
}

/** Creates a sorted catalog containing only custom candidates accepted by the compiler. */
function createProjectEntries(theme) {
  const byLabel = new Map(ALL_ENTRIES.map((entry) => [entry.label, entry]));
  const addCandidate = (label, detail) => {
    if (byLabel.has(label)) {
      return;
    }
    try {
      validateUtilityCandidate(label, theme);
      byLabel.set(label, { label, detail });
    } catch {
      // Theme token names can map to several utility families; keep only compiler-supported forms.
    }
  };

  for (const name of Object.keys(theme.utilities)) {
    addCandidate(name, 'Project-defined CSSX utility');
  }
  for (const name of Object.keys(theme.customVariants)) {
    const probe = `${name}:flex`;
    try {
      validateUtilityCandidate(probe, theme);
      byLabel.set(`${name}:`, { label: `${name}:`, detail: 'Project-defined CSSX variant' });
    } catch {
      // Invalid variants are already rejected by the shared theme parser.
    }
  }

  for (const tokenName of Object.keys(theme.tokens)) {
    const suffix = tokenName.slice(2);
    if (tokenName.startsWith('--color-')) {
      const color = suffix.slice('color-'.length);
      for (const family of COLOR_FAMILIES) {
        addCandidate(`${family}${color}`, 'Project theme color');
      }
    }
    if (tokenName.startsWith('--spacing-')) {
      const spacing = suffix.slice('spacing-'.length);
      for (const family of SPACING_PREFIXES) {
        addCandidate(`${family}${spacing}`, 'Project theme spacing');
      }
    }
    if (tokenName.startsWith('--breakpoint-')) {
      const breakpoint = suffix.slice('breakpoint-'.length);
      for (const variant of [`${breakpoint}:`, `max-${breakpoint}:`]) {
        const probe = `${variant}flex`;
        try {
          validateUtilityCandidate(probe, theme);
          byLabel.set(variant, { label: variant, detail: 'Project theme breakpoint' });
        } catch {
          // Breakpoint tokens that the compiler cannot use are not suggested.
        }
      }
    }
    for (const [pattern, prefix] of THEME_PREFIXES) {
      if (pattern.test(tokenName)) {
        addCandidate(`${prefix}${tokenName.replace(pattern, '')}`, 'Project theme token');
      }
    }
  }

  return [...byLabel.values()].sort((left, right) => left.label.localeCompare(right.label));
}

/** Calculates bounded Levenshtein distance and skips candidates beyond the threshold. */
function editDistance(left, right, threshold) {
  if (Math.abs(left.length - right.length) > threshold) {
    return undefined;
  }
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    let rowMinimum = leftIndex;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const value = Math.min(
        previous[rightIndex] + 1,
        current[rightIndex - 1] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
      current.push(value);
      rowMinimum = Math.min(rowMinimum, value);
    }
    if (rowMinimum > threshold) {
      return undefined;
    }
    previous = current;
  }
  const distance = previous[right.length];
  return distance !== undefined && distance <= threshold ? distance : undefined;
}

module.exports = {
  PROJECT_PROTOCOL_VERSION,
  createProjectSnapshot,
  describeProjectCandidate,
  projectEntries,
  resolveProjectCandidate,
  suggestProjectCandidate,
};
