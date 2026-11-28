import { Query } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { OwnerAuditItem } from '../../domain/audit.types';

/**
 * The owner audit of the session: its structured explanations, plus its hidden events that no
 * explanation covers, newest first.
 */
export class GetOwnerAuditQuery extends Query<OwnerAuditItem[]> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
