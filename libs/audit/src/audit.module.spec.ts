import { Injectable } from '@nestjs/common';
import { CommandBus, CqrsModule, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { AuditModule } from './audit.module';
import { EventLogRepository } from './application/ports/event-log.repository';
import { ExplanationRepository } from './application/ports/explanation.repository';
import { TurnRepository } from './application/ports/turn.repository';
import { CompleteTurnCommand } from './application/commands/complete-turn.command';
import { StartTurnCommand } from './application/commands/start-turn.command';
import { GetOwnerAuditQuery } from './application/queries/get-owner-audit.query';
import { GetTurnExplanationQuery } from './application/queries/get-turn-explanation.query';
import { DrizzleEventLogRepository } from './infrastructure/persistence/drizzle-event-log.repository';
import { DrizzleExplanationRepository } from './infrastructure/persistence/drizzle-explanation.repository';
import { DrizzleTurnRepository } from './infrastructure/persistence/drizzle-turn.repository';

/**
 * A provider outside `AuditModule` that injects every port the module exports. `moduleRef.get`
 * finds a provider the module does not export too, so only an importer proves the exports: a
 * missing one fails the compile with "Nest can't resolve dependencies".
 */
@Injectable()
class AuditConsumer {
  constructor(
    readonly eventLog: EventLogRepository,
    readonly explanations: ExplanationRepository
  ) {}
}

const openModules: TestingModule[] = [];

async function compileAuditModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
      // The root module's buses, on which the module's handlers register.
      CqrsModule.forRoot(),
      AuditModule
    ],
    providers: [AuditConsumer]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();
  return moduleRef;
}

/** A campaign and a session of it, on the module's database. */
function seedSessionOn(moduleRef: TestingModule) {
  const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });

  return {
    campaignId,
    system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
    sessionId: seedSession(db, { campaignId, title: 'Session 1' })
  };
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('AuditModule', () => {
  it('exports the event log and explanation ports, bound to their Drizzle adapters', async () => {
    const moduleRef = await compileAuditModule();
    const { eventLog, explanations } = moduleRef.get(AuditConsumer);

    expect(eventLog).toBeInstanceOf(DrizzleEventLogRepository);
    expect(explanations).toBeInstanceOf(DrizzleExplanationRepository);
    expect(moduleRef.get<TurnRepository>(TurnRepository)).toBeInstanceOf(DrizzleTurnRepository);
  });

  it('exports an event log and explanations over the database its turns live in', async () => {
    const moduleRef = await compileAuditModule();
    const { sessionId } = seedSessionOn(moduleRef);
    const { eventLog, explanations } = moduleRef.get(AuditConsumer);

    const turn = moduleRef.get<TurnRepository>(TurnRepository).start({
      sessionId,
      policyVersionId: 1
    });
    const eventId = eventLog.append(
      sessionId,
      'dc_assigned',
      { dc: 15 },
      { visibility: 'owner_audit', turn: { turnId: turn.id, policyVersionId: 1 } }
    );
    explanations.create({
      explanationRef: 'exp-1',
      eventId,
      turnId: turn.id,
      policyVersionId: 1,
      stateIds: [],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden.'
    });

    expect(eventLog.listOwnerAudit(sessionId)).toEqual([
      expect.objectContaining({ eventId, turnId: turn.id, policyVersionId: 1 })
    ]);
    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({ explanationRef: 'exp-1', eventId, turnId: turn.id })
    ]);
  });

  it('registers the turn commands and the audit queries, which play a turn and explain it', async () => {
    const moduleRef = await compileAuditModule();
    const session = seedSessionOn(moduleRef);
    const commandBus = moduleRef.get(CommandBus);
    const queryBus = moduleRef.get(QueryBus);
    const { eventLog } = moduleRef.get(AuditConsumer);

    const turn = await commandBus.execute(new StartTurnCommand(session, 1));
    const metadata = { turnId: turn.id, policyVersionId: 1 };
    const playerInputEventId = eventLog.append(
      session.sessionId,
      'player_input',
      { text: 'I listen.' },
      { visibility: 'public', turn: metadata }
    );
    const hiddenEventId = eventLog.append(
      session.sessionId,
      'gm_roll',
      { total: 18 },
      { visibility: 'gm_hidden', turn: metadata }
    );
    const gmResponseEventId = eventLog.append(
      session.sessionId,
      'gm_response',
      { text: 'Silence.' },
      { visibility: 'public', turn: metadata }
    );
    await commandBus.execute(
      new CompleteTurnCommand(session, { id: turn.id, playerInputEventId, gmResponseEventId })
    );

    await expect(queryBus.execute(new GetOwnerAuditQuery(session))).resolves.toEqual([
      expect.objectContaining({ eventId: hiddenEventId, kind: 'gm_roll' })
    ]);
    await expect(
      queryBus.execute(new GetTurnExplanationQuery(session, 'latest', 1))
    ).resolves.toEqual({
      turnId: turn.id,
      sequence: 1,
      policyVersionId: 1,
      currentActivePolicyVersion: 1,
      playerInputEventId,
      gmResponseEventId,
      audit: [expect.objectContaining({ eventId: hiddenEventId, kind: 'gm_roll' })]
    });
  });
});
