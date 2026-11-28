import { Injectable } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { CombatantRemoval } from '@storywarden/characters';
import {
  CharactersPortsModule,
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import { NarrativeModule } from './narrative.module';
import { NarrativeContextService } from './application/narrative-context.service';
import { NarrativeInfluenceService } from './application/narrative-influence.service';
import { NarrativeStateService } from './application/narrative-state.service';
import { NarrativeConsequenceRepository } from './application/ports/narrative-consequence.repository';
import { NarrativeRefRepository } from './application/ports/narrative-ref.repository';
import { NarrativeThreadRepository } from './application/ports/narrative-thread.repository';
import { PendingNarrativeInfluenceRepository } from './application/ports/pending-narrative-influence.repository';
import { RelationshipStateRepository } from './application/ports/relationship-state.repository';
import { SqliteNarrativeConsequenceRepository } from './infrastructure/persistence/sqlite-narrative-consequence.repository';
import { SqliteNarrativeRefRepository } from './infrastructure/persistence/sqlite-narrative-ref.repository';
import { SqliteNarrativeThreadRepository } from './infrastructure/persistence/sqlite-narrative-thread.repository';
import { SqlitePendingNarrativeInfluenceRepository } from './infrastructure/persistence/sqlite-pending-narrative-influence.repository';
import { SqliteRelationshipStateRepository } from './infrastructure/persistence/sqlite-relationship-state.repository';
import { NarrativePortsModule, StaticNarrativeSystemSource } from './testing/narrative-systems';

/**
 * A provider outside `NarrativeModule` that injects every provider the module exports.
 * `moduleRef.get` finds a provider the module does not export too, so only an importer proves the
 * exports: a missing one fails the compile with "Nest can't resolve dependencies".
 */
@Injectable()
class NarrativeConsumer {
  constructor(
    readonly narrativeRefs: NarrativeRefRepository,
    readonly relationships: RelationshipStateRepository,
    readonly consequences: NarrativeConsequenceRepository,
    readonly threads: NarrativeThreadRepository,
    readonly pendingInfluences: PendingNarrativeInfluenceRepository,
    readonly narrativeState: NarrativeStateService,
    readonly narrativeContext: NarrativeContextService,
    readonly narrativeInfluence: NarrativeInfluenceService
  ) {}
}

/** Combat implements the port that `CharactersModule` injects; nothing here is in combat. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

const openModules: TestingModule[] = [];

async function compileNarrativeModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
      CharactersPortsModule.forSpec({
        systems: new StaticCharactersSystemSource(charactersSystem()),
        advancementProviders: new StaticAdvancementProviders(),
        rulesLookups: new StaticCharacterRulesLookups(),
        combatantRemoval: new NoCombatants()
      }),
      // `trust` relates two NPCs; any other relationship kind is unknown.
      NarrativePortsModule.forSpec(
        new StaticNarrativeSystemSource({
          relationshipKinds: [
            {
              id: 'trust',
              sourceKinds: ['npc'],
              targetKinds: ['npc'],
              directional: false,
              valueMode: 'integer',
              defaultVisibility: 'public'
            }
          ],
          consequenceKinds: [],
          detailSchemas: {},
          threadKinds: []
        })
      ),
      NarrativeModule
    ],
    providers: [NarrativeConsumer]
  }).compile();
  openModules.push(moduleRef);
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('NarrativeModule', () => {
  it('exports each repository port, bound to its SQLite adapter, and its services', async () => {
    const consumer = (await compileNarrativeModule()).get(NarrativeConsumer);

    expect(consumer.narrativeRefs).toBeInstanceOf(SqliteNarrativeRefRepository);
    expect(consumer.relationships).toBeInstanceOf(SqliteRelationshipStateRepository);
    expect(consumer.consequences).toBeInstanceOf(SqliteNarrativeConsequenceRepository);
    expect(consumer.threads).toBeInstanceOf(SqliteNarrativeThreadRepository);
    expect(consumer.pendingInfluences).toBeInstanceOf(SqlitePendingNarrativeInfluenceRepository);
    expect(consumer.narrativeState).toBeInstanceOf(NarrativeStateService);
    expect(consumer.narrativeContext).toBeInstanceOf(NarrativeContextService);
    expect(consumer.narrativeInfluence).toBeInstanceOf(NarrativeInfluenceService);
  });

  it("plays one campaign's narrative state, context and influence through the exported services", async () => {
    const moduleRef = await compileNarrativeModule();
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const consumer = moduleRef.get(NarrativeConsumer);
    const campaign: CampaignContext = {
      campaignId: seedCampaign(db),
      system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
    };
    const sessionId = seedSession(db, { campaignId: campaign.campaignId });
    const turn = moduleRef
      .get<TurnRepository>(TurnRepository)
      .start({ sessionId, policyVersionId: 1 });
    const session: SessionContext = { ...campaign, sessionId };
    const eventLog = moduleRef.get<EventLogRepository>(EventLogRepository);

    for (const refId of ['seer', 'oracle']) {
      consumer.narrativeState.registerNarrativeRef(campaign, {
        refKind: 'npc',
        refId,
        displayName: refId
      });
    }
    const relationship = consumer.narrativeState.upsertRelationshipState(campaign, {
      kind: 'trust',
      source: { kind: 'npc', id: 'seer' },
      target: { kind: 'npc', id: 'oracle' },
      summary: 'The seer trusts the oracle.'
    });
    consumer.pendingInfluences.enqueue({
      explanationRef: 'influence-1',
      turnId: turn.id,
      policyVersionId: 1,
      stateIds: [relationship.id],
      visibility: 'public',
      summary: 'The omen redirects the party.'
    });
    const outcomeEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'Onward.' },
      'public',
      {
        turnId: turn.id,
        policyVersionId: 1
      }
    );

    expect(() =>
      consumer.narrativeState.upsertRelationshipState(campaign, {
        kind: 'rivalry',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: 'Unknown kind.'
      })
    ).toThrow('Unknown relationship kind: rivalry');
    expect(
      consumer.narrativeContext.buildNarrativeContext(campaign, {
        sceneRefIds: { npcIds: ['seer'], locationId: null },
        partyCharacterIds: [],
        perCategoryLimit: 3
      }).relationships
    ).toEqual([expect.objectContaining({ id: relationship.id })]);
    expect(
      consumer.narrativeInfluence.finalizePending(session, {
        turnId: turn.id,
        policyVersionId: 1,
        outcomeEventId
      })
    ).toEqual([expect.objectContaining({ explanationRef: 'influence-1', outcomeEventId })]);
    expect(consumer.pendingInfluences.listByTurn(turn.id)).toEqual([]);
  });
});
