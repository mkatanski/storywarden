import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintWithRule, workspaceProjects, workspaceRoot } from './testing/workspace';

/**
 * Pins the layer rule inside a library (`eslint/layers.mjs`, wired into `eslint.config.mjs`), from
 * docs/architecture/nest-nx-target.md, section 1.6, and the rule that only specs and `testing/`
 * folders import test support.
 */

const RULE = '@typescript-eslint/no-restricted-imports';
const LAYERS = ['domain', 'application', 'infrastructure', 'presenters'];

/**
 * The libraries whose `application/` and `presenters/` may still import `infrastructure/`. A phase 2
 * issue moves its library's repository interfaces to `application/ports/`, adds the library to
 * `LIBRARIES_WITH_PORTS` in `eslint/layers.mjs` and removes it here. This list only shrinks.
 */
const LIBRARIES_WITHOUT_PORTS = [
  'audit',
  'campaigns',
  'characters',
  'checks',
  'combat',
  'game-systems',
  'narrative',
  'play',
  'rules'
];

/**
 * The files at the root of a library's `src/` besides `index.ts`, the module files and their specs.
 * The root-file pattern names only `index` and module files, so a layer may import such a file:
 * each one is staged here. play's `play-application.ts` creates the application context of
 * `PlayModule` for play's runtime entry points, which sit in `application/`, until SW-83 moves the
 * context creation out of `application/` (docs/architecture/nest-nx-target.md, section 5.7). This
 * list only shrinks.
 */
const STAGED_ROOT_FILES = ['libs/play/src/play-application.ts'];

const contextLibraries = workspaceProjects().filter((project) =>
  project.tags.includes('type:feature')
);

/** The libraries whose `src/` holds the layers or entry point folders: no plugin. */
const layeredLibraries = workspaceProjects().filter((project) =>
  ['type:feature', 'type:core', 'type:shared'].some((tag) => project.tags.includes(tag))
);

function lint(file: string, code: string) {
  return lintWithRule(RULE, file, code);
}

function importFrom(source: string) {
  return `import { probe } from '${source}';`;
}

/** Folders under `dir`, at any depth, as paths from the workspace root. */
function foldersUnder(dir: string): string[] {
  const entries = readdirSync(path.join(workspaceRoot, dir), { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const folder = path.join(dir, entry.name);
      return [folder, ...foldersUnder(folder)];
    });
}

describe('the layer rule', () => {
  it.each([
    ['libs/combat/src/domain/probe.ts', '../application/combat.service'],
    [
      'libs/combat/src/domain/probe.ts',
      '../infrastructure/persistence/sqlite-progression.repository'
    ],
    ['libs/combat/src/domain/nested/probe.ts', '../../presenters/mcp/combat.tools'],
    ['libs/combat/src/application/probe.ts', '../presenters/mcp/combat.tools'],
    ['libs/combat/src/infrastructure/persistence/probe.ts', '../../presenters/mcp/combat.tools']
  ])('rejects %s importing %s', async (file, source) => {
    const messages = await lint(file, importFrom(source));

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(
      /^'.+' import is restricted from being used by a pattern\. \w+\/ may import only /
    );
  });

  it.each([
    ['libs/combat/src/domain/probe.ts', '..'],
    ['libs/combat/src/domain/probe.ts', '../'],
    ['libs/combat/src/domain/nested/probe.ts', '../..'],
    ['libs/combat/src/domain/probe.ts', '../index'],
    ['libs/combat/src/domain/probe.ts', '../combat.module'],
    ['libs/combat/src/application/probe.ts', '../combat-session.module'],
    ['libs/combat/src/infrastructure/persistence/probe.ts', '../../index'],
    ['libs/combat/src/presenters/mcp/probe.ts', '../../combat.module'],
    ['libs/play/src/application/probe.ts', '../play.module'],
    ['libs/play/src/application/storywarden/probe.ts', '../../context-ports.module']
  ])('rejects %s importing the root file %s', async (file, source) => {
    const messages = await lint(file, importFrom(source));

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(
      /^'.+' import is restricted from being used by a pattern\. \w+\/ imports no file at the root of its library: index\.ts and the module files reach every layer\.$/
    );
  });

  it.each([
    ['libs/combat/src/domain/probe.ts', './combat.types'],
    ['libs/combat/src/domain/nested/probe.ts', '../combat.types'],
    ['libs/combat/src/application/probe.ts', '../domain/combat.types'],
    ['libs/combat/src/infrastructure/probe.ts', '../application/ports/combat.port'],
    ['libs/combat/src/infrastructure/probe.ts', '../domain/combat.types'],
    ['libs/combat/src/presenters/mcp/probe.ts', '../../application/combat.service'],
    ['libs/combat/src/presenters/mcp/probe.ts', '../../domain/combat.types'],
    [
      'libs/combat/src/combat.module.ts',
      './infrastructure/persistence/sqlite-progression.repository'
    ],
    ['libs/combat/src/index.ts', './presenters/mcp/combat.tools'],
    ['libs/play/src/application/probe.ts', '../play-application'],
    ['libs/play/src/play-application.ts', './play.module'],
    [
      'libs/combat/src/testing/probe.ts',
      '../infrastructure/persistence/sqlite-progression.repository'
    ],
    [
      'libs/combat/src/domain/probe.spec.ts',
      '../infrastructure/persistence/sqlite-progression.repository'
    ]
  ])('accepts %s importing %s', async (file, source) => {
    expect(await lint(file, importFrom(source))).toEqual([]);
  });

  it('lets a domain import other projects only with import type, besides the shared kernel and utilities', async () => {
    const file = 'libs/combat/src/domain/probe.ts';

    expect(await lint(file, importFrom('@storywarden/characters'))).toEqual([
      "'@storywarden/characters' import is restricted from being used by a pattern. domain/ imports values only from @storywarden/shared/domain and @storywarden/shared/util; it imports other projects with import type."
    ]);
    expect(
      await lint(file, "import type { EffectExpiryContext } from '@storywarden/characters';")
    ).toEqual([]);
    expect(await lint(file, importFrom('@storywarden/shared/domain'))).toEqual([]);
    expect(await lint(file, importFrom('@storywarden/shared/util'))).toEqual([]);
  });

  it('lets a domain import no package but zod and @nestjs/cqrs', async () => {
    const file = 'libs/combat/src/domain/probe.ts';

    expect(await lint(file, importFrom('node:crypto'))).toEqual([
      "'node:crypto' import is restricted from being used by a pattern. domain/ imports no package but zod and @nestjs/cqrs."
    ]);
    expect(await lint(file, "import type { Database } from 'better-sqlite3';")).toHaveLength(1);
    expect(await lint(file, "import { z } from 'zod';")).toEqual([]);
    expect(await lint(file, importFrom('@nestjs/cqrs'))).toEqual([]);
  });

  it('holds back only the libraries without ports from application/ and presenters/ importing infrastructure/', async () => {
    const withoutPorts: string[] = [];
    for (const library of contextLibraries) {
      const application = await lint(
        `${library.root}/src/application/probe.ts`,
        importFrom('../infrastructure/probe.repository')
      );
      const presenters = await lint(
        `${library.root}/src/presenters/mcp/probe.ts`,
        importFrom('../../infrastructure/probe.repository')
      );
      expect(application.length, `${library.name}: application/ and presenters/ agree`).toBe(
        presenters.length
      );
      if (application.length === 0) withoutPorts.push(path.basename(library.root));
    }

    expect(withoutPorts.sort()).toEqual(LIBRARIES_WITHOUT_PORTS);
  });

  it('finds nothing at the root of a library but index.ts, module files, specs and the staged files', () => {
    const rootFiles = layeredLibraries.flatMap((library) =>
      readdirSync(path.join(workspaceRoot, library.root, 'src'), { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .filter((name) => !/^index\.ts$|\.module\.ts$|\.spec\.tsx?$/.test(name))
        .map((name) => `${library.root}/src/${name}`)
    );

    expect(rootFiles).toEqual(STAGED_ROOT_FILES);
  });

  describe('matches relative paths exactly', () => {
    const layerRoots = workspaceProjects()
      .filter((project) => project.root.startsWith('libs/'))
      .flatMap((library) => LAYERS.map((layer) => path.join(library.root, 'src', layer)))
      .filter((layerRoot) => existsSync(path.join(workspaceRoot, layerRoot)));

    it('because no folder inside a layer carries the name of a layer or testing', () => {
      const misnamed = layerRoots.flatMap((layerRoot) =>
        foldersUnder(layerRoot).filter((folder) =>
          [...LAYERS, 'testing'].includes(path.basename(folder))
        )
      );

      expect(misnamed).toEqual([]);
    });

    it('because no index or module file inside a layer has a folder next to it', () => {
      const climbable = layerRoots.flatMap((layerRoot) =>
        foldersUnder(layerRoot).filter((folder) => {
          const entries = readdirSync(path.join(workspaceRoot, folder), { withFileTypes: true });
          return (
            entries.some((entry) => entry.isDirectory()) &&
            entries.some((entry) => /^(?:index|[\w.-]+\.module)\.tsx?$/.test(entry.name))
          );
        })
      );

      expect(climbable).toEqual([]);
    });
  });
});

describe('test support', () => {
  it.each([
    ['libs/combat/src/application/probe.ts', '../testing/combat-service-fixture'],
    ['libs/combat/src/domain/probe.ts', '../testing/combat-service-fixture'],
    ['libs/combat/src/combat.module.ts', './testing'],
    ['libs/core/src/database/probe.ts', '../testing/game-db-seeds'],
    ['apps/tui/src/app.tsx', './testing/render'],
    ['libs/combat/src/application/probe.ts', '@storywarden/audit/testing']
  ])('is out of reach of %s importing %s', async (file, source) => {
    const messages = await lint(file, importFrom(source));

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/Only specs and testing\/ folders import a /);
  });

  it('is out of reach of a domain even with import type', async () => {
    expect(
      await lint(
        'libs/combat/src/domain/probe.ts',
        "import type { Probe } from '@storywarden/audit/testing';"
      )
    ).toEqual([
      "'@storywarden/audit/testing' import is restricted from being used by a pattern. Only specs and testing/ folders import a /testing entry point."
    ]);
  });

  it.each([
    ['libs/combat/src/application/combat.service.spec.ts', '../testing/combat-service-fixture'],
    ['libs/combat/src/testing/probe.ts', '@storywarden/audit/testing'],
    ['apps/tui/src/app.spec.tsx', './testing/render'],
    ['apps/mcp-server-e2e/src/support/probe.ts', '@storywarden/play/testing']
  ])('is in reach of %s importing %s', async (file, source) => {
    expect(await lint(file, importFrom(source))).toEqual([]);
  });
});

describe('the module example harness', () => {
  it.each([
    ['libs/play/src/application/live-session/probe.ts', '../module-examples/runner'],
    ['libs/play/src/index.ts', './application/module-examples/runner'],
    ['libs/play/src/infrastructure/probe.ts', '../application/module-examples/runner'],
    ['libs/play/src/testing/probe.ts', '../application/module-examples/runner']
  ])('is out of reach of %s importing %s', async (file, source) => {
    expect(await lint(file, importFrom(source))).toEqual([
      `'${source}' import is restricted from being used by a pattern. Only specs import application/module-examples/.`
    ]);
  });

  it.each([
    ['libs/play/src/application/module-examples/runner.ts', './run-handlers'],
    ['libs/play/src/application/module-examples/runner.spec.ts', './runner'],
    ['libs/play/src/application/live-session/probe.spec.ts', '../module-examples/runner'],
    ['libs/game-systems/src/application/authoring/module-check.ts', './examples/module-examples']
  ])('is in reach of %s importing %s', async (file, source) => {
    expect(await lint(file, importFrom(source))).toEqual([]);
  });

  it('keeps the layer rule in play', async () => {
    expect(
      await lint('libs/play/src/application/probe.ts', importFrom('../presenters/probe.tools'))
    ).toEqual([
      "'../presenters/probe.tools' import is restricted from being used by a pattern. application/ may import only application/, domain/, infrastructure/ of its library."
    ]);
  });
});
