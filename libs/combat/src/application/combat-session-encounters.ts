import { Injectable } from '@nestjs/common';
import { SessionEncounters } from '@storywarden/characters';
import { CombatStateRepository } from './ports/combat-state.repository';

/**
 * Answers which session started an encounter, from the projected combat state, for characters:
 * an encounter entity belongs to the session of its encounter. The projected state keeps every
 * encounter a session started, ended ones too, and an encounter id is unique across sessions.
 */
@Injectable()
export class CombatSessionEncounters extends SessionEncounters {
  constructor(private readonly state: CombatStateRepository) {
    super();
  }

  override includes(sessionId: string, encounterId: string): boolean {
    return this.state.getEncounter(encounterId)?.sessionId === sessionId;
  }
}
