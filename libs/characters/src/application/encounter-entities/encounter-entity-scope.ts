import { Injectable } from '@nestjs/common';
import type { SessionContext } from '@storywarden/shared/domain';
import { EncounterEntityNotFoundError } from '../../domain/encounter-entity-not-found.error';
import type { InstantiatedEncounterEntity } from '../../domain/encounter-entity.types';
import { EncounterNotFoundError } from '../../domain/encounter-not-found.error';
import { EncounterEntityRepository } from '../ports/encounter-entity.repository';
import { SessionEncounters } from '../ports/session-encounters.port';

/**
 * Every encounter entity lookup the runtime makes, in one session: an entity belongs to the
 * session whose encounter it was brought into, and so to that session's campaign. An entity of
 * another session is invisible; the session's own entities stay visible once removed.
 */
@Injectable()
export class EncounterEntityScope {
  constructor(
    private readonly entities: EncounterEntityRepository,
    private readonly encounters: SessionEncounters
  ) {}

  /** The entity, active or removed, or null when the session has none with the id. */
  find(session: SessionContext, entityId: string): InstantiatedEncounterEntity | null {
    const entity = this.entities.get(entityId);

    return entity && this.encounters.includes(session.sessionId, entity.encounterId)
      ? entity
      : null;
  }

  /** Like `find`, but throws when the entity is missing or belongs to another session. */
  require(session: SessionContext, entityId: string): InstantiatedEncounterEntity {
    const entity = this.find(session, entityId);

    if (!entity) {
      throw new EncounterEntityNotFoundError(entityId);
    }

    return entity;
  }

  /** Throws unless the session started an encounter under the id, which an entity may join. */
  requireEncounter(session: SessionContext, encounterId: string): void {
    if (!this.encounters.includes(session.sessionId, encounterId)) {
      throw new EncounterNotFoundError(encounterId);
    }
  }
}
