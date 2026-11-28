import { Injectable } from '@nestjs/common';
import type { CampaignContext, RuntimeSubjectRef } from '@storywarden/shared/domain';
import { RuntimeSubjectSheets, type RuntimeSubjectSheet } from '@storywarden/characters';
import type { CheckProfile } from '../../domain/check.types';
import { ChecksSystemSource } from '../ports/checks-system-source.port';

/** A runtime subject as a check reads it: its module sheet and derived cache. */
export type CheckSubject = RuntimeSubjectSheet;

/** Shape check only: an unknown kind or id is reported later as "subject not found". */
function isSubjectReference(value: unknown): value is RuntimeSubjectRef {
  return typeof value === 'object' && value !== null && 'kind' in value && 'id' in value;
}

/**
 * Finds the profile and the runtime subjects a check request names, in the campaign of the call:
 * the profiles of the module it is pinned to (none when the module has none), and the subjects
 * the campaign can name.
 */
@Injectable()
export class CheckLookup {
  constructor(
    private readonly systems: ChecksSystemSource,
    private readonly subjectSheets: RuntimeSubjectSheets
  ) {}

  getCheckProfile(campaign: CampaignContext, profileId: string) {
    const profile = this.getProfile(campaign, profileId);

    if (profile.kind !== 'check') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  getSaveProfile(campaign: CampaignContext, profileId: string) {
    const profile = this.getProfile(campaign, profileId);

    if (profile.kind !== 'save') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  getAttackProfile(campaign: CampaignContext, profileId: string) {
    const profile = this.getProfile(campaign, profileId);

    if (profile.kind !== 'attack') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  getContestProfile(campaign: CampaignContext, profileId: string) {
    const profile = this.getProfile(campaign, profileId);

    if (profile.kind !== 'contest') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  // A request built outside the typed tool path can lack a valid subject (for example one that
  // names its actor by character id), so the subject is checked as unknown input.
  getRuntimeSubject(campaign: CampaignContext, subject: unknown): CheckSubject {
    if (!isSubjectReference(subject)) {
      throw new Error('Resolution subject not found: invalid subject reference');
    }

    const runtimeSubject = this.subjectSheets.find(campaign, subject);

    if (!runtimeSubject) {
      if (subject.kind === 'character') {
        throw new Error(`Resolution character not found: ${subject.id}`);
      }

      throw new Error(`Resolution subject not found: ${subject.kind}:${subject.id}`);
    }

    return runtimeSubject;
  }

  // Module loading rejects duplicate profile ids, so the first match is the only one.
  private getProfile(campaign: CampaignContext, profileId: string): CheckProfile {
    const profiles = this.systems.get(campaign.system).resolution?.profiles ?? [];
    const profile = profiles.find((candidate) => candidate.id === profileId);

    if (!profile) {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }
}
