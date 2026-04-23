import type { ProgressionScopeType } from '../../cadence/types.js';
import type { RuntimeSubjectRef } from '../../runtime-subjects/types.js';
import type { GameDb } from '../database.js';

export type CadenceStateRepository = ReturnType<typeof createCadenceStateRepository>;

export function createCadenceStateRepository(db: GameDb) {
  return {
    upsertSession(input: {
      sessionId: string;
      activeEncounterId: string | null;
      activeTravelStateId: string | null;
      activeRestStateId: string | null;
      lastProgressionSequence: number;
    }) {
      db.prepare(
        `INSERT INTO session_cadence_state (
           session_id,
           active_encounter_id,
           active_travel_state_id,
           active_rest_state_id,
           last_progression_sequence
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           active_encounter_id = excluded.active_encounter_id,
           active_travel_state_id = excluded.active_travel_state_id,
           active_rest_state_id = excluded.active_rest_state_id,
           last_progression_sequence = excluded.last_progression_sequence`
      ).run(
        input.sessionId,
        input.activeEncounterId,
        input.activeTravelStateId,
        input.activeRestStateId,
        input.lastProgressionSequence
      );
    },
    getSession(sessionId: string) {
      return (
        db
          .prepare(
            `SELECT
               session_id AS sessionId,
               active_encounter_id AS activeEncounterId,
               active_travel_state_id AS activeTravelStateId,
               active_rest_state_id AS activeRestStateId,
               last_progression_sequence AS lastProgressionSequence
             FROM session_cadence_state
             WHERE session_id = ?`
          )
          .get(sessionId) as
          | {
              sessionId: string;
              activeEncounterId: string | null;
              activeTravelStateId: string | null;
              activeRestStateId: string | null;
              lastProgressionSequence: number;
            }
          | undefined
      ) ?? null;
    },
    addElapsed(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      unit: string;
      amount: number;
    }) {
      db.prepare(
        `INSERT INTO progression_elapsed_state (
           scope_type,
           scope_id,
           unit,
           total_amount
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_type, scope_id, unit) DO UPDATE SET
           total_amount = progression_elapsed_state.total_amount + excluded.total_amount`
      ).run(input.scopeType, input.scopeId, input.unit, input.amount);
    },
    getElapsed(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      unit: string;
    }) {
      return (
        db
          .prepare(
            `SELECT
               scope_type AS scopeType,
               scope_id AS scopeId,
               unit,
               total_amount AS totalAmount
             FROM progression_elapsed_state
             WHERE scope_type = ? AND scope_id = ? AND unit = ?`
          )
          .get(input.scopeType, input.scopeId, input.unit) as
          | {
              scopeType: ProgressionScopeType;
              scopeId: string;
              unit: string;
              totalAmount: number;
            }
          | undefined
      ) ?? null;
    },
    listElapsedBySession(sessionId: string) {
      return db
        .prepare(
          `SELECT
             scope_type AS scopeType,
             scope_id AS scopeId,
             unit,
             total_amount AS totalAmount
           FROM progression_elapsed_state
           WHERE
             (scope_type = 'session' AND scope_id = ?)
             OR (
               scope_type = 'encounter'
               AND scope_id IN (
                 SELECT encounter_id
                 FROM encounter_states
                 WHERE session_id = ?
               )
             )
             OR (
               scope_type = 'combatant'
               AND scope_id IN (
                 SELECT combatant_id
                 FROM encounter_combatant_states
                 WHERE encounter_id IN (
                   SELECT encounter_id
                   FROM encounter_states
                   WHERE session_id = ?
                 )
               )
             )
             OR (
               scope_type = 'character'
               AND scope_id IN (
                 SELECT id
                 FROM runtime_characters
                 WHERE campaign_id = (
                   SELECT campaign_id
                   FROM sessions
                   WHERE id = ?
                 )
               )
             )
           ORDER BY scope_type, scope_id, unit`
        )
        .all(sessionId, sessionId, sessionId, sessionId);
    },
    setCounter(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      counterKey: string;
      value: number;
    }) {
      db.prepare(
        `INSERT INTO progression_counter_state (
           scope_type,
           scope_id,
           counter_key,
           value
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_type, scope_id, counter_key) DO UPDATE SET
           value = excluded.value`
      ).run(input.scopeType, input.scopeId, input.counterKey, input.value);
    },
    getCounter(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      counterKey: string;
    }) {
      return (
        db
          .prepare(
            `SELECT
               scope_type AS scopeType,
               scope_id AS scopeId,
               counter_key AS counterKey,
               value
             FROM progression_counter_state
             WHERE scope_type = ? AND scope_id = ? AND counter_key = ?`
          )
          .get(input.scopeType, input.scopeId, input.counterKey) as
          | {
              scopeType: ProgressionScopeType;
              scopeId: string;
              counterKey: string;
              value: number;
            }
          | undefined
      ) ?? null;
    },
    listCountersBySession(sessionId: string) {
      return db
        .prepare(
          `SELECT
             scope_type AS scopeType,
             scope_id AS scopeId,
             counter_key AS counterKey,
             value
           FROM progression_counter_state
           WHERE
             (scope_type = 'session' AND scope_id = ?)
             OR (
               scope_type = 'encounter'
               AND scope_id IN (
                 SELECT encounter_id
                 FROM encounter_states
                 WHERE session_id = ?
               )
             )
             OR (
               scope_type = 'combatant'
               AND scope_id IN (
                 SELECT combatant_id
                 FROM encounter_combatant_states
                 WHERE encounter_id IN (
                   SELECT encounter_id
                   FROM encounter_states
                   WHERE session_id = ?
                 )
               )
             )
             OR (
               scope_type = 'character'
               AND scope_id IN (
                 SELECT id
                 FROM runtime_characters
                 WHERE campaign_id = (
                   SELECT campaign_id
                   FROM sessions
                   WHERE id = ?
                 )
               )
             )
           ORDER BY scope_type, scope_id, counter_key`
        )
        .all(sessionId, sessionId, sessionId, sessionId);
    },
    upsertEncounter(input: {
      encounterId: string;
      sessionId: string;
      status: 'active' | 'ended';
      activeCombatantId: string | null;
      activeTurnNumber: number;
      initiativeOrderVersion: number | null;
    }) {
      db.prepare(
        `INSERT INTO encounter_states (
           encounter_id,
           session_id,
           status,
           active_combatant_id,
           active_turn_number,
           initiative_order_version
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(encounter_id) DO UPDATE SET
           status = excluded.status,
           active_combatant_id = excluded.active_combatant_id,
           active_turn_number = excluded.active_turn_number,
           initiative_order_version = excluded.initiative_order_version`
      ).run(
        input.encounterId,
        input.sessionId,
        input.status,
        input.activeCombatantId,
        input.activeTurnNumber,
        input.initiativeOrderVersion
      );
    },
    getEncounter(encounterId: string) {
      return (
        db
          .prepare(
            `SELECT
               encounter_id AS encounterId,
               session_id AS sessionId,
               status,
               active_combatant_id AS activeCombatantId,
               active_turn_number AS activeTurnNumber,
               initiative_order_version AS initiativeOrderVersion
             FROM encounter_states
             WHERE encounter_id = ?`
          )
          .get(encounterId) as
          | {
              encounterId: string;
              sessionId: string;
              status: 'active' | 'ended';
              activeCombatantId: string | null;
              activeTurnNumber: number;
              initiativeOrderVersion: number | null;
            }
          | undefined
      ) ?? null;
    },
    replaceCombatants(
      encounterId: string,
      combatants: Array<{
        combatantId: string;
        subject: RuntimeSubjectRef;
        characterId: string | null;
        displayName: string;
        sideKey: string | null;
        participationStatus: 'active' | 'removed' | 'defeated';
        initiativeRank: number | null;
        initiativeScore: number | null;
        tieBreaker: number | null;
      }>
    ) {
      db.prepare('DELETE FROM encounter_combatant_states WHERE encounter_id = ?').run(encounterId);

      for (const combatant of combatants) {
        db.prepare(
          `INSERT INTO encounter_combatant_states (
             encounter_id,
             combatant_id,
             subject_kind,
             subject_id,
             character_id,
             display_name,
             side_key,
             participation_status,
             initiative_rank,
             initiative_score,
             tie_breaker
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          encounterId,
          combatant.combatantId,
          combatant.subject.kind,
          combatant.subject.id,
          combatant.characterId,
          combatant.displayName,
          combatant.sideKey,
          combatant.participationStatus,
          combatant.initiativeRank,
          combatant.initiativeScore,
          combatant.tieBreaker
        );
      }
    },
    listEncounterCombatants(encounterId: string): Array<{
      combatantId: string;
      encounterId: string;
      subject: RuntimeSubjectRef;
      characterId: string | null;
      displayName: string;
      sideKey: string | null;
      participationStatus: 'active' | 'removed' | 'defeated';
      initiativeRank: number | null;
      initiativeScore: number | null;
      tieBreaker: number | null;
    }> {
      const rows = db
        .prepare(
          `SELECT
             combatant_id AS combatantId,
             encounter_id AS encounterId,
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             character_id AS characterId,
             display_name AS displayName,
             side_key AS sideKey,
             participation_status AS participationStatus,
             initiative_rank AS initiativeRank,
             initiative_score AS initiativeScore,
             tie_breaker AS tieBreaker
           FROM encounter_combatant_states
           WHERE encounter_id = ?
           ORDER BY initiative_rank, display_name, combatant_id`
        )
        .all(encounterId) as Array<{
        combatantId: string;
        encounterId: string;
        subjectKind: RuntimeSubjectRef['kind'];
        subjectId: string;
        characterId: string | null;
        displayName: string;
        sideKey: string | null;
        participationStatus: 'active' | 'removed' | 'defeated';
        initiativeRank: number | null;
        initiativeScore: number | null;
        tieBreaker: number | null;
      }>;

      return rows.map((combatant) => ({
        combatantId: combatant.combatantId,
        encounterId: combatant.encounterId,
        subject: {
          kind: combatant.subjectKind,
          id: combatant.subjectId
        } as RuntimeSubjectRef,
        characterId:
          combatant.subjectKind === 'character' ? combatant.subjectId : combatant.characterId,
        displayName: combatant.displayName,
        sideKey: combatant.sideKey,
        participationStatus: combatant.participationStatus,
        initiativeRank: combatant.initiativeRank,
        initiativeScore: combatant.initiativeScore,
        tieBreaker: combatant.tieBreaker
      }));
    },
    replaceCombatantSlots(
      encounterId: string,
      combatantId: string,
      slots: Array<{
        slotKey: string;
        state: 'open' | 'consumed' | 'unavailable';
      }>
    ) {
      db.prepare(
        'DELETE FROM combatant_slot_states WHERE encounter_id = ? AND combatant_id = ?'
      ).run(encounterId, combatantId);

      for (const slot of slots) {
        db.prepare(
          `INSERT INTO combatant_slot_states (
             encounter_id,
             combatant_id,
             slot_key,
             state
           ) VALUES (?, ?, ?, ?)`
        ).run(encounterId, combatantId, slot.slotKey, slot.state);
      }
    },
    listCombatantSlots(encounterId: string, combatantId: string) {
      return db
        .prepare(
          `SELECT
             slot_key AS slotKey,
             state
           FROM combatant_slot_states
           WHERE encounter_id = ? AND combatant_id = ?
           ORDER BY slot_key`
        )
        .all(encounterId, combatantId) as Array<{
        slotKey: string;
        state: 'open' | 'consumed' | 'unavailable';
      }>;
    },
    upsertTravelState(input: {
      travelStateId: string;
      sessionId: string;
      paceId: string;
      status: 'active' | 'ended';
      metadataJson: string;
    }) {
      db.prepare(
        `INSERT INTO travel_states (
           travel_state_id,
           session_id,
           pace_id,
           status,
           metadata_json
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(travel_state_id) DO UPDATE SET
           pace_id = excluded.pace_id,
           status = excluded.status,
           metadata_json = excluded.metadata_json`
      ).run(
        input.travelStateId,
        input.sessionId,
        input.paceId,
        input.status,
        input.metadataJson
      );
    },
    getActiveTravelState(sessionId: string) {
      return (
        db
          .prepare(
            `SELECT
               travel_state_id AS travelStateId,
               session_id AS sessionId,
               pace_id AS paceId,
               status,
               metadata_json AS metadataJson
             FROM travel_states
             WHERE
               travel_state_id = (
                 SELECT active_travel_state_id
                 FROM session_cadence_state
                 WHERE session_id = ?
               )
               AND status = 'active'`
          )
          .get(sessionId) as
          | {
              travelStateId: string;
              sessionId: string;
              paceId: string;
              status: 'active' | 'ended';
              metadataJson: string;
            }
          | undefined
      ) ?? null;
    },
    upsertRestState(input: {
      restStateId: string;
      sessionId: string;
      restKindId: string;
      status: 'in_progress' | 'completed' | 'interrupted';
      metadataJson: string;
    }) {
      db.prepare(
        `INSERT INTO rest_states (
           rest_state_id,
           session_id,
           rest_kind_id,
           status,
           metadata_json
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(rest_state_id) DO UPDATE SET
           rest_kind_id = excluded.rest_kind_id,
           status = excluded.status,
           metadata_json = excluded.metadata_json`
      ).run(
        input.restStateId,
        input.sessionId,
        input.restKindId,
        input.status,
        input.metadataJson
      );
    },
    getActiveRestState(sessionId: string) {
      return (
        db
          .prepare(
            `SELECT
               rest_state_id AS restStateId,
               session_id AS sessionId,
               rest_kind_id AS restKindId,
               status,
               metadata_json AS metadataJson
             FROM rest_states
             WHERE
               rest_state_id = (
                 SELECT active_rest_state_id
                 FROM session_cadence_state
                 WHERE session_id = ?
               )
               AND status = 'in_progress'`
          )
          .get(sessionId) as
          | {
              restStateId: string;
              sessionId: string;
              restKindId: string;
              status: 'in_progress' | 'completed' | 'interrupted';
              metadataJson: string;
            }
          | undefined
      ) ?? null;
    }
  };
}
