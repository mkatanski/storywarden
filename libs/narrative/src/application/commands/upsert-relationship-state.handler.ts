import { randomUUID } from 'node:crypto';
import { CommandHandler, EventPublisher, type ICommandHandler } from '@nestjs/cqrs';
import { EventLogRepository } from '@storywarden/audit';
import { TransactionRunner } from '@storywarden/core/database';
import { promiseTry } from '@storywarden/shared/util';
import { NarrativeStateNotFoundError } from '../../domain/narrative-state-not-found.error';
import { RelationshipState } from '../../domain/relationship-state';
import type { RelationshipStateRow } from '../../domain/relationship-state.types';
import { NarrativeKindCatalogs } from '../narrative-kind-catalogs';
import { NarrativeRefResolver } from '../narrative-ref-resolver';
import { RelationshipStateRepository } from '../ports/relationship-state.repository';
import { appendNarrativeAudit } from './append-narrative-audit';
import { UpsertRelationshipStateCommand } from './upsert-relationship-state.command';

/**
 * Checks the endpoints and values against the relationship kind, then updates the active
 * relationship with the same kind and endpoints or adds a new one, saves it and logs it in one
 * transaction, and publishes `RelationshipStateChangedEvent`. The request leaves a retired or
 * superseded relationship with that kind and those endpoints as it is, and starts a new
 * relationship, with its own id, next to it.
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
      const { relationship, row } = this.transactions.run(() => {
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
        const changed = this.publisher.mergeObjectContext(
          active ??
            RelationshipState.create(randomUUID(), session.campaignId, kind, endpoints, request)
        );

        if (active) {
          changed.update(request);
          this.relationships.save(changed);
        } else {
          this.relationships.add(changed);
        }

        const saved = this.relationships.get(changed.id);

        if (!saved) {
          throw NarrativeStateNotFoundError.of('relationship', changed.id);
        }

        appendNarrativeAudit(this.eventLog, session, changed.getUncommittedEvents());

        return { relationship: changed, row: saved };
      });

      relationship.commit();
      return row;
    });
  }
}
