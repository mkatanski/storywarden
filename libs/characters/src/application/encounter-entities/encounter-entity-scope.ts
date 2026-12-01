import { Injectable } from '@nestjs/common';
import type { SessionContext } from '@storywarden/shared/domain';
import { EncounterEntityNotFoundError } from '../../domain/encounter-entity-not-found.error';
import { EncounterEntityRemovedError } from '../../domain/encounter-entity-removed.error';
import type { InstantiatedEncounterEntity } from '../../domain/encounter-entity.types';
import { EncounterNotJoinableError } from '../../domain/encounter-not-joinable.error';
import { EncounterEntityRepository } from '../ports/encounter-entity.repository';
import { SessionEncounters } from '../ports/session-encounters.port';

/**
 * Every encounter entity lookup the runtime makes, in one session: an entity belongs to the
 * session that instantiated it, and so to that session's campaign. An entity of another session
 * is invisible; the session's own entities stay visible once removed.
 */
@Injectable()
export class EncounterEntityScope {
  constructor(
    private readonly entities: EncounterEntityRepository,
    private readonly encounters: SessionEncounters
  ) {}

  /** The entity, active or removed, or null when the session has none with the id. */
  find(session: SessionContext, entityId: string): InstantiatedEncounterEntity | null {
    return this.entities.getInSession(session.sessionId, entityId);
  }

  /** Like `find`, but throws when the entity is missing or belongs to another session. */
  require(session: SessionContext, entityId: string): InstantiatedEncounterEntity {
    const entity = this.find(session, entityId);

    if (!entity) {
      throw new EncounterEntityNotFoundError(entityId);
    }

    return entity;
  }

  /**
   * Like `require`, but also throws `EncounterEntityRemovedError` when the session removed the
   * entity: a write that brings it into play needs it active.
   */
  requireActive(session: SessionContext, entityId: string): InstantiatedEncounterEntity {
    const entity = this.require(session, entityId);

    if (entity.status === 'removed') {
      throw new EncounterEntityRemovedError(entityId);
    }

    return entity;
  }

  /** The session's entities that still take part in play, oldest first: every one not removed. */
  listActive(session: SessionContext): InstantiatedEncounterEntity[] {
    return this.entities
      .listBySession(session.sessionId)
      .filter((entity) => entity.status === 'active');
  }

  /**
   * Throws unless the session may bring an entity into the encounter: one it started that is
   * still going, or one no session has started yet, since combat may start it later.
   */
  assertJoinable(session: SessionContext, encounterId: string): void {
    const encounter = this.encounters.find(encounterId);

    if (!encounter) {
      return;
    }

    if (encounter.sessionId !== session.sessionId) {
      throw EncounterNotJoinableError.ofAnotherSession(encounterId);
    }

    if (encounter.status === 'ended') {
      throw EncounterNotJoinableError.ended(encounterId);
    }
  }
}
