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

const openModules: TestingModule[] = [];

async function compileAuditModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
      AuditModule
    ]
  }).compile();
  openModules.push(moduleRef);
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('AuditModule', () => {
  it('binds each repository port to its SQLite adapter', async () => {
    const moduleRef = await compileAuditModule();

    expect(moduleRef.get<EventLogRepository>(EventLogRepository)).toBeInstanceOf(
      SqliteEventLogRepository
    );
    expect(moduleRef.get<TurnRepository>(TurnRepository)).toBeInstanceOf(SqliteTurnRepository);
    expect(moduleRef.get<ExplanationRepository>(ExplanationRepository)).toBeInstanceOf(
      SqliteExplanationRepository
    );
  });

  it('exports an event log, turns and explanations over one database', async () => {
    const moduleRef = await compileAuditModule();
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const eventLog = moduleRef.get<EventLogRepository>(EventLogRepository);
    const turns = moduleRef.get<TurnRepository>(TurnRepository);
    const explanations = moduleRef.get<ExplanationRepository>(ExplanationRepository);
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
