'use strict';
/* eslint-disable @typescript-eslint/no-require-imports */

/** The compiler parser and resolver shared with builds. */
const {
  describeUtilityRecipe,
  evaluateCssxPolicy,
  parseTheme,
  validateCssxPolicy,
  validateUtilityCandidate,
} = require('@cssxio/compiler');
/** Built-in completion catalog and color utility families. */
const { ALL_ENTRIES, COLOR_FAMILIES } = require('./catalog-entries');
/** Candidate syntax helpers shared with diagnostics and hover. */
const { stripVariants } = require('./catalog-documentation');

/** Versioned boundary between editor services and the compiler resolver. */
const PROJECT_PROTOCOL_VERSION = 1;
/** Bounded-per-snapshot cache for repeated typo suggestions. */
const SUGGESTION_CACHE = new WeakMap();
/** Cached candidate index used to keep suggestions responsive. */
const SUGGESTION_INDEX_CACHE = new WeakMap();
/** Maps compiler theme token namespaces to supported utility prefixes. */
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
  const policy = options.policy ?? {};
  const policyIssues = validateCssxPolicy(policy);
  const policyError =
    options.policyError ??
    (policyIssues.length > 0 ? policyIssues.map(({ path, message }) => `${path} ${message}`).join(' ') : undefined);
  if (!error) {
    try {
      theme = parseTheme(source);
    } catch (failure) {
      error = failureMessage(failure);
    }
  }
  const snapshot = {
    protocolVersion: PROJECT_PROTOCOL_VERSION,
    source,
    theme,
    error,
    policy: policyIssues.length === 0 ? policy : {},
    policyError,
    sourceUri: options.sourceUri,
    rootPath: options.rootPath,
  };
  if (theme) {
    snapshot.entries = createProjectEntries(theme);
  } else {
    snapshot.entries = ALL_ENTRIES;
  }
  return Object.freeze(snapshot);
}

/** Evaluates candidates through the compiler's shared design-system policy contract. */
function evaluateProjectPolicy(candidates, snapshot) {
  if (!snapshot?.theme || snapshot.error || snapshot.policyError) {
    return undefined;
  }
  return evaluateCssxPolicy({ candidates, policy: snapshot.policy, theme: snapshot.theme });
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
    return { valid: false, error: failureMessage(failure) };
  }
}

/** Returns project-aware completion entries with stable labels and details. */
function projectEntries(prefix, snapshot) {
  const entries = snapshot?.protocolVersion === PROJECT_PROTOCOL_VERSION ? snapshot.entries : ALL_ENTRIES;
  return entries.filter((entry) => entry.label.startsWith(prefix));
}

/**
 * Resolves declarations and token references for a complete candidate.
 *
 * @param {string} candidate - Candidate to describe.
 * @param {object} snapshot - Parsed project theme snapshot.
 * @param {(candidate: string, theme: object) => object} [describeRecipe] - Compiler description function.
 * @returns {object | undefined} The resolved recipe, declarations, and tokens.
 */
function describeProjectCandidate(candidate, snapshot, describeRecipe = describeUtilityRecipe) {
  const resolved = resolveProjectCandidate(candidate, snapshot);
  if (!resolved.valid) {
    return undefined;
  }
  try {
    const recipe = describeRecipe(candidate, snapshot.theme);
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
  let cache = snapshot && typeof snapshot === 'object' ? SUGGESTION_CACHE.get(snapshot) : undefined;
  if (snapshot && typeof snapshot === 'object' && !cache) {
    cache = new Map();
    SUGGESTION_CACHE.set(snapshot, cache);
  }
  const cached = cache?.get(utility);
  if (cached !== undefined) {
    return cached ? withCandidatePrefix(candidate, utility, cached) : undefined;
  }
  const threshold = Math.max(1, Math.min(3, Math.floor(utility.length / 3) + 1));
  const index = suggestionIndex(snapshot);
  const matchingLengths = [];
  for (let length = Math.max(1, utility.length - threshold); length <= utility.length + threshold; length += 1) {
    matchingLengths.push(index.byLength.get(length));
  }
  const preferred = matchingLengths.flatMap((bucket) => bucket?.get(utility[0]) ?? []);
  const candidates = preferred.length > 0 ? preferred : flattenBuckets(matchingLengths);
  let best;
  const consider = (suggestion) => {
    const distance = editDistance(utility, suggestion, threshold);
    if (distance === undefined) {
      return;
    }
    if (!best || distance < best.distance || (distance === best.distance && suggestion < best.suggestion)) {
      best = { distance, suggestion };
    }
  };
  for (const suggestion of candidates) {
    consider(suggestion);
  }
  if (best?.distance !== 1 && preferred.length > 0) {
    for (const suggestion of flattenBuckets(matchingLengths)) {
      consider(suggestion);
    }
  }
  if (!best) {
    cache?.set(utility, null);
    return undefined;
  }
  let suggestion = best.suggestion;
  const fullCandidate = withCandidatePrefix(candidate, utility, suggestion);
  if (snapshot?.theme && !resolveProjectCandidate(fullCandidate, snapshot).valid) {
    suggestion = null;
  }
  cache?.set(utility, suggestion);
  return suggestion ? withCandidatePrefix(candidate, utility, suggestion) : undefined;
}

/** Builds or retrieves an index of candidate labels grouped by length and prefix. */
function suggestionIndex(snapshot) {
  if (snapshot && typeof snapshot === 'object') {
    const cached = SUGGESTION_INDEX_CACHE.get(snapshot);
    if (cached) {
      return cached;
    }
  }
  const byLength = new Map();
  for (const { label } of snapshot?.entries ?? ALL_ENTRIES) {
    if (!label || label.endsWith(':') || label.length > 80) {
      continue;
    }
    let byFirstCharacter = byLength.get(label.length);
    if (!byFirstCharacter) {
      byFirstCharacter = new Map();
      byLength.set(label.length, byFirstCharacter);
    }
    let labels = byFirstCharacter.get(label[0]);
    if (!labels) {
      labels = [];
      byFirstCharacter.set(label[0], labels);
    }
    labels.push(label);
  }
  const index = { byLength };
  if (snapshot && typeof snapshot === 'object') {
    SUGGESTION_INDEX_CACHE.set(snapshot, index);
  }
  return index;
}

/** Flattens available candidate buckets into a suggestion scan list. */
function flattenBuckets(buckets) {
  return buckets.flatMap((bucket) => [...(bucket?.values() ?? [])].flat());
}

/** Replaces one utility within a candidate while preserving its variant prefix. */
function withCandidatePrefix(candidate, utility, suggestion) {
  const separator = candidate.lastIndexOf(utility);
  return `${candidate.slice(0, separator)}${suggestion}`;
}

/** Converts compiler and host failures into stable diagnostic text. */
function failureMessage(failure) {
  return failure instanceof Error ? failure.message : String(failure);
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
  evaluateProjectPolicy,
  failureMessage,
  projectEntries,
  resolveProjectCandidate,
  suggestProjectCandidate,
};
