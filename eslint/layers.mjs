// The layer rule inside a library, from docs/architecture/nest-nx-target.md (section 1.6); change
// the rule here and there together. `@nx/enforce-module-boundaries` sees only projects, so this
// rule covers the folders inside one: `@typescript-eslint/no-restricted-imports` patterns on the
// relative paths between the layers, and on the `@storywarden/*` paths a domain may reach. The
// same rule keeps test support out of production code. tools/architecture/src/layers.spec.ts pins
// it.

/** The four layers of a library, as folders of its `src/`. */
export const LAYERS = ['domain', 'application', 'infrastructure', 'presenters'];

/** The other layers of its own library that each layer may import. */
export const LAYER_IMPORTS = {
  domain: [],
  application: ['domain'],
  infrastructure: ['application', 'domain'],
  presenters: ['application', 'domain']
};

/**
 * Libraries whose `application/` and `presenters/` reach `infrastructure/` only through ports. In
 * the other libraries both may still import `infrastructure/`: the repository interfaces still sit
 * next to their SQLite classes, and some services call file loaders directly. Each phase 2 issue
 * moves its library's interfaces to `application/ports/` and adds the library here; SW-83 adds the
 * last one and deletes the list.
 */
export const LIBRARIES_WITH_PORTS = [];

/**
 * Folders that only specs import, by library. Module examples are authoring-only: nothing on the
 * runtime path may reach the harness that runs them (section 2.2).
 */
export const SPEC_ONLY_FOLDERS = { play: ['application/module-examples'] };

/** The projects a domain may import values from; it imports other projects with `import type`. */
export const DOMAIN_PROJECT_IMPORTS = ['@storywarden/shared/domain', '@storywarden/shared/util'];

/** The packages a domain may import. */
export const DOMAIN_PACKAGES = ['zod', '@nestjs/cqrs'];

const LIBRARY_SOURCES = ['libs/*/src', 'libs/plugins/*/src'];
const SPECS = '**/*.spec.{ts,tsx}';
const SOURCES = '**/*.{ts,tsx}';
const RULE = '@typescript-eslint/no-restricted-imports';

// Package and folder names hold only letters, digits, hyphens, slashes and `@`; escape the regex
// syntax characters anyway. A hyphen needs no escape outside a character class, and the `u` flag
// rejects `\-`.
const escape = (name) => name.replace(/[\\^$*+?.()|[\]{}]/g, '\\$&');
const anyOf = (names) => names.map(escape).join('|');

function pattern(regex, message, options = {}) {
  return { regex, caseSensitive: true, message, ...options };
}

/** Only specs and `testing/` folders import test support. */
const TESTING_PATTERNS = [
  pattern(
    '^(?:\\./|(?:\\.\\./)+)testing(?:/|$)',
    'Only specs and testing/ folders import a testing/ folder.'
  ),
  pattern(
    '^@storywarden/[^/]+/testing$',
    'Only specs and testing/ folders import a /testing entry point.'
  )
];

/**
 * A domain imports values only from the shared kernel and the shared utilities, and other projects'
 * public APIs only with `import type`. The first pattern leaves `/testing` entry points out, so a
 * type import cannot slip past the testing rule.
 */
const DOMAIN_PATTERNS = [
  pattern(
    `^@storywarden/(?!(?:${anyOf(DOMAIN_PROJECT_IMPORTS.map((name) => name.slice('@storywarden/'.length)))})$)(?![^/]+/testing$)`,
    `domain/ imports values only from ${DOMAIN_PROJECT_IMPORTS.join(' and ')}; it imports other projects with import type.`,
    { allowTypeImports: true }
  ),
  pattern(
    `^(?!\\.|@storywarden/|(?:${anyOf(DOMAIN_PACKAGES)})(?:/|$))`,
    `domain/ imports no package but ${DOMAIN_PACKAGES.join(' and ')}.`
  )
];

/**
 * The layers of its library that `layer` may import, itself included. A relative path names a
 * layer folder only when it climbs out of its own layer, because no folder inside a layer carries
 * a layer's name (tools/architecture pins that).
 */
function layerPatterns(layer, withPorts) {
  const stillReachesInfrastructure =
    !withPorts && (layer === 'application' || layer === 'presenters');
  const allowed = [
    layer,
    ...LAYER_IMPORTS[layer],
    ...(stillReachesInfrastructure ? ['infrastructure'] : [])
  ];
  const forbidden = LAYERS.filter((other) => !allowed.includes(other));
  if (forbidden.length === 0) return [];
  return [
    pattern(
      `^(?:\\.\\./)+(?:${anyOf(forbidden)})(?:/|$)`,
      `${layer}/ may import only ${allowed.map((other) => `${other}/`).join(', ')} of its library.`
    )
  ];
}

function specOnlyPatterns(library) {
  return (SPEC_ONLY_FOLDERS[library] ?? []).map((folder) =>
    pattern(
      `^\\.\\.?/(?:.+/)?${escape(folder.split('/').at(-1))}(?:/|$)`,
      `Only specs import ${folder}/.`
    )
  );
}

/**
 * What a file may import, by where it sits in a library: in a layer, in `testing/` (anything of its
 * library), or elsewhere (the module classes, `index.ts`, the entry points of core and shared, and
 * the apps). `library` names the library a block covers alone, and is undefined in the blocks that
 * every library shares.
 */
function patternsFor(location, library) {
  const local = specOnlyPatterns(library);
  if (location === 'testing') return local;
  if (location === 'other') return [...TESTING_PATTERNS, ...local];
  return [
    ...layerPatterns(location, LIBRARIES_WITH_PORTS.includes(library)),
    ...TESTING_PATTERNS,
    ...(location === 'domain' ? DOMAIN_PATTERNS : []),
    ...local
  ];
}

function block(name, files, ignores, patterns) {
  return {
    name: `layers/${name}`,
    files,
    ignores: [SPECS, ...ignores],
    rules: { [RULE]: ['error', { patterns }] }
  };
}

/** The blocks of a library that `LIBRARIES_WITH_PORTS` or `SPEC_ONLY_FOLDERS` names. */
function libraryBlocks(library) {
  const src = `libs/${library}/src`;
  const specOnly = (SPEC_ONLY_FOLDERS[library] ?? []).map((folder) => `${src}/${folder}/**`);
  return [
    block(
      `${library}`,
      [`${src}/${SOURCES}`],
      [`${src}/testing/**`, ...specOnly],
      patternsFor('other', library)
    ),
    ...(specOnly.length > 0
      ? [
          block(
            `${library}/testing`,
            [`${src}/testing/${SOURCES}`],
            [],
            patternsFor('testing', library)
          )
        ]
      : []),
    ...LAYERS.map((layer) =>
      block(
        `${library}/${layer}`,
        [`${src}/${layer}/${SOURCES}`],
        specOnly,
        patternsFor(layer, library)
      )
    )
  ];
}

/**
 * The flat-config blocks of the layer rule. A file gets one setting of the rule, from the last block
 * that matches it, so each block carries every pattern for its files: first the testing rule for all
 * production code of the apps and libraries, then one block per layer of every library, then the
 * blocks of each library that the lists above tighten. Specs are exempt; a spec may import any
 * layer of its library.
 */
export function buildLayerConfigs() {
  const tightened = [...new Set([...LIBRARIES_WITH_PORTS, ...Object.keys(SPEC_ONLY_FOLDERS)])];
  return [
    block(
      'test-support',
      [`{apps,libs}/**/src/${SOURCES}`],
      ['**/src/testing/**', 'apps/*-e2e/**'],
      patternsFor('other', undefined)
    ),
    ...LAYERS.map((layer) =>
      block(
        layer,
        LIBRARY_SOURCES.map((source) => `${source}/${layer}/${SOURCES}`),
        [],
        patternsFor(layer, undefined)
      )
    ),
    ...tightened.flatMap(libraryBlocks)
  ];
}
