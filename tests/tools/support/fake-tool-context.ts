import type { ScopeCoordinates, StoredRuntimeCharacter } from '#domains/actors/index.js';
import type { EventLog } from '#domains/audit/index.js';
import type { Visibility } from '#shared/visibility.js';
import type { ToolContext } from '#tools/context.js';

export type FakeEvent = {
  sessionId: string;
  kind: string;
  payload: unknown;
  visibility: Visibility | undefined;
  metadata: { turnId?: string; policyVersionId?: number } | undefined;
};

/** An event log that keeps its appends in `events`, so tests can read them back. */
export type FakeEventLog = Pick<EventLog, 'append'> & { readonly events: FakeEvent[] };

const recordedEvents = new WeakMap<object, FakeEvent[]>();

/** A fake event log; `fakeEvents` reads it back from any context that uses it. */
export function createFakeEventLog(): FakeEventLog {
  const events: FakeEvent[] = [];
  const eventLog: FakeEventLog = {
    events,
    append(sessionId, kind, payload, visibility, metadata) {
      events.push({ sessionId, kind, payload, visibility, metadata });
      return events.length;
    }
  };

  recordedEvents.set(eventLog, events);

  return eventLog;
}

function notStubbed(path: string): () => never {
  return () => {
    throw new Error(`fake ToolContext: ${path} not stubbed`);
  };
}

/**
 * A `ToolContext` whose every service method throws until a test overrides it. The default event
 * log is a fake one, so tests can read appends back with `fakeEvents(ctx)`.
 */
export function createFakeToolContext(overrides: Partial<ToolContext> = {}): ToolContext {
  return {
    campaignId: 'campaign-1',
    sessionId: 'session-1',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    rulesPackId: 'pack-1',
    turnContextAvailable: true,
    transaction: (work) => work(),
    eventLog: createFakeEventLog(),
    getEventMetadata: () => undefined,
    characters: { get: notStubbed('characters.get') },
    effectRepo: { get: notStubbed('effectRepo.get') },
    resourceStateService: {
      listResources: notStubbed('resourceStateService.listResources'),
      restoreResource: notStubbed('resourceStateService.restoreResource'),
      setResourceValue: notStubbed('resourceStateService.setResourceValue'),
      spendResource: notStubbed('resourceStateService.spendResource')
    },
    effectStateService: {
      applyEffect: notStubbed('effectStateService.applyEffect'),
      evaluateEffectExpiry: notStubbed('effectStateService.evaluateEffectExpiry'),
      expireEffects: notStubbed('effectStateService.expireEffects'),
      listEffects: notStubbed('effectStateService.listEffects'),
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
    reconciliationRecorder: { record: notStubbed('reconciliationRecorder.record') },
    pendingNarrativeInfluences: { enqueue: notStubbed('pendingNarrativeInfluences.enqueue') },
    narrativeInfluenceService: { persist: notStubbed('narrativeInfluenceService.persist') },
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
}

/**
 * A stored character for fakes of `characters.get`, which return what `CharacterRepository.get`
 * returns. Only the id and the scope coordinates vary; the sheets are empty.
 */
export function fakeStoredCharacter(
  character: ScopeCoordinates & { id: string }
): StoredRuntimeCharacter {
  return {
    ...character,
    kind: 'player',
    sheetVersion: 1,
    sourceLibraryId: undefined,
    moduleSheetJson: '{}',
    derivedCacheJson: '{}',
    moduleSheet: {},
    derivedCache: {}
  };
}

/** The events appended to `ctx`'s event log, which must be a `createFakeEventLog` one. */
export function fakeEvents(ctx: Pick<ToolContext, 'eventLog'>): FakeEvent[] {
  const events = recordedEvents.get(ctx.eventLog);

  if (!events) {
    throw new Error('fakeEvents: the event log was not created by createFakeEventLog');
  }

  return events;
}
