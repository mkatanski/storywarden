import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { OwnerAuditItem } from '../../domain/audit.types';
import { ownerAuditOf } from '../../domain/owner-audit';
import { EventLogRepository } from '../ports/event-log.repository';
import { ExplanationRepository } from '../ports/explanation.repository';
import { GetOwnerAuditQuery } from './get-owner-audit.query';

/**
 * Reads the session's explanations and the events its owner audit lists (every roll, and every
 * other non-public event), and merges them. The TUI's `/audit` and the MCP owner tool
 * `get_owner_audit` both ask this query.
 */
@QueryHandler(GetOwnerAuditQuery)
export class GetOwnerAuditHandler implements IQueryHandler<GetOwnerAuditQuery> {
  constructor(
    private readonly explanations: ExplanationRepository,
    private readonly eventLog: EventLogRepository
  ) {}

  execute({ session }: GetOwnerAuditQuery): Promise<OwnerAuditItem[]> {
    return promiseTry(() =>
      ownerAuditOf(
        this.explanations.listBySession(session.sessionId),
        this.eventLog.listOwnerAudit(session.sessionId)
      )
    );
  }
}
