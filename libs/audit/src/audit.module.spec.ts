import { Injectable } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { AuditModule } from './audit.module';
import { EventLogRepository } from './application/ports/event-log.repository';
import { ExplanationRepository } from './application/ports/explanation.repository';
import { TurnRepository } from './application/ports/turn.repository';
import { SqliteEventLogRepository } from './infrastructure/persistence/sqlite-event-log.repository';
import { SqliteExplanationRepository } from './infrastructure/persistence/sqlite-explanation.repository';
import { SqliteTurnRepository } from './infrastructure/persistence/sqlite-turn.repository';

/**
 * A provider outside `AuditModule` that injects every port the module exports. `moduleRef.get`
 * finds a provider the module does not export too, so only an importer proves the exports: a
 * missing one fails the compile with "Nest can't resolve dependencies".
 */
@Injectable()
class AuditConsumer {
  constructor(
    readonly eventLog: EventLogRepository,
    readonly turns: TurnRepository,
    readonly explanations: ExplanationRepository
  ) {}
}

const openModules: TestingModule[] = [];

async function compileAuditModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
      AuditModule
    ],
    providers: [AuditConsumer]
  }).compile();
  openModules.push(moduleRef);
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('AuditModule', () => {
  it('exports each repository port, bound to its SQLite adapter', async () => {
    const { eventLog, turns, explanations } = (await compileAuditModule()).get(AuditConsumer);

    expect(eventLog).toBeInstanceOf(SqliteEventLogRepository);
    expect(turns).toBeInstanceOf(SqliteTurnRepository);
    expect(explanations).toBeInstanceOf(SqliteExplanationRepository);
  });

  it('exports an event log, turns and explanations over one database', async () => {
    const moduleRef = await compileAuditModule();
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const { eventLog, turns, explanations } = moduleRef.get(AuditConsumer);
    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = seedSession(db, { campaignId, title: 'Session 1' });

    const turn = turns.start({ sessionId, policyVersionId: 1 });
    const eventId = eventLog.append(sessionId, 'dc_assigned', { dc: 15 }, 'owner_audit', {
      turnId: turn.id
    });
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
});
