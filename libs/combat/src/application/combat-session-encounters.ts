import { Injectable } from '@nestjs/common';
import { SessionEncounters, type StartedEncounter } from '@storywarden/characters';
import { CombatStateRepository } from './ports/combat-state.repository';

/**
 * Answers which session started an encounter and whether it is still going, from the projected
 * combat state, for characters: an encounter entity may join only an encounter of its own session
 * that has not ended. The projected state keeps every encounter a session started, ended ones too,
 * and an encounter id is unique across sessions.
 */
@Injectable()
export class CombatSessionEncounters extends SessionEncounters {
  constructor(private readonly state: CombatStateRepository) {
    super();
  }

  override find(encounterId: string): StartedEncounter | null {
    const encounter = this.state.getEncounter(encounterId);

    return encounter ? { sessionId: encounter.sessionId, status: encounter.status } : null;
  }
}
