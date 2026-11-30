import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  DrizzleCampaignRepository,
  DrizzlePolicyVersionRepository,
  DrizzleSessionRepository
} from '@storywarden/campaigns/testing';
import { DrizzlePendingNarrativeInfluenceRepository } from './drizzle-pending-narrative-influence.repository';
import { DrizzleTurnRepository, DrizzleEventLogRepository } from '@storywarden/audit/testing';
import { drizzleDatabaseOn } from '@storywarden/core/testing';

describe('turn, event log and pending influence repositories', () => {
  it('stores policy version metadata and turn-linked event ids', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const eventLog = new DrizzleEventLogRepository(drizzle);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);
    const turns = new DrizzleTurnRepository(drizzle);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const playerInputEventId = eventLog.append(
      sessionId,
      'player_input',
      { text: 'I push the door open.' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 1 } }
    );

    const gmResponseEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'The swollen wood gives way.' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 1 } }
    );

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId
    });

    expect(() => {
      policyVersions.activate({
        campaignId,
        version: 2,
        activatedAt: '2026-04-19T11:00:00.000Z',
        locale: 'pl'
      });
    }).toThrow(/policy version/i);

    policyVersions.upsert({
      campaignId,
      version: 2,
      status: 'draft'
    });

    policyVersions.activate({
      campaignId,
      version: 2,
      activatedAt: '2026-04-19T11:00:00.000Z',
      locale: 'pl'
    });

    expect(policyVersions.listByCampaign(campaignId)).toEqual([
      expect.objectContaining({
        campaignId,
        version: 1,
        status: 'superseded'
      }),
      expect.objectContaining({
        campaignId,
        version: 2,
        status: 'active'
      })
    ]);

    expect(turns.get(turn.id)).toEqual(
      expect.objectContaining({
        id: turn.id,
        sessionId,
        sequence: 1,
        policyVersionId: 1,
        status: 'completed',
        playerInputEventId,
        gmResponseEventId
      })
    );

    expect(eventLog.listRecent(sessionId, 10)).toEqual([
      expect.objectContaining({
        eventId: gmResponseEventId,
        turnId: turn.id,
        policyVersionId: 1
      }),
      expect.objectContaining({
        eventId: playerInputEventId,
        turnId: turn.id,
        policyVersionId: 1
      })
    ]);

    expect(campaigns.get(campaignId)).toEqual(
      expect.objectContaining({
        activePolicyVersion: 2,
        locale: 'pl'
      })
    );
  });

  it('persists pending narrative influences durably until finalization', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const turns = new DrizzleTurnRepository(drizzle);
    const events = new DrizzleEventLogRepository(drizzle);
    const pendingNarrativeInfluences = new DrizzlePendingNarrativeInfluenceRepository(drizzle);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const playerInputEventId = events.append(
      sessionId,
      'player_input',
      { text: 'I ask about the omen.' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 1 } }
    );
    const outcomeEventId = events.append(
      sessionId,
      'gm_response',
      { text: 'The omen redirects the party.' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 1 } }
    );

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId: outcomeEventId
    });

    pendingNarrativeInfluences.enqueue({
      explanationRef: 'exp-1',
      turnId: turn.id,
      policyVersionId: 1,
      stateIds: ['state-1'],
      visibility: 'public',
      summary: 'The omen redirects the party.'
    });

    expect(new DrizzlePendingNarrativeInfluenceRepository(drizzle).listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        explanationRef: 'exp-1',
        turnId: turn.id,
        policyVersionId: 1,
        stateIds: ['state-1'],
        visibility: 'public',
        decisionKind: 'narrative_influence',
        summary: 'The omen redirects the party.'
      })
    ]);

    expect(
      new DrizzlePendingNarrativeInfluenceRepository(drizzle).listFinalizableBySession(sessionId)
    ).toEqual([
      expect.objectContaining({
        explanationRef: 'exp-1',
        turnId: turn.id,
        policyVersionId: 1,
        stateIds: ['state-1'],
        visibility: 'public',
        decisionKind: 'narrative_influence',
        summary: 'The omen redirects the party.',
        outcomeEventId
      })
    ]);

    expect(new DrizzlePendingNarrativeInfluenceRepository(drizzle).deleteByTurn(turn.id)).toEqual(
      expect.objectContaining({
        changes: 1
      })
    );
    expect(new DrizzlePendingNarrativeInfluenceRepository(drizzle).listByTurn(turn.id)).toEqual([]);
  });

  it('rejects starting turns on draft or superseded policy versions', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);
    const turns = new DrizzleTurnRepository(drizzle);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    policyVersions.upsert({
      campaignId,
      version: 2,
      status: 'draft'
    });

    expect(() =>
      turns.start({
        sessionId,
        policyVersionId: 2
      })
    ).toThrow(/active policy version/i);

    policyVersions.activate({
      campaignId,
      version: 2,
      activatedAt: '2026-04-19T12:00:00.000Z',
      locale: 'en'
    });

    expect(() =>
      turns.start({
        sessionId,
        policyVersionId: 1
      })
    ).toThrow(/active policy version/i);

    expect(
      turns.start({
        sessionId,
        policyVersionId: 2
      })
    ).toEqual(
      expect.objectContaining({
        sessionId,
        sequence: 1,
        policyVersionId: 2,
        status: 'in_progress'
      })
    );
  });

  it('validates turn and event linkage before persisting', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const drizzle = drizzleDatabaseOn(db);

    const campaigns = new DrizzleCampaignRepository(drizzle);
    const sessions = new DrizzleSessionRepository(drizzle);
    const eventLog = new DrizzleEventLogRepository(drizzle);
    const policyVersions = new DrizzlePolicyVersionRepository(drizzle);
    const turns = new DrizzleTurnRepository(drizzle);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    policyVersions.upsert({
      campaignId,
      version: 1,
      status: 'active',
      activatedAt: '2026-04-19T10:00:00.000Z'
    });

    expect(() =>
      turns.start({
        sessionId,
        policyVersionId: 2
      })
    ).toThrow(/policy version/i);

    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    expect(() =>
      eventLog.append(
        sessionId,
        'gm_response',
        { text: 'Missing turn' },
        { visibility: 'public', turn: { turnId: 'missing-turn', policyVersionId: 1 } }
      )
    ).toThrow(/turn/i);

    expect(() =>
      eventLog.append(
        sessionId,
        'gm_response',
        { text: 'Policy mismatch' },
        { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 2 } }
      )
    ).toThrow(/policy version/i);

    const playerInputEventId = eventLog.append(
      sessionId,
      'player_input',
      { text: 'I push the door open.' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 1 } }
    );

    const unlinkedEventId = eventLog.append(
      sessionId,
      'gm_response',
      {
        text: 'Not linked to the turn.'
      },
      { visibility: 'public', turn: undefined }
    );

    expect(() => {
      turns.complete({
        id: turn.id,
        playerInputEventId,
        gmResponseEventId: 9999
      });
    }).toThrow(/event/i);

    expect(() => {
      turns.complete({
        id: turn.id,
        playerInputEventId,
        gmResponseEventId: unlinkedEventId
      });
    }).toThrow(/turn/i);

    const gmResponseLinkedEventId = eventLog.append(
      sessionId,
      'gm_response',
      { text: 'Linked but wrong policy' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 1 } }
    );

    turns.complete({
      id: turn.id,
      playerInputEventId,
      gmResponseEventId: gmResponseLinkedEventId
    });

    expect(turns.get(turn.id)).toEqual(
      expect.objectContaining({
        status: 'completed'
      })
    );

    expect(() => {
      turns.fail(turn.id);
    }).toThrow(/in_progress/i);
    expect(() => {
      turns.complete({
        id: turn.id,
        playerInputEventId,
        gmResponseEventId: gmResponseLinkedEventId
      });
    }).toThrow(/in_progress/i);

    const secondTurn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    turns.fail(secondTurn.id);

    expect(turns.get(secondTurn.id)).toEqual(
      expect.objectContaining({
        status: 'failed'
      })
    );

    expect(() => {
      turns.complete({
        id: secondTurn.id,
        playerInputEventId,
        gmResponseEventId: gmResponseLinkedEventId
      });
    }).toThrow(/in_progress/i);
    expect(() => {
      turns.fail(secondTurn.id);
    }).toThrow(/in_progress/i);
  });
});
