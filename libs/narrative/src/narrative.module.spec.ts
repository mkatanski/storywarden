import { Injectable } from '@nestjs/common';
import { CommandBus, CqrsModule, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import * as z from 'zod';
import { expect } from '@storywarden/shared/testing';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { createToolRegistry } from '@storywarden/core/mcp';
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
import { RegisterNarrativeRefCommand } from './application/commands/register-narrative-ref.command';
import { NarrativeInfluenceService } from './application/narrative-influence.service';
import { NarrativeConsequenceRepository } from './application/ports/narrative-consequence.repository';
import { NarrativeRefRepository } from './application/ports/narrative-ref.repository';
import { NarrativeThreadRepository } from './application/ports/narrative-thread.repository';
import { PendingNarrativeInfluenceRepository } from './application/ports/pending-narrative-influence.repository';
import { RelationshipStateRepository } from './application/ports/relationship-state.repository';
import { GetNarrativeContextQuery } from './application/queries/get-narrative-context.query';
import { DrizzleNarrativeConsequenceRepository } from './infrastructure/persistence/drizzle-narrative-consequence.repository';
import { DrizzleNarrativeRefRepository } from './infrastructure/persistence/drizzle-narrative-ref.repository';
import { DrizzleNarrativeThreadRepository } from './infrastructure/persistence/drizzle-narrative-thread.repository';
import { DrizzlePendingNarrativeInfluenceRepository } from './infrastructure/persistence/drizzle-pending-narrative-influence.repository';
import { DrizzleRelationshipStateRepository } from './infrastructure/persistence/drizzle-relationship-state.repository';
import { NarrativeInfluenceTools } from './presenters/mcp/narrative-influence.tools';
import { NarrativeStateTools } from './presenters/mcp/narrative-state.tools';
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
    readonly narrativeInfluence: NarrativeInfluenceService,
    readonly narrativeStateTools: NarrativeStateTools,
    readonly narrativeInfluenceTools: NarrativeInfluenceTools
  ) {}
}

/** Combat implements the port that `CharactersModule` injects; nothing here is in combat. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

const idSchema = z.object({ id: z.string() });

const openModules: TestingModule[] = [];

async function compileNarrativeModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      // The buses the narrative handlers, and those of the imported `CampaignsModule` and
      // `CharactersModule`, register on, as `PlayModule` imports them; the rules tools of the
      // imported `RulesModule` inject them.
      CqrsModule.forRoot(),
      DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
      CharactersPortsModule.forSpec({
        systems: new StaticCharactersSystemSource(charactersSystem()),
        advancementProviders: new StaticAdvancementProviders(),
        rulesLookups: new StaticCharacterRulesLookups(),
        combatantRemoval: new NoCombatants()
      }),
      // The rules tools of `CharactersModule`'s `RulesModule` read each pinned module's rules pack.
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
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('NarrativeModule', () => {
  it('exports each repository port, bound to its Drizzle adapter, the influence service and its tools', async () => {
    const consumer = (await compileNarrativeModule()).get(NarrativeConsumer);

    expect(consumer.narrativeRefs).toBeInstanceOf(DrizzleNarrativeRefRepository);
    expect(consumer.relationships).toBeInstanceOf(DrizzleRelationshipStateRepository);
    expect(consumer.consequences).toBeInstanceOf(DrizzleNarrativeConsequenceRepository);
    expect(consumer.threads).toBeInstanceOf(DrizzleNarrativeThreadRepository);
    expect(consumer.pendingInfluences).toBeInstanceOf(DrizzlePendingNarrativeInfluenceRepository);
    expect(consumer.narrativeInfluence).toBeInstanceOf(NarrativeInfluenceService);
    expect(consumer.narrativeStateTools).toBeInstanceOf(NarrativeStateTools);
    expect(consumer.narrativeInfluenceTools).toBeInstanceOf(NarrativeInfluenceTools);
  });

  it("plays one campaign's narrative state, context and influence through the buses, the influence service and the tools", async () => {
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

    const commandBus = moduleRef.get(CommandBus);
    const tools = createToolRegistry(
      [consumer.narrativeStateTools, consumer.narrativeInfluenceTools],
      { turnContextAvailable: true }
    ).forSession({ ...session, turn: { turnId: turn.id, policyVersionId: 1 } });

    for (const refId of ['seer', 'oracle']) {
      await commandBus.execute(
        new RegisterNarrativeRefCommand(session, { refKind: 'npc', refId, displayName: refId })
      );
    }
    const relationship = idSchema.parse(
      await tools.execute('upsert_relationship_state', {
        kind: 'trust',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: 'The seer trusts the oracle.'
      })
    );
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

    await expect(
      tools.execute('upsert_relationship_state', {
        kind: 'rivalry',
        source: { kind: 'npc', id: 'seer' },
        target: { kind: 'npc', id: 'oracle' },
        summary: 'Unknown kind.'
      })
    ).rejects.toThrow('Unknown relationship kind: rivalry');
    expect(
      (
        await moduleRef.get(QueryBus).execute(
          new GetNarrativeContextQuery(campaign, {
            sceneRefIds: { npcIds: ['seer'], locationId: null },
            partyCharacterIds: [],
            perCategoryLimit: 3
          })
        )
      ).relationships
    ).toEqual([expect.objectContaining({ id: relationship.id })]);
    expect(
      consumer.narrativeInfluence.finalizePending(session, {
        turnId: turn.id,
        policyVersionId: 1,
        outcomeEventId
      })
    ).toEqual([expect.objectContaining({ explanationRef: 'influence-1', outcomeEventId })]);
    expect(consumer.pendingInfluences.listByTurn(turn.id)).toEqual([]);

    await expect(tools.execute('list_narrative_state', {})).resolves.toMatchObject({
      relationships: [expect.objectContaining({ id: relationship.id })]
    });
    await expect(
      tools.execute('record_narrative_influence', {
        stateIds: [relationship.id],
        outcomeEventId,
        summary: 'The trust steadies the party.'
      })
    ).resolves.toMatchObject({
      decisionKind: 'narrative_influence',
      outcomeEventId,
      stateIds: [relationship.id]
    });
  });
});
