import { CommandBus, CqrsModule, EventBus, type IEvent, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import {
  createDatabase,
  runMigrations,
  TransactionRunner,
  type GameDb
} from '@storywarden/core/database';
import { drizzleDatabaseOn, transactionRunnerOn } from '@storywarden/core/testing';
import { EventLogRepository, ExplanationRepository } from '@storywarden/audit';
import {
  DrizzleEventLogRepository,
  DrizzleExplanationRepository,
  DrizzleTurnRepository
} from '@storywarden/audit/testing';
import { CampaignRepository } from '@storywarden/campaigns';
import {
  DrizzleCampaignRepository,
  DrizzleSessionRepository
} from '@storywarden/campaigns/testing';
import { CharacterScope } from '@storywarden/characters';
import { DrizzleCharacterRepository } from '@storywarden/characters/testing';
import { AdvanceNarrativeThreadHandler } from '../application/commands/advance-narrative-thread.handler';
import { DiscardNarrativeInfluencesHandler } from '../application/commands/discard-narrative-influences.handler';
import { DrainNarrativeInfluencesHandler } from '../application/commands/drain-narrative-influences.handler';
import { FinalizeNarrativeInfluencesHandler } from '../application/commands/finalize-narrative-influences.handler';
import { PromoteNarrativeStateHandler } from '../application/commands/promote-narrative-state.handler';
import { RecordNarrativeConsequenceHandler } from '../application/commands/record-narrative-consequence.handler';
import { RecordNarrativeInfluenceHandler } from '../application/commands/record-narrative-influence.handler';
import { RegisterNarrativeRefHandler } from '../application/commands/register-narrative-ref.handler';
import { ResolveNarrativeStateHandler } from '../application/commands/resolve-narrative-state.handler';
import { UpsertRelationshipStateHandler } from '../application/commands/upsert-relationship-state.handler';
import { NarrativeInfluenceService } from '../application/narrative-influence.service';
import { NarrativeKindCatalogs } from '../application/narrative-kind-catalogs';
import { NarrativeRefResolver } from '../application/narrative-ref-resolver';
import { NarrativeStateStore } from '../application/narrative-state-store';
import { NarrativeConsequenceRepository } from '../application/ports/narrative-consequence.repository';
import { NarrativeRefRepository } from '../application/ports/narrative-ref.repository';
import { NarrativeSystemSource } from '../application/ports/narrative-system-source.port';
import { NarrativeThreadRepository } from '../application/ports/narrative-thread.repository';
import { PendingNarrativeInfluenceRepository } from '../application/ports/pending-narrative-influence.repository';
import { RelationshipStateRepository } from '../application/ports/relationship-state.repository';
import { GetNarrativeContextHandler } from '../application/queries/get-narrative-context.handler';
import { ListNarrativeStateHandler } from '../application/queries/list-narrative-state.handler';
import type { NarrativeDefinitionsDocument } from '../domain/narrative.types';
import { DrizzleNarrativeConsequenceRepository } from '../infrastructure/persistence/drizzle-narrative-consequence.repository';
import { DrizzleNarrativeRefRepository } from '../infrastructure/persistence/drizzle-narrative-ref.repository';
import { DrizzleNarrativeThreadRepository } from '../infrastructure/persistence/drizzle-narrative-thread.repository';
import { DrizzlePendingNarrativeInfluenceRepository } from '../infrastructure/persistence/drizzle-pending-narrative-influence.repository';
import { DrizzleRelationshipStateRepository } from '../infrastructure/persistence/drizzle-relationship-state.repository';
import { NarrativeInfluenceTools } from '../presenters/mcp/narrative-influence.tools';
import { NarrativeStateTools } from '../presenters/mcp/narrative-state.tools';
import { StaticNarrativeSystemSource } from './narrative-systems';

/**
 * The narrative definitions the tool specs use: `trust` relationships (npc ↔ npc, integer
 * values), `favor_owed` consequences (npc → campaign, with a `clue` detail) and `unresolved_debt`
 * threads (npc → location).
 */
export function toolSpecDefinitions(): NarrativeDefinitionsDocument {
  return {
    relationshipKinds: [
      {
        id: 'trust',
        sourceKinds: ['npc'],
        targetKinds: ['npc'],
        directional: false,
        valueMode: 'integer',
        defaultVisibility: 'public',
        allowVisibilityOverride: false
      }
    ],
    consequenceKinds: [
      {
        id: 'favor_owed',
        subjectKinds: ['npc'],
        targetKinds: ['campaign'],
        scopes: ['campaign'],
        detailSchema: 'favor_owed',
        defaultVisibility: 'owner_audit',
        allowedVisibilityOverrides: ['gm_hidden', 'reveal_later']
      }
    ],
    detailSchemas: {
      favor_owed: {
        type: 'object',
        required: ['clue'],
        additionalProperties: false,
        properties: { clue: { type: 'string', minLength: 1 } }
      }
    },
    threadKinds: [
      {
        id: 'unresolved_debt',
        subjectKinds: ['npc'],
        targetKinds: ['location'],
        defaultVisibility: 'public',
        allowVisibilityOverride: true
      }
    ]
  };
}

const openModules: TestingModule[] = [];
const openDatabases: GameDb[] = [];

/** The rows a fixture seeds: one campaign, one of its sessions, and one started turn. */
function seedSessionRows(db: GameDb) {
  const drizzle = drizzleDatabaseOn(db);
  const campaigns = new DrizzleCampaignRepository(drizzle);
  const turns = new DrizzleTurnRepository(drizzle);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = new DrizzleSessionRepository(drizzle).create({
    campaignId,
    title: 'Session 1'
  });
  const turn = turns.start({ sessionId, policyVersionId: 1 });

  return { drizzle, campaigns, turns, campaignId, sessionId, turn };
}

/**
 * Narrative state over a real in-memory database, with the narrative handlers on the buses of
 * `CqrsModule`, for a campaign pinned to a module with `definitions` (none: every kind passes).
 * The campaign has one session, whose turn is one started turn. The module is initialized, so the
 * buses know the handlers; `closeNarrative` closes it.
 */
export async function openNarrative(definitions?: NarrativeDefinitionsDocument) {
  const db = createDatabase(':memory:');
  openDatabases.push(db);
  runMigrations(db);

  const { drizzle, campaigns, turns, campaignId, sessionId, turn } = seedSessionRows(db);
  const characters = new DrizzleCharacterRepository(drizzle);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const explanations = new DrizzleExplanationRepository(drizzle);
  const narrativeRefs = new DrizzleNarrativeRefRepository(drizzle);
  const relationships = new DrizzleRelationshipStateRepository(drizzle);
  const consequences = new DrizzleNarrativeConsequenceRepository(drizzle);
  const threads = new DrizzleNarrativeThreadRepository(drizzle);
  const pendingNarrativeInfluences = new DrizzlePendingNarrativeInfluenceRepository(drizzle);
  const moduleRef = await Test.createTestingModule({
    imports: [CqrsModule.forRoot()],
    providers: [
      NarrativeRefResolver,
      NarrativeKindCatalogs,
      NarrativeStateStore,
      NarrativeInfluenceService,
      RegisterNarrativeRefHandler,
      UpsertRelationshipStateHandler,
      RecordNarrativeConsequenceHandler,
      AdvanceNarrativeThreadHandler,
      PromoteNarrativeStateHandler,
      ResolveNarrativeStateHandler,
      RecordNarrativeInfluenceHandler,
      FinalizeNarrativeInfluencesHandler,
      DrainNarrativeInfluencesHandler,
      DiscardNarrativeInfluencesHandler,
      ListNarrativeStateHandler,
      GetNarrativeContextHandler,
      NarrativeStateTools,
      NarrativeInfluenceTools,
      { provide: CampaignRepository, useValue: campaigns },
      { provide: CharacterScope, useValue: new CharacterScope(characters) },
      { provide: EventLogRepository, useValue: eventLog },
      { provide: ExplanationRepository, useValue: explanations },
      { provide: NarrativeRefRepository, useValue: narrativeRefs },
      { provide: RelationshipStateRepository, useValue: relationships },
      { provide: NarrativeConsequenceRepository, useValue: consequences },
      { provide: NarrativeThreadRepository, useValue: threads },
      { provide: PendingNarrativeInfluenceRepository, useValue: pendingNarrativeInfluences },
      { provide: TransactionRunner, useValue: transactionRunnerOn(db) },
      { provide: NarrativeSystemSource, useValue: new StaticNarrativeSystemSource(definitions) }
    ]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();

  const published: IEvent[] = [];
  moduleRef.get(EventBus).subscribe((event) => {
    published.push(event);
  });

  const campaign: CampaignContext = {
    campaignId,
    system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
  };
  const session: SessionContext = {
    ...campaign,
    sessionId,
    turn: { turnId: turn.id, policyVersionId: turn.policyVersionId }
  };

  return {
    moduleRef,
    commandBus: moduleRef.get(CommandBus),
    queryBus: moduleRef.get(QueryBus),
    /** Every event the handlers published, in order. */
    published,
    db,
    drizzle,
    campaign,
    campaignId,
    session,
    sessionId,
    turn,
    turns,
    campaigns,
    characters,
    eventLog,
    explanations,
    narrativeRefs,
    relationships,
    consequences,
    threads,
    pendingNarrativeInfluences,
    stateTools: moduleRef.get(NarrativeStateTools),
    influenceTools: moduleRef.get(NarrativeInfluenceTools)
  };
}

/** The narrative context of a spec, as `openNarrative` opens it. */
export type NarrativeFixture = Awaited<ReturnType<typeof openNarrative>>;

/**
 * Closes every testing module `openNarrative` opened, and their databases; specs call it after
 * each test.
 */
export async function closeNarrative(): Promise<void> {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));

  for (const db of openDatabases.splice(0)) {
    db.close();
  }
}
