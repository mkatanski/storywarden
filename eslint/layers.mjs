// The layer rule inside a library, from docs/architecture/nest-nx-target.md (section 1.6); change
// the rule here and there together. `@nx/enforce-module-boundaries` sees only projects, so this
// rule covers the folders inside one: `@typescript-eslint/no-restricted-imports` patterns on the
// relative paths between the layers, and on the `@storywarden/*` paths a domain may reach. The
// same rule keeps test support out of production code, and holds every import of another project
// to an entry point it exports (section 1.2), which the Nx rule skips when it cannot resolve a
// project. tools/architecture/src/layers.spec.ts and module-boundaries.spec.ts pin it.

import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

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
export const LIBRARIES_WITH_PORTS = [
  'audit',
  'campaigns',
  'characters',
  'checks',
  'combat',
  'game-systems',
  'narrative',
  'rules'
];

/**
 * Folders that only specs import, by library. Module examples are authoring-only: nothing on the
 * runtime path may reach the harness that runs them (section 2.2).
 */
export const SPEC_ONLY_FOLDERS = { play: ['application/module-examples'] };

/** The projects a domain may import values from; it imports other projects with `import type`. */
export const DOMAIN_PROJECT_IMPORTS = ['@storywarden/shared/domain', '@storywarden/shared/util'];

/** The packages a domain may import. */
export const DOMAIN_PACKAGES = ['zod', '@nestjs/cqrs'];

const WORKSPACE_ROOT = path.dirname(import.meta.dirname);

function readManifest(dir) {
  return JSON.parse(readFileSync(path.join(WORKSPACE_ROOT, dir, 'package.json'), 'utf8'));
}

/**
 * Every import path that a project's package.json exports: `@storywarden/combat`,
 * `@storywarden/combat/testing`, `@storywarden/core/database`, and so on. Apps and e2e projects
 * export none.
 */
export const ENTRY_POINTS = (readManifest('.').workspaces ?? [])
  .flatMap((pattern) => globSync(`${pattern}/package.json`, { cwd: WORKSPACE_ROOT }))
  .flatMap((file) => {
    const { name, exports = {} } = readManifest(path.dirname(file));
    return Object.keys(exports).map((key) => (key === '.' ? name : `${name}/${key.slice(2)}`));
  })
  .sort();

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

/** An import of another project names one of its entry points; nothing imports an app. */
const ENTRY_POINT_PATTERNS = [
  pattern(
    `^@storywarden/(?!(?:${anyOf(ENTRY_POINTS.map((entry) => entry.slice('@storywarden/'.length)))})$)`,
    'Import another project only through an entry point its package.json exports; apps and e2e projects export none.'
  )
];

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
 * public APIs only with `import type`. A type import that matches the first pattern skips every
 * other pattern, so it names only entry points, and no `/testing` one: neither a deep import nor
 * test support slips through as a type.
 */
const DOMAIN_TYPE_ONLY_IMPORTS = ENTRY_POINTS.filter(
  (entry) => !DOMAIN_PROJECT_IMPORTS.includes(entry) && !entry.endsWith('/testing')
);
const DOMAIN_PATTERNS = [
  pattern(
    `^(?:${anyOf(DOMAIN_TYPE_ONLY_IMPORTS)})$`,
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
  return [
    ...(forbidden.length > 0
      ? [
          pattern(
            `^(?:\\.\\./)+(?:${anyOf(forbidden)})(?:/|$)`,
            `${layer}/ may import only ${allowed.map((other) => `${other}/`).join(', ')} of its library.`
          )
        ]
      : []),
    // `index.ts` and the module files at the library's root re-export or wire every layer. No index
    // or module file inside a layer has a folder next to it (tools/architecture pins that), so a
    // climb onto one always leaves the layer. The one other root file, play's staged
    // `play-application.ts`, stays importable; tools/architecture pins that no other appears.
    pattern(
      '^(?:\\.\\./)+(?:index|[\\w.-]+\\.module)$|^\\.\\.(?:/\\.\\.)*/?$',
      `${layer}/ imports no file at the root of its library: index.ts and the module files reach every layer.`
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
  const local = [...ENTRY_POINT_PATTERNS, ...specOnlyPatterns(library)];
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
    ignores,
    rules: { [RULE]: ['error', { patterns }] }
  };
}

/**
 * The blocks of a library that `LIBRARIES_WITH_PORTS` or `SPEC_ONLY_FOLDERS` names. Files inside a
 * spec-only folder import each other by `./` paths, which never name the folder.
 */
function libraryBlocks(library) {
  const src = `libs/${library}/src`;
  const hasSpecOnlyFolders = (SPEC_ONLY_FOLDERS[library] ?? []).length > 0;
  return [
    block(
      library,
      [`${src}/${SOURCES}`],
      [SPECS, `${src}/testing/**`],
      patternsFor('other', library)
    ),
    ...(hasSpecOnlyFolders
      ? [
          block(
            `${library}/testing`,
            [`${src}/testing/${SOURCES}`],
            [SPECS],
            patternsFor('testing', library)
          )
        ]
      : []),
    ...LAYERS.map((layer) =>
      block(
        `${library}/${layer}`,
        [`${src}/${layer}/${SOURCES}`],
        [SPECS],
        patternsFor(layer, library)
      )
    )
  ];
}

/**
 * The flat-config blocks of the layer rule. A file gets one setting of the rule, from the last block
 * that matches it, so each block carries every pattern for its files: first the entry-point rule
 * for every source file, specs, `testing/` folders and e2e projects included; then the testing
 * rule for the production code of the apps and libraries (an e2e project is test code throughout);
 * then one block per layer of every library; then the blocks of each library that the lists above
 * tighten. Specs keep only the entry-point rule, so a spec may import any layer of its library.
 */
export function buildLayerConfigs() {
  const tightened = [...new Set([...LIBRARIES_WITH_PORTS, ...Object.keys(SPEC_ONLY_FOLDERS)])];
  return [
    block('entry-points', [`{apps,libs,tools}/**/src/${SOURCES}`], [], ENTRY_POINT_PATTERNS),
    block(
      'test-support',
      [`{apps,libs}/**/src/${SOURCES}`],
      [SPECS, '**/src/testing/**', 'apps/*-e2e/**'],
      patternsFor('other', undefined)
    ),
    ...LAYERS.map((layer) =>
      block(
        layer,
        LIBRARY_SOURCES.map((source) => `${source}/${layer}/${SOURCES}`),
        [SPECS],
        patternsFor(layer, undefined)
      )
    ),
    ...tightened.flatMap(libraryBlocks)
  ];
}
