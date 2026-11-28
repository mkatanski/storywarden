import { Injectable } from '@nestjs/common';
import type {
  CombatDefinitionsDocument,
  CombatSnapshot,
  ProgressionRecord
} from '../domain/combat.types';
import { CombatStateRepository } from './ports/combat-state.repository';
import { applyProgressionRecord } from './combat-projector/apply-record';
import { upsertSession } from './combat-projector/session-state';
import { buildCombatSnapshot } from './combat-projector/snapshot';

/**
 * Projects committed progression records onto the combat state, and reads a session's combat
 * snapshot back from it.
 */
@Injectable()
export class CombatProjector {
  constructor(private readonly state: CombatStateRepository) {}

  /** Applies the records in order and moves the session's last progression sequence along. */
  applyRecords(sessionId: string, records: ProgressionRecord[]): void {
    upsertSession(this.state, sessionId, {});

    for (const record of records) {
      applyProgressionRecord(this.state, record);
    }
  }

  /** The session's snapshot; the definitions name its primary encounter counter. */
  buildSnapshot(sessionId: string, definitions: CombatDefinitionsDocument): CombatSnapshot {
    return buildCombatSnapshot(this.state, definitions, sessionId);
  }
}
