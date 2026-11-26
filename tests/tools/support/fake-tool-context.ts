import type { Visibility } from '../../../src/audit/types.js';
import type { ToolContext } from '../../../src/tools/context.js';

export type FakeEvent = {
  sessionId: string;
  kind: string;
  payload: unknown;
  visibility: Visibility | undefined;
  metadata: { turnId?: string; policyVersionId?: number } | undefined;
};

const recordedEvents = new WeakMap<ToolContext, FakeEvent[]>();

function notStubbed(path: string): () => never {
  return () => {
    throw new Error(`fake ToolContext: ${path} not stubbed`);
  };
}

/**
 * A `ToolContext` whose every service method throws until a test overrides it. The event log
 * records appends so tests can read them back with `fakeEvents(ctx)`.
 */
export function createFakeToolContext(overrides: Partial<ToolContext> = {}): ToolContext {
  const events: FakeEvent[] = [];
  const ctx: ToolContext = {
    campaignId: 'campaign-1',
    sessionId: 'session-1',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    rulesPackId: 'pack-1',
    turnContextAvailable: true,
    transaction: (work) => work(),
    eventLog: {
      append(sessionId, kind, payload, visibility, metadata) {
        events.push({ sessionId, kind, payload, visibility, metadata });
        return events.length;
      }
    },
    getEventMetadata: () => undefined,
    characters: { get: notStubbed('characters.get') },
    resourceRepo: { get: notStubbed('resourceRepo.get') },
    effectRepo: { get: notStubbed('effectRepo.get') },
    resourceStateService: {
      listResources: notStubbed('resourceStateService.listResources'),
      listCharacterResources: notStubbed('resourceStateService.listCharacterResources'),
      restoreResource: notStubbed('resourceStateService.restoreResource'),
      setResourceValue: notStubbed('resourceStateService.setResourceValue'),
      spendResource: notStubbed('resourceStateService.spendResource')
    },
    effectStateService: {
      applyEffect: notStubbed('effectStateService.applyEffect'),
      evaluateEffectExpiry: notStubbed('effectStateService.evaluateEffectExpiry'),
      expireEffects: notStubbed('effectStateService.expireEffects'),
      listEffects: notStubbed('effectStateService.listEffects'),
      listCharacterEffects: notStubbed('effectStateService.listCharacterEffects'),
      removeEffect: notStubbed('effectStateService.removeEffect')
    },
    recoveryService: { applyRecovery: notStubbed('recoveryService.applyRecovery') },
    ownedRuntimeCollections: {
      getOwnedItem: notStubbed('ownedRuntimeCollections.getOwnedItem'),
      grantItem: notStubbed('ownedRuntimeCollections.grantItem'),
      setItemLocation: notStubbed('ownedRuntimeCollections.setItemLocation'),
      listOwnedItems: notStubbed('ownedRuntimeCollections.listOwnedItems'),
      preparePower: notStubbed('ownedRuntimeCollections.preparePower'),
      unpreparePower: notStubbed('ownedRuntimeCollections.unpreparePower'),
      listPowerState: notStubbed('ownedRuntimeCollections.listPowerState')
    },
    entityInstantiation: {
      instantiate: notStubbed('entityInstantiation.instantiate'),
      remove: notStubbed('entityInstantiation.remove')
    },
    refreshCharacterProjection: notStubbed('refreshCharacterProjection'),
    explanations: { create: notStubbed('explanations.create') },
    pendingNarrativeInfluences: {
      enqueue: notStubbed('pendingNarrativeInfluences.enqueue'),
      listByTurn: notStubbed('pendingNarrativeInfluences.listByTurn'),
      listFinalizableBySession: notStubbed('pendingNarrativeInfluences.listFinalizableBySession'),
      deleteByTurn: notStubbed('pendingNarrativeInfluences.deleteByTurn')
    },
    narrativeStateService: {
      registerNarrativeRef: notStubbed('narrativeStateService.registerNarrativeRef'),
      upsertRelationshipState: notStubbed('narrativeStateService.upsertRelationshipState'),
      recordNarrativeConsequence: notStubbed('narrativeStateService.recordNarrativeConsequence'),
      advanceNarrativeThread: notStubbed('narrativeStateService.advanceNarrativeThread'),
      promoteNarrativeState: notStubbed('narrativeStateService.promoteNarrativeState'),
      resolveNarrativeState: notStubbed('narrativeStateService.resolveNarrativeState'),
      listNarrativeState: notStubbed('narrativeStateService.listNarrativeState')
    },
    rules: {
      search: notStubbed('rules.search'),
      getCompendiumEntry: notStubbed('rules.getCompendiumEntry'),
      searchCompendium: notStubbed('rules.searchCompendium'),
      getRelated: notStubbed('rules.getRelated'),
      buildPlayBundle: notStubbed('rules.buildPlayBundle')
    },
    sessions: {
      getSceneState: notStubbed('sessions.getSceneState'),
      setSceneState: notStubbed('sessions.setSceneState')
    },
    checkpoints: { load: notStubbed('checkpoints.load') },
    saveCheckpoint: notStubbed('saveCheckpoint'),
    listScopedCharacterSummaries: notStubbed('listScopedCharacterSummaries'),
    characterService: {
      exportCharacter: notStubbed('characterService.exportCharacter'),
      reloadCharacter: notStubbed('characterService.reloadCharacter')
    },
    cadenceService: {
      getCadenceState: notStubbed('cadenceService.getCadenceState'),
      execute: notStubbed('cadenceService.execute')
    },
    resolutionService: {
      resolveCheck: notStubbed('resolutionService.resolveCheck'),
      resolveSave: notStubbed('resolutionService.resolveSave'),
      resolveAttack: notStubbed('resolutionService.resolveAttack'),
      resolveContest: notStubbed('resolutionService.resolveContest')
    },
    ...overrides
  };

  recordedEvents.set(ctx, events);

  return ctx;
}

/** The events appended through the default fake event log of `ctx`. */
export function fakeEvents(ctx: ToolContext): FakeEvent[] {
  const events = recordedEvents.get(ctx);

  if (!events) {
    throw new Error('fakeEvents: context was not created by createFakeToolContext');
  }

  return events;
}
