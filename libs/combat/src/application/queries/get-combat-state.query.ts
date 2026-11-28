import { Query } from '@nestjs/cqrs';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CombatSnapshotReadModel } from '../../domain/read-models/combat-snapshot.read-model';

/** The session's combat snapshot, with the primary counter of its pinned module. */
export class GetCombatStateQuery extends Query<CombatSnapshotReadModel> {
  constructor(readonly session: SessionContext) {
    super();
  }
}
