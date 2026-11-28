import { vi } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import {
  CharacterScope,
  RuntimeSubjectSheets,
  type RuntimeSubjectSheet
} from '@storywarden/characters';
import {
  DrizzleCharacterRepository,
  DrizzleEncounterEntityRepository
} from '@storywarden/characters/testing';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import { ChecksService } from '../application/checks.service';
import { CheckLookup } from '../application/checks-service/lookup';
import type { CheckProfile } from '../domain/check.types';
import { checksCampaign, StaticChecksSystemSource } from './checks-systems';

/** The sheet of the subject a request names, or null when the spec's campaign has none. */
export type FindSubjectSheet = (subject: RuntimeSubjectRef) => RuntimeSubjectSheet | null;

/**
 * The lookup of `checksCampaign`, pinned to a module whose resolution profiles are `profiles`. Its
 * subject sheets are built for real on an in-memory database, with `find` answered by
 * `findSubject` for that campaign, so a spec hands in sheets that stored characters and entities
 * could not hold.
 */
export function createCheckLookup(
  profiles: CheckProfile[],
  findSubject: FindSubjectSheet
): CheckLookup {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const subjectSheets = new RuntimeSubjectSheets(
    new CharacterScope(new DrizzleCharacterRepository(drizzle)),
    new DrizzleEncounterEntityRepository(drizzle)
  );

  vi.spyOn(subjectSheets, 'find').mockImplementation((campaign, subject) =>
    campaign.campaignId === checksCampaign.campaignId ? findSubject(subject) : null
  );

  return new CheckLookup(new StaticChecksSystemSource({ resolution: { profiles } }), subjectSheets);
}

/** The checks service over `createCheckLookup(profiles, findSubject)`. */
export function createChecksService(
  profiles: CheckProfile[],
  findSubject: FindSubjectSheet
): ChecksService {
  return new ChecksService(createCheckLookup(profiles, findSubject));
}
