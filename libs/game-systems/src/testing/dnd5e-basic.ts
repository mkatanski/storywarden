import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { dnd5eSrdV1Provider } from '#plugins/dnd5e-srd-v1/index.js';
import type { RuntimeSubjectResourceStateRow } from '#domains/actors/state/runtime-subject-resource-repository.js';
import { loadSystemModule } from '#domains/game-system/module-loader.js';
import type { RuntimeSubjectRef } from '#domains/actors/runtime-subject.js';
import { defined } from '../../support/defined.js';
import { builtInAdvancementProviders } from '#use-cases/scopes/advancement-providers.js';

// Shared fixtures for the dnd5e-basic module tests: module paths, starter templates,
// derived-cache compilation, and compendium lookups.
export const moduleUrl = new URL('../../../systems/dnd5e-basic/1.0.0/', import.meta.url);
export const promptsRoot = fileURLToPath(
  new URL('../../../systems/dnd5e-basic/1.0.0/prompts', import.meta.url)
);
export const moduleRoot = fileURLToPath(moduleUrl);
export const examplesRoot = path.join(moduleRoot, 'examples');

export function readStarterTemplate(fileName: string) {
  return YAML.parse(
    fs.readFileSync(path.join(moduleRoot, 'templates', 'characters', fileName), 'utf8')
  ) as Record<string, unknown>;
}

export function templateFileNames(charactersRoot: string) {
  return fs
    .readdirSync(charactersRoot)
    .filter((fileName) => fileName.endsWith('.yaml'))
    .sort();
}

export function idsByKind(kind: string) {
  return (
    loadSystemModule(moduleUrl, builtInAdvancementProviders)
      .compendium?.records.filter((record) => record.kind === kind)
      .map((record) => record.id)
      .sort() ?? []
  );
}

export function recordIdsByKind(kind: string) {
  return new Set(idsByKind(kind));
}

export function templateWith(input: {
  className?: string;
  level?: number;
  subclassName?: string;
  subclassSelectionId?: string;
}) {
  const template = readStarterTemplate('ironvale-fighter.yaml');
  const identity = { ...(template.identity as Record<string, unknown>) };
  const mechanics = { ...(template.mechanics as Record<string, unknown>) };
  const advancement = {
    ...(mechanics.advancement as Record<string, unknown>),
    tracks: [
      {
        trackId: 'class_progression',
        rank: input.level ?? mechanics.level,
        selections:
          input.subclassSelectionId === undefined
            ? []
            : [{ kind: 'subclass', id: input.subclassSelectionId }],
        breakpointIds: []
      }
    ]
  };

  if (input.className) {
    identity.className = input.className;
  }

  if (input.subclassName === undefined) {
    delete identity.subclassName;
  } else {
    identity.subclassName = input.subclassName;
  }

  if (input.level) {
    mechanics.level = input.level;
  }

  mechanics.advancement = advancement;

  return {
    ...template,
    identity,
    mechanics
  };
}

export function recordData(kind: string, id: string) {
  return loadSystemModule(moduleUrl, builtInAdvancementProviders).compendium?.records.find(
    (record) => record.kind === kind && record.id === id
  )?.data as Record<string, unknown> | undefined;
}

export function recordSourceLocators(kind: string, id: string) {
  return (
    loadSystemModule(moduleUrl, builtInAdvancementProviders)
      .compendium?.records.find((record) => record.kind === kind && record.id === id)
      ?.source.map((source) => source.locator)
      .sort() ?? []
  );
}

export function relationshipTargets(kind: string, id: string, relationshipKind: string) {
  return (
    loadSystemModule(moduleUrl, builtInAdvancementProviders)
      .compendium?.records.find((record) => record.kind === kind && record.id === id)
      ?.relationships.filter((relationship) => relationship.kind === relationshipKind)
      .map((relationship) => `${relationship.target.kind}:${relationship.target.id}`)
      .sort() ?? []
  );
}

export function compileStarterDerivedCache(fileName: string) {
  const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
  const moduleSheet = readStarterTemplate(fileName);
  const className = (moduleSheet.identity as Record<string, unknown>).className;
  const compiled = dnd5eSrdV1Provider.compile({
    characterId: fileName,
    sheetVersion: 1,
    moduleSheet,
    config: defined(system.advancementDerivedActorState, 'advancementDerivedActorState').config,
    lookup: {
      resolveTrackRef: () => ({
        kind: 'class',
        id: className === 'Cleric' ? 'cleric' : 'fighter'
      }),
      resolveNumericScale: ({ scaleId, rank }) =>
        scaleId === 'proficiency_bonus' && rank >= 1 && rank <= 3 ? 2 : 0,
      resolveGrantedAccess: () => []
    }
  });

  return {
    moduleSheet,
    derivedCache: compiled.derivedCacheView
  };
}

export function pointerTerms(
  profile: NonNullable<ReturnType<typeof loadSystemModule>['resolution']>['profiles'][number]
) {
  switch (profile.kind) {
    case 'check':
    case 'save':
      return [...profile.modifier.terms, ...(profile.passive?.terms ?? [])];
    case 'attack':
      return [
        ...profile.modifier.terms,
        {
          label: profile.target.label,
          source: profile.target.source,
          scope: profile.target.scope,
          path: profile.target.path,
          default: profile.target.default
        }
      ];
    case 'contest':
      return [
        ...profile.actorModifier.terms,
        ...profile.opponentModifier.terms,
        ...(profile.actorPassive?.terms ?? []),
        ...(profile.opponentPassive?.terms ?? [])
      ];
  }
}

export function createMemoryResourceRepo() {
  const rows = new Map<string, RuntimeSubjectResourceStateRow>();

  function key(subject: RuntimeSubjectRef, resourceId: string) {
    return `${subject.kind}:${subject.id}:${resourceId}`;
  }

  return {
    get(subject: RuntimeSubjectRef, resourceId: string) {
      return rows.get(key(subject, resourceId)) ?? null;
    },
    upsert(row: {
      subject: RuntimeSubjectRef;
      resourceId: string;
      currentValue: number;
      maxValue: number;
      visibility: RuntimeSubjectResourceStateRow['visibility'];
    }) {
      rows.set(key(row.subject, row.resourceId), {
        ...row,
        createdAt: '1970-01-01T00:00:00.000Z',
        updatedAt: '1970-01-01T00:00:00.000Z'
      });
    },
    listBySubject(subject: RuntimeSubjectRef) {
      return [...rows.values()].filter(
        (row) => row.subject.kind === subject.kind && row.subject.id === subject.id
      );
    }
  };
}
