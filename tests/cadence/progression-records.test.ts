import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createProgressionRepository } from '../../src/db/repositories/progression-repository.js';
import {
  parseActiveRestMetadata,
  parseProgressionRecordDrafts,
  type ProgressionRecordDraft
} from '../../src/cadence/progression-records.js';

// One valid draft of every record kind, as the cadence command handlers build them.
const validDrafts: ProgressionRecordDraft[] = [
  {
    scopeType: 'encounter',
    scopeId: 'enc_1',
    kind: 'combat_started',
    payload: { encounterId: 'enc_1' }
  },
  {
    scopeType: 'encounter',
    scopeId: 'enc_1',
    kind: 'combatant_added',
    payload: {
      combatantId: 'pc_1',
      displayName: 'Nim',
      subject: { kind: 'character', id: 'pc_1' },
      sideKey: 'party'
    }
  },
  {
    scopeType: 'encounter',
    scopeId: 'enc_1',
    kind: 'combatant_added',
    payload: {
      combatantId: 'npc_1',
      displayName: 'Bandit',
      subject: { kind: 'encounter_entity', id: 'npc_1' }
    }
  },
  {
    scopeType: 'encounter',
    scopeId: 'enc_1',
    kind: 'initiative_order_set',
    payload: {
      order: [
        { combatantId: 'pc_1', rank: 1, score: 15 },
        { combatantId: 'npc_1', rank: 2, score: 12, tieBreaker: 1 }
      ]
    }
  },
  {
    scopeType: 'encounter',
    scopeId: 'enc_1',
    kind: 'round_advanced',
    payload: { counterKey: 'round', amount: 1 }
  },
  {
    scopeType: 'encounter',
    scopeId: 'enc_1',
    kind: 'turn_started',
    payload: { combatantId: 'pc_1', turnNumber: 1 }
  },
  {
    scopeType: 'combatant',
    scopeId: 'pc_1',
    kind: 'action_slot_opened',
    payload: { encounterId: 'enc_1', combatantId: 'pc_1', slotKey: 'main' }
  },
  {
    scopeType: 'combatant',
    scopeId: 'pc_1',
    kind: 'action_slot_consumed',
    payload: { encounterId: 'enc_1', combatantId: 'pc_1', slotKey: 'main' }
  },
  {
    scopeType: 'encounter',
    scopeId: 'enc_1',
    kind: 'turn_ended',
    payload: { combatantId: 'pc_1', turnNumber: 1 }
  },
  {
    scopeType: 'encounter',
    scopeId: 'enc_1',
    kind: 'combatant_removed',
    payload: { combatantId: 'npc_1' }
  },
  {
    scopeType: 'encounter',
    scopeId: 'enc_1',
    kind: 'combat_ended',
    payload: { encounterId: 'enc_1' }
  },
  {
    scopeType: 'session',
    scopeId: 'session_1',
    kind: 'time_advanced',
    payload: { unit: 'minute', amount: 10 }
  },
  {
    scopeType: 'session',
    scopeId: 'session_1',
    kind: 'travel_pace_set',
    payload: { travelStateId: 'travel_1', paceId: 'steady' }
  },
  {
    scopeType: 'session',
    scopeId: 'session_1',
    kind: 'rest_started',
    payload: {
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc_1' }]
    }
  },
  {
    scopeType: 'session',
    scopeId: 'session_1',
    kind: 'rest_completed',
    payload: {
      restStateId: 'rest_1',
      restKindId: 'breather',
      elapsedUnit: 'minute',
      elapsedAmount: 10,
      interrupted: false,
      subjects: [{ kind: 'character', id: 'pc_1' }],
      completionRecoveries: ['breather']
    }
  },
  {
    scopeType: 'session',
    scopeId: 'session_1',
    kind: 'rest_interrupted',
    payload: { restStateId: 'rest_2', restKindId: 'breather' }
  }
];

function seedProgression() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaignId = createCampaignRepository(db).create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = createSessionRepository(db).create({
    campaignId,
    title: 'Session 1'
  });
  const turn = createTurnRepository(db).start({
    sessionId,
    policyVersionId: 1
  });

  return {
    db,
    sessionId,
    progression: createProgressionRepository(db),
    append: (records: ProgressionRecordDraft[]) =>
      createProgressionRepository(db).appendBatch({
        sessionId,
        originTurnId: turn.id,
        originPolicyVersionId: 1,
        records
      })
  };
}

// Lets a test hand the repository a draft that its static type would reject.
function unchecked(value: unknown): ProgressionRecordDraft {
  return value as ProgressionRecordDraft;
}

describe('parseProgressionRecordDrafts', () => {
  it('accepts a valid draft of every record kind unchanged', () => {
    expect(new Set(validDrafts.map((draft) => draft.kind)).size).toBe(15);
    expect(parseProgressionRecordDrafts(validDrafts)).toEqual(validDrafts);
  });

  it.each([
    {
      name: 'a missing payload field',
      draft: {
        scopeType: 'session',
        scopeId: 'session_1',
        kind: 'time_advanced',
        payload: { unit: 'minute' }
      },
      message: /amount/
    },
    {
      name: 'a mistyped payload field',
      draft: {
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'round_advanced',
        payload: { counterKey: 'round', amount: '1' }
      },
      message: /expected number/
    },
    {
      name: 'a non-finite amount',
      draft: {
        scopeType: 'session',
        scopeId: 'session_1',
        kind: 'time_advanced',
        payload: { unit: 'minute', amount: Number.NaN }
      },
      message: /amount/
    },
    {
      name: 'an unknown payload key',
      draft: {
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combat_started',
        payload: { encounterId: 'enc_1', round: 1 }
      },
      message: /Unrecognized key/
    },
    {
      name: 'a scope type the kind never uses',
      draft: {
        scopeType: 'session',
        scopeId: 'session_1',
        kind: 'round_advanced',
        payload: { counterKey: 'round', amount: 1 }
      },
      message: /scopeType/
    },
    {
      name: 'an unknown record kind',
      draft: {
        scopeType: 'session',
        scopeId: 'session_1',
        kind: 'weather_changed',
        payload: {}
      },
      message: /kind/
    },
    {
      name: 'a rest subject that is not a character',
      draft: {
        scopeType: 'session',
        scopeId: 'session_1',
        kind: 'rest_started',
        payload: {
          restStateId: 'rest_1',
          restKindId: 'breather',
          subjects: [{ kind: 'encounter_entity', id: 'npc_1' }]
        }
      },
      message: /subjects/
    }
  ])('rejects $name', ({ draft, message }) => {
    expect(() => parseProgressionRecordDrafts([draft])).toThrow(/Invalid progression record/);
    expect(() => parseProgressionRecordDrafts([draft])).toThrow(message);
  });
});

describe('progression repository payload validation', () => {
  it('round-trips valid records with their typed payloads', () => {
    const { append, progression, sessionId } = seedProgression();

    const committed = append(validDrafts);

    expect(committed.map((record) => record.sequence)).toEqual(
      validDrafts.map((_draft, index) => index + 1)
    );
    // The committed copies carry the stored timestamp, so the records read back match exactly.
    expect(progression.listBySession(sessionId)).toEqual(committed);
  });

  it('rejects an invalid payload at append and writes none of the batch', () => {
    const { append, progression, sessionId } = seedProgression();

    expect(() =>
      append([
        ...validDrafts.slice(0, 1),
        unchecked({
          scopeType: 'encounter',
          scopeId: 'enc_1',
          kind: 'turn_started',
          payload: { combatantId: 'pc_1' }
        })
      ])
    ).toThrow(/Invalid progression record[\s\S]*turnNumber/);
    expect(progression.listBySession(sessionId)).toEqual([]);
  });

  it('rejects a stored payload that no longer matches its kind on read', () => {
    const { append, db, progression, sessionId } = seedProgression();
    const [record] = append([
      {
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'round_advanced',
        payload: { counterKey: 'round', amount: 1 }
      }
    ]);

    db.prepare('UPDATE progression_records SET payload_json = ? WHERE id = ?').run(
      JSON.stringify({ counterKey: 'round' }),
      record.id
    );

    expect(() => progression.listBySession(sessionId)).toThrow(
      new RegExp(`Stored progression record ${record.id} \\(sequence 1\\)[\\s\\S]*amount`)
    );
  });

  it('rejects a stored payload that is not JSON on read', () => {
    const { append, db, progression, sessionId } = seedProgression();
    const [record] = append([
      {
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'time_advanced',
        payload: { unit: 'minute', amount: 10 }
      }
    ]);

    db.prepare('UPDATE progression_records SET payload_json = ? WHERE id = ?').run(
      '{"unit": "minute",',
      record.id
    );

    expect(() => progression.listBySession(sessionId)).toThrow(/payload is not valid JSON/);
  });
});

describe('parseActiveRestMetadata', () => {
  it('reads the rest_started payload stored on an active rest', () => {
    const metadata = {
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc_1' }]
    };

    expect(parseActiveRestMetadata('rest_1', JSON.stringify(metadata))).toEqual(metadata);
  });

  it('rejects metadata that is not a rest_started payload', () => {
    expect(() => parseActiveRestMetadata('rest_1', '{}')).toThrow(
      /Metadata of active rest rest_1 is invalid[\s\S]*subjects/
    );
  });
});
