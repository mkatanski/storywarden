import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  createAdvancementLookup,
  type AdvancementDerivedStateLookup,
  type DerivedRuntimeCollectionsView
} from '@storywarden/characters';
import { loadSystemModule } from '../infrastructure/system-module.loader';
import { defined } from '@storywarden/shared/testing';
import { builtInAdvancementProviders } from './providers';

// Shared fixtures for the srd5e-basic module tests: module paths, starter templates, the
// provider's lookup over the module's compendium, derived-cache compilation, and compendium reads.
export const moduleUrl = new URL('../../../../systems/srd5e-basic/1.0.0/', import.meta.url);
export const promptsRoot = fileURLToPath(
  new URL('../../../../systems/srd5e-basic/1.0.0/prompts', import.meta.url)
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

let loaded: ReturnType<typeof loadSystemModule> | undefined;

/** `srd5e-basic` as the registry loads it, read from disk once per spec file. */
function srd5eBasicModule() {
  loaded ??= loadSystemModule(moduleUrl, builtInAdvancementProviders);

  return loaded;
}

/**
 * The lookup the `srd5e_v1` provider builds from `srd5e-basic`'s compendium, as the runtime's
 * rules lookups serve it to the derived-state service.
 */
export function srd5eBasicLookup(): AdvancementDerivedStateLookup {
  return defined(
    createAdvancementLookup(srd5eBasicModule(), builtInAdvancementProviders),
    'srd5e-basic advancement lookup'
  );
}

/** Compiles `moduleSheet` with the `srd5e_v1` provider and `srd5e-basic`'s compendium. */
export function compileSrd5eBasicSheet(
  moduleSheet: Record<string, unknown>,
  runtimeCollections?: DerivedRuntimeCollectionsView
) {
  const system = srd5eBasicModule();

  return defined(builtInAdvancementProviders.srd5e_v1, 'srd5e_v1 provider').compile({
    characterId: 'pc_1',
    sheetVersion: 1,
    moduleSheet,
    runtimeCollections,
    config: defined(system.advancementDerivedActorState, 'advancementDerivedActorState').config,
    lookup: srd5eBasicLookup()
  });
}

export function compileStarterDerivedCache(fileName: string) {
  const moduleSheet = readStarterTemplate(fileName);

  return {
    moduleSheet,
    derivedCache: compileSrd5eBasicSheet(moduleSheet).derivedCacheView
  };
}

/**
 * The derived cache the `srd5e_v1` provider computes, with `srd5e-basic`'s compendium, for an
 * encounter entity instantiated from the module's creature record `id`, whose data is the entity's
 * module state.
 */
export function creatureDerivedCache(id: string) {
  const encounterEntityDerivedCache = defined(
    builtInAdvancementProviders.srd5e_v1?.encounterEntityDerivedCache,
    'srd5e_v1 encounter entity derived cache'
  );

  return encounterEntityDerivedCache({
    blueprintRef: { kind: 'creature', id },
    moduleState: defined(recordData('creature', id), `creature ${id}`),
    lookup: srd5eBasicLookup()
  });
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
