import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { CombatSnapshotReadModel } from '../../domain/read-models/combat-snapshot.read-model';
import { pinnedCombatDefinitions } from '../pinned-combat-definitions';
import { CombatStateRepository } from '../ports/combat-state.repository';
import { CombatSystemSource } from '../ports/combat-system-source.port';
import { GetCombatStateQuery } from './get-combat-state.query';
import { readCombatSnapshot } from './read-combat-snapshot';

/** Reads the session's combat snapshot from the projected state. */
@QueryHandler(GetCombatStateQuery)
export class GetCombatStateHandler implements IQueryHandler<GetCombatStateQuery> {
  constructor(
    private readonly state: CombatStateRepository,
    private readonly systems: CombatSystemSource
  ) {}

  execute({ session }: GetCombatStateQuery): Promise<CombatSnapshotReadModel> {
    return promiseTry(() =>
      readCombatSnapshot(
        this.state,
        pinnedCombatDefinitions(this.systems, session),
        session.sessionId
      )
    );
  }
}
