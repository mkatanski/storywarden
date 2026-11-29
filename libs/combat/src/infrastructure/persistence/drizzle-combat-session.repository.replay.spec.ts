import { readFileSync } from 'node:fs';
import type { SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { runInTransaction, type GameDb } from '@storywarden/core/database';
import { defined } from '@storywarden/shared/testing';
import { CombatSessionRepository } from '../../application/ports/combat-session.repository';
import type { CombatSession } from '../../domain/combat-session';
import type { CombatCommand, CombatDefinitionsDocument } from '../../domain/combat.types';
import type { CombatSnapshotReadModel } from '../../domain/read-models/combat-snapshot.read-model';
import { closeCombat, openCombat } from '../../testing/combat-fixture';
import {
  combatantRow,
  encounterRow,
  restRow,
  sessionRow,
  slotRows,
  travelRow
} from './combat-session.mapper';

type Row = Record<string, unknown>;

/** The read model's tables, in the order their rows can be inserted. */
const READ_MODEL_TABLES = [
  'encounter_states',
  'encounter_combatant_states',
  'combatant_slot_states',
  'progression_counter_state',
  'progression_elapsed_state',
  'travel_states',
  'rest_states',
  'session_cadence_state'
] as const;

type ReadModelTable = (typeof READ_MODEL_TABLES)[number];
type ReadModelRows = Record<ReadModelTable, Row[]>;

/**
 * A database written before combat was event-sourced, from the combat commands and the removals
 * of encounter entities' combatants in `history`: its progression records and its read model, the
 * snapshot it answered, and what it answered to `followUps` and wrote for them. The code that
 * wrote it recorded no removal; each one was migrated by hand to the `combatants_detached` record
 * the code writes now, at its place in the history, with the records after it renumbered. The
 * session and the turn are `session_fixture` and `turn_fixture`.
 */
type LegacyCombatSession = {
  definitions: CombatDefinitionsDocument;
  records: Row[];
  readModel: ReadModelRows;
  snapshot: CombatSnapshotReadModel;
  followUps: Array<
    | { command: CombatCommand; error: string }
    | {
        command: CombatCommand;
        committedRecords: Array<{ kind: string; scopeType: string; scopeId: string }>;
        derivedContexts: Row[];
      }
  >;
  readModelAfterFollowUps: ReadModelRows;
  snapshotAfterFollowUps: CombatSnapshotReadModel;
};

const fixtureText = readFileSync(
  new URL('../../testing/fixtures/legacy-combat-session.json', import.meta.url),
  'utf8'
);

function loadFixture(sessionId: string, turnId: string): LegacyCombatSession {
  return JSON.parse(
    fixtureText.replaceAll('session_fixture', sessionId).replaceAll('turn_fixture', turnId)
  ) as LegacyCombatSession;
}

function insertRows(db: GameDb, table: string, rows: Row[]): void {
  for (const row of rows) {
    const columns = Object.keys(row);

    db.prepare(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
    ).run(...(Object.values(row) as SQLInputValue[]));
  }
}

/** The session's read model rows as the tables hold them, in key order. */
function storedReadModel(db: GameDb, sessionId: string): ReadModelRows {
  const query = (sql: string) => db.prepare(sql).all(sessionId) as Row[];

  return {
    encounter_states: query(
      'SELECT * FROM encounter_states WHERE session_id = ? ORDER BY encounter_id'
    ),
    encounter_combatant_states: query(
      `SELECT c.* FROM encounter_combatant_states c
       JOIN encounter_states e ON e.encounter_id = c.encounter_id
       WHERE e.session_id = ? ORDER BY c.encounter_id, c.combatant_id`
    ),
    combatant_slot_states: query(
      `SELECT s.* FROM combatant_slot_states s
       JOIN encounter_states e ON e.encounter_id = s.encounter_id
       WHERE e.session_id = ? ORDER BY s.encounter_id, s.combatant_id, s.slot_key`
    ),
    progression_counter_state: query(
      `SELECT c.* FROM progression_counter_state c
       JOIN encounter_states e ON e.encounter_id = c.scope_id AND c.scope_type = 'encounter'
       WHERE e.session_id = ? ORDER BY c.scope_id, c.counter_key`
    ),
    progression_elapsed_state: query(
      `SELECT * FROM progression_elapsed_state
       WHERE scope_type = 'session' AND scope_id = ? ORDER BY unit`
    ),
    travel_states: query(
      'SELECT * FROM travel_states WHERE session_id = ? ORDER BY travel_state_id'
    ),
    rest_states: query('SELECT * FROM rest_states WHERE session_id = ? ORDER BY rest_state_id'),
    session_cadence_state: query('SELECT * FROM session_cadence_state WHERE session_id = ?')
  };
}

function snakeCase(row: object): Row {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
      value
    ])
  );
}

function sortedRows(rows: Row[]): Row[] {
  return rows.toSorted((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
}

/** The read model rows the session holds, in the tables' columns. */
function readModelOf(session: CombatSession): ReadModelRows {
  const { encounters } = session;
  const combatants = encounters.flatMap((encounter) =>
    encounter.combatants.map((combatant) => ({ encounter, combatant }))
  );

  return {
    encounter_states: encounters.map((encounter) => snakeCase(encounterRow(session, encounter))),
    encounter_combatant_states: combatants.map(({ encounter, combatant }) => {
      const { subject, ...row } = combatantRow(combatant);
      return snakeCase({
        encounterId: encounter.id,
        ...row,
        subjectKind: subject.kind,
        subjectId: subject.id
      });
    }),
    combatant_slot_states: combatants.flatMap(({ encounter, combatant }) =>
      slotRows(combatant).map((slot) =>
        snakeCase({ encounterId: encounter.id, combatantId: combatant.id, ...slot })
      )
    ),
    progression_counter_state: encounters.flatMap((encounter) =>
      [...encounter.counters].map(([counterKey, value]) =>
        snakeCase({ scopeType: 'encounter', scopeId: encounter.id, counterKey, value })
      )
    ),
    progression_elapsed_state: [...session.elapsed].map(([unit, totalAmount]) =>
      snakeCase({ scopeType: 'session', scopeId: session.id, unit, totalAmount })
    ),
    travel_states: session.travels.map((travel) => snakeCase(travelRow(session, travel))),
    rest_states: session.rests.map((rest) => snakeCase(restRow(session, rest))),
    session_cadence_state: [snakeCase(sessionRow(session, session.version))]
  };
}

afterEach(closeCombat);

describe('replaying a database written before combat was event-sourced', () => {
  async function openLegacyCombatSession() {
    const combat = await openCombat({
      definitions: loadFixture('session_fixture', 'turn_fixture').definitions
    });
    const fixture = loadFixture(combat.sessionId, defined(combat.session.turn, 'turn').turnId);

    runInTransaction(combat.db, () => {
      insertRows(combat.db, 'progression_records', fixture.records);

      for (const table of READ_MODEL_TABLES) {
        insertRows(combat.db, table, fixture.readModel[table]);
      }
    });

    return { ...combat, fixture };
  }

  it('rebuilds the stored read model from the progression records', async () => {
    const { moduleRef, db, sessionId, fixture } = await openLegacyCombatSession();
    const session = moduleRef.get<CombatSessionRepository>(CombatSessionRepository).load(sessionId);
    const replayed = readModelOf(session);

    expect(session.version).toBe(fixture.records.length);
    expect(storedReadModel(db, sessionId)).toEqual(fixture.readModel);

    for (const table of READ_MODEL_TABLES) {
      expect({ table, rows: sortedRows(replayed[table]) }).toEqual({
        table,
        rows: sortedRows(fixture.readModel[table])
      });
    }
  });

  it('answers the commands that follow as the code that wrote it did, and writes the same state', async () => {
    const { execute, getCombatState, db, session, sessionId, fixture } =
      await openLegacyCombatSession();

    expect(await getCombatState(session)).toEqual(fixture.snapshot);

    for (const followUp of fixture.followUps) {
      const answer = execute(session, followUp.command);

      if ('error' in followUp) {
        await expect(answer).rejects.toHaveProperty('message', followUp.error);
      } else {
        const result = await answer;

        expect({
          command: followUp.command,
          committedRecords: result.committedRecords.map(({ kind, scopeType, scopeId }) => ({
            kind,
            scopeType,
            scopeId
          })),
          derivedContexts: result.derivedContexts
        }).toEqual(followUp);
      }
    }

    expect(storedReadModel(db, sessionId)).toEqual(fixture.readModelAfterFollowUps);
    expect(await getCombatState(session)).toEqual(fixture.snapshotAfterFollowUps);
  });
});
