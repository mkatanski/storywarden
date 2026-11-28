import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { RuntimeSubjectSheet } from '@storywarden/characters';
import type { ResolutionProfile } from '../../domain/check.types';

/** A runtime subject as resolution reads it: its module sheet and derived cache. */
export type ResolutionSubject = RuntimeSubjectSheet;

/** Finds the runtime subject a request names, or null when the campaign has no such subject. */
export type ResolutionSubjects = {
  find: (subject: RuntimeSubjectRef) => ResolutionSubject | null;
};

/** Shape check only: an unknown kind or id is reported later as "subject not found". */
function isSubjectReference(value: unknown): value is RuntimeSubjectRef {
  return typeof value === 'object' && value !== null && 'kind' in value && 'id' in value;
}

/** Finds the profile and the runtime subjects a resolution request names. */
export class ResolutionLookup {
  private readonly profiles: Map<string, ResolutionProfile>;

  constructor(
    profiles: ResolutionProfile[],
    private readonly subjects: ResolutionSubjects
  ) {
    this.profiles = new Map(profiles.map((profile) => [profile.id, profile] as const));
  }

  getCheckProfile(profileId: string) {
    const profile = this.getProfile(profileId);

    if (profile.kind !== 'check') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  getSaveProfile(profileId: string) {
    const profile = this.getProfile(profileId);

    if (profile.kind !== 'save') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  getAttackProfile(profileId: string) {
    const profile = this.getProfile(profileId);

    if (profile.kind !== 'attack') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  getContestProfile(profileId: string) {
    const profile = this.getProfile(profileId);

    if (profile.kind !== 'contest') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  // A request built outside the typed tool path can lack a valid subject (for example one that
  // names its actor by character id), so the subject is checked as unknown input.
  getRuntimeSubject(subject: unknown): ResolutionSubject {
    if (!isSubjectReference(subject)) {
      throw new Error('Resolution subject not found: invalid subject reference');
    }

    const runtimeSubject = this.subjects.find(subject);

    if (!runtimeSubject) {
      if (subject.kind === 'character') {
        throw new Error(`Resolution character not found: ${subject.id}`);
      }

      throw new Error(`Resolution subject not found: ${subject.kind}:${subject.id}`);
    }

    return runtimeSubject;
  }

  private getProfile(profileId: string): ResolutionProfile {
    const profile = this.profiles.get(profileId);

    if (!profile) {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }
}
