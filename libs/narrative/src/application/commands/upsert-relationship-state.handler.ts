import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import type { RelationshipKind } from '../../domain/narrative-kinds';
import { NarrativeStateNotFoundError } from '../../domain/narrative-state-not-found.error';
import type { RelationshipStateInput } from '../../domain/narrative-state.types';
import { RelationshipState } from '../../domain/relationship-state';
import type { RelationshipStateRow } from '../../domain/relationship-state.types';
import type { TypedRef } from '../../domain/value-objects/typed-ref';
import { NarrativeKindCatalogs } from '../narrative-kind-catalogs';
import { NarrativeRefResolver } from '../narrative-ref-resolver';
import { RelationshipStateRepository } from '../ports/relationship-state.repository';
import { appendNarrativeAudit } from './append-narrative-audit';
import { UpsertRelationshipStateCommand } from './upsert-relationship-state.command';

/** The relationships a request changed: the one it names, and the active one it superseded. */
type RelationshipChanges = {
  superseded: RelationshipState | null;
  relationship: RelationshipState;
};

/**
 * Checks the endpoints and values against the relationship kind, then updates the active
 * relationship with the same kind and endpoints or adds a new one, saves it and logs it in one
 * transaction, and publishes `RelationshipStateChangedEvent`. The request leaves a retired or
 * superseded relationship with that kind and those endpoints as it is, and starts a new
 * relationship, with its own id, next to it.
 *
 * With `supersedes`, the request ends the active relationship instead, in the same transaction:
 * it resolves it as `superseded` with the new relationship's id as its replacement, saves it, which
 * takes it out of the active set, and then adds the new one. The resolution is logged and
 * published as `resolve_narrative_state` logs and publishes one (`NarrativeStateResolvedEvent`),
 * before the new relationship's change. A request that asks to supersede when no relationship
 * with that kind and those endpoints is active is refused.
 */
@CommandHandler(UpsertRelationshipStateCommand)
export class UpsertRelationshipStateHandler implements ICommandHandler<UpsertRelationshipStateCommand> {
  constructor(
    private readonly resolver: NarrativeRefResolver,
    private readonly kinds: NarrativeKindCatalogs,
    private readonly relationships: RelationshipStateRepository,
    private readonly eventLog: EventLogRepository,
    private readonly transactions: TransactionRunner,
    private readonly publisher: EventPublisher
  ) {}

  execute({ session, request }: UpsertRelationshipStateCommand): Promise<RelationshipStateRow> {
    return promiseTry(() => {
      const { written, row } = this.transactions.run(() => {
        const source = this.resolver.resolve(session, request.source);
        const target = this.resolver.resolve(session, request.target);
        const kind = this.kinds.get(session.system).relationship(request.kind);
        const endpoints = kind.endpoints(source, target);

        kind.assertValues(request);

        const active = this.relationships.loadActiveByNaturalKey({
          campaignId: session.campaignId,
          kind: request.kind,
          ...endpoints
        });
        const { superseded, relationship } = this.write(
          session.campaignId,
          kind,
          endpoints,
          active,
          request
        );
        const saved = this.relationships.get(relationship.id);

        if (!saved) {
          throw NarrativeStateNotFoundError.of('relationship', relationship.id);
        }

        const written = superseded ? [superseded, relationship] : [relationship];

        appendNarrativeAudit(
          this.eventLog,
          session,
          written.flatMap((state) => state.getUncommittedEvents())
        );

        return { written, row: saved };
      });

      for (const relationship of written) {
        relationship.commit();
      }

      return row;
    });
  }

  /**
   * Applies the request to the active relationship with its natural key, or to a new one, and
   * stores what changed. A superseded relationship is saved before its successor is added, because
   * the key may have only one active relationship at a time.
   */
  private write(
    campaignId: string,
    kind: RelationshipKind,
    endpoints: { source: TypedRef; target: TypedRef },
    active: RelationshipState | null,
    request: RelationshipStateInput
  ): RelationshipChanges {
    const { supersedes } = request;

    if (supersedes) {
      if (!active) {
        throw NarrativeStateNotFoundError.activeRelationship(kind.id, endpoints);
      }

      const superseded = this.publisher.mergeObjectContext(active);
      const relationship = this.publisher.mergeObjectContext(
        superseded.supersede(randomUUID(), kind, endpoints, request, supersedes.reasonCode)
      );

      this.relationships.save(superseded);
      this.relationships.add(relationship);
      return { superseded, relationship };
    }

    if (active) {
      const relationship = this.publisher.mergeObjectContext(active);

      relationship.update(request);
      this.relationships.save(relationship);
      return { superseded: null, relationship };
    }

    const relationship = this.publisher.mergeObjectContext(
      RelationshipState.create(randomUUID(), campaignId, kind, endpoints, request)
    );

    this.relationships.add(relationship);
    return { superseded: null, relationship };
  }
}
