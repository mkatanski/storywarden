import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { CheckProfile, CheckProfileKind, CheckProfileOf } from '../../domain/check.types';
import { CheckProfileNotFoundError } from '../../domain/check-profile-not-found.error';
import { ChecksSystemSource } from '../ports/checks-system-source.port';
import { GetCheckProfileQuery } from './get-check-profile.query';

function isProfileOf<K extends CheckProfileKind>(
  profile: CheckProfile,
  kind: K
): profile is CheckProfileOf<K> {
  return profile.kind === kind;
}

/**
 * Reads the profile from the campaign's pinned module at each call, through `ChecksSystemSource`;
 * a module without resolution profiles has none. An unknown id and a profile of another kind fail
 * alike, with `CheckProfileNotFoundError`.
 */
@QueryHandler(GetCheckProfileQuery)
export class GetCheckProfileHandler implements IQueryHandler<GetCheckProfileQuery> {
  constructor(private readonly systems: ChecksSystemSource) {}

  execute<K extends CheckProfileKind>(query: GetCheckProfileQuery<K>): Promise<CheckProfileOf<K>> {
    return promiseTry(() => {
      const profiles = this.systems.get(query.campaign.system).resolution?.profiles ?? [];
      // Module loading rejects duplicate profile ids, so the first match is the only one.
      const profile = profiles.find((candidate) => candidate.id === query.profileId);

      if (!profile || !isProfileOf(profile, query.kind)) {
        throw new CheckProfileNotFoundError(query.profileId);
      }

      return profile;
    });
  }
}
