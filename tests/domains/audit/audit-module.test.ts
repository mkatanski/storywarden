import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { AuditModule } from '#domains/audit/index.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';

describe('AuditModule', () => {
  it('exports an event log, turns and explanations over one database', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const audit = new AuditModule(db);
    const campaignId = new SqliteCampaignRepository(db).create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = new SqliteSessionRepository(db).create({ campaignId, title: 'Session 1' });

    const turn = audit.turns.start({ sessionId, policyVersionId: 1 });
    const eventId = audit.eventLog.append(sessionId, 'dc_assigned', { dc: 15 }, 'owner_audit', {
      turnId: turn.id
    });
    audit.explanations.create({
      explanationRef: 'exp-1',
      eventId,
      turnId: turn.id,
      policyVersionId: 1,
      stateIds: [],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden.'
    });

    expect(audit.eventLog.listOwnerAudit(sessionId)).toEqual([
      expect.objectContaining({ eventId, turnId: turn.id, policyVersionId: 1 })
    ]);
    expect(audit.explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({ explanationRef: 'exp-1', eventId, turnId: turn.id })
    ]);
  });
});
