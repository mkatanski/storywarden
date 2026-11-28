import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { depConstraintsFor, lintWithRule, workspaceProjects } from './testing/workspace';

/**
 * Pins `@nx/enforce-module-boundaries` in `eslint.config.mjs`: the tags of every project and the
 * `depConstraints` of docs/architecture/nest-nx-target.md, section 1.4. The rule itself reports
 * cycles between projects, from the project graph Nx caches.
 */

const RULE = '@nx/enforce-module-boundaries';
const projects = workspaceProjects();
const constraints = await depConstraintsFor('libs/play/src/index.ts');

function tagsWithPrefix(tags: readonly string[], prefix: 'scope:' | 'type:') {
  return tags.filter((tag) => tag.startsWith(prefix));
}

/** The scope edges the constraints allow, with a `type:` target widened to the scopes it covers. */
function scopeEdges(): Map<string, Set<string>> {
  const scopesOfTag = (tag: string) =>
    projects
      .filter((project) => project.tags.includes(tag))
      .flatMap((project) => tagsWithPrefix(project.tags, 'scope:'));
  const edges = new Map<string, Set<string>>();
  for (const { sourceTag, onlyDependOnLibsWithTags } of constraints) {
    if (!sourceTag.startsWith('scope:')) continue;
    const targets = onlyDependOnLibsWithTags.flatMap((tag) =>
      tag.startsWith('scope:') ? [tag] : scopesOfTag(tag)
    );
    edges.set(sourceTag, new Set(targets.filter((target) => target !== sourceTag)));
  }
  return edges;
}

/** One cycle through `edges` as a list of nodes, or none. */
function findCycle(edges: Map<string, Set<string>>): string[] | undefined {
  const done = new Set<string>();
  const visit = (node: string, trail: string[]): string[] | undefined => {
    if (trail.includes(node)) return [...trail.slice(trail.indexOf(node)), node];
    if (done.has(node)) return undefined;
    for (const next of edges.get(node) ?? []) {
      const cycle = visit(next, [...trail, node]);
      if (cycle) return cycle;
    }
    done.add(node);
    return undefined;
  };
  for (const node of edges.keys()) {
    const cycle = visit(node, []);
    if (cycle) return cycle;
  }
  return undefined;
}

describe('project tags', () => {
  it('give every project exactly one scope: tag and one type: tag', () => {
    const malformed = projects.filter(
      ({ tags }) =>
        tags.length !== 2 ||
        tagsWithPrefix(tags, 'scope:').length !== 1 ||
        tagsWithPrefix(tags, 'type:').length !== 1
    );

    expect(malformed).toEqual([]);
  });

  it('each meet a constraint, and every constraint names only tags that projects carry', () => {
    const projectTags = new Set(projects.flatMap((project) => project.tags));
    const sourceTags = new Set(constraints.map((constraint) => constraint.sourceTag));
    const namedTags = constraints.flatMap((constraint) => [
      constraint.sourceTag,
      ...constraint.onlyDependOnLibsWithTags
    ]);

    expect([...projectTags].filter((tag) => !sourceTags.has(tag))).toEqual([]);
    expect(namedTags.filter((tag) => !projectTags.has(tag))).toEqual([]);
  });

  it('allow no cycle between scopes', () => {
    expect(findCycle(scopeEdges())).toBeUndefined();
  });
});

describe('@nx/enforce-module-boundaries', () => {
  it('applies to the sources of every project but the workspace root', async () => {
    for (const project of projects.filter((candidate) => candidate.root !== '.')) {
      expect(await depConstraintsFor(path.join(project.root, 'src/probe.ts'))).toEqual(constraints);
    }
  });

  it('rejects an import that the tags of its project do not allow', async () => {
    expect(
      await lintWithRule(
        RULE,
        'apps/tui/src/probe.ts',
        "import { createDatabase } from '@storywarden/core/database';"
      )
    ).toEqual([
      'A project tagged with "scope:tui" can only depend on libs tagged with "scope:play", "scope:shared"'
    ]);
    expect(
      await lintWithRule(
        RULE,
        'apps/tui/src/probe.ts',
        "import { StorywardenService } from '@storywarden/play';"
      )
    ).toEqual([]);
  });

  it('lets only game-systems import a plugin', async () => {
    const importPlugin = "import { dnd5eSrdV1Provider } from '@storywarden/plugin-dnd5e-srd-v1';";

    expect(await lintWithRule(RULE, 'libs/combat/src/probe.ts', importPlugin)).toEqual([
      'A project tagged with "scope:combat" can only depend on libs tagged with "scope:characters", "scope:audit", "scope:core", "scope:shared"'
    ]);
    expect(
      await lintWithRule(RULE, 'libs/game-systems/src/infrastructure/probe.ts', importPlugin)
    ).toEqual([]);
  });
});

describe('imports of other projects', () => {
  const RESTRICTED_IMPORTS = '@typescript-eslint/no-restricted-imports';
  const restricted = (source: string) =>
    `'${source}' import is restricted from being used by a pattern. Import another project only through an entry point its package.json exports; apps and e2e projects export none.`;
  const importFrom = (source: string) => `import { probe } from '${source}';`;

  // The boundary rule stops at an import it cannot resolve to a project, so these fall to the
  // entry-point patterns of eslint/layers.mjs.
  it.each([
    [
      'libs/combat/src/application/probe.ts',
      '@storywarden/characters/src/domain/advancement.types'
    ],
    ['libs/combat/src/application/probe.ts', '@storywarden/characters/domain'],
    ['libs/combat/src/domain/probe.ts', '@storywarden/characters/src'],
    ['libs/play/src/application/probe.ts', '@storywarden/mcp-server'],
    ['libs/play/src/application/probe.ts', '@storywarden/tui'],
    ['libs/combat/src/testing/probe.ts', '@storywarden/core/src/database'],
    ['libs/combat/src/application/probe.spec.ts', '@storywarden/characters/src/index'],
    ['apps/mcp-server-e2e/src/support/probe.ts', '@storywarden/mcp-server'],
    ['tools/architecture/src/probe.ts', '@storywarden/tui']
  ])('reject %s importing %s', async (file, source) => {
    expect(await lintWithRule(RESTRICTED_IMPORTS, file, importFrom(source))).toEqual([
      restricted(source)
    ]);
  });

  it('reject a deep import from a domain even with import type', async () => {
    const source = '@storywarden/characters/src/domain/advancement.types';

    expect(
      await lintWithRule(
        RESTRICTED_IMPORTS,
        'libs/combat/src/domain/probe.ts',
        `import type { Probe } from '${source}';`
      )
    ).toEqual([restricted(source)]);
  });

  it.each([
    ['libs/combat/src/application/probe.ts', '@storywarden/characters'],
    ['libs/combat/src/application/probe.ts', '@storywarden/core/database'],
    ['libs/combat/src/application/probe.spec.ts', '@storywarden/audit/testing'],
    ['apps/mcp-server-e2e/src/support/probe.ts', '@storywarden/play/testing']
  ])('accept %s importing the entry point %s', async (file, source) => {
    expect(await lintWithRule(RESTRICTED_IMPORTS, file, importFrom(source))).toEqual([]);
  });
});
