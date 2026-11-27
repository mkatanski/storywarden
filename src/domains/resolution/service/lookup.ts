import type { RuntimeSubjectRef } from '#domains/actors/runtime-subject.js';
import type { ResolutionProfile } from '../types.js';

export type ResolutionSubject = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

export type ResolutionServiceOptions = {
  profiles: ResolutionProfile[];
  getSubject: (subject: RuntimeSubjectRef) => ResolutionSubject | null;
};

export type ResolutionLookup = ReturnType<typeof createResolutionLookup>;

/** Shape check only: an unknown kind or id is reported later as "subject not found". */
function isSubjectReference(value: unknown): value is RuntimeSubjectRef {
  return typeof value === 'object' && value !== null && 'kind' in value && 'id' in value;
}

/** Finds the profile and the runtime subjects a resolution request names. */
export function createResolutionLookup(options: ResolutionServiceOptions) {
  const profiles = new Map(options.profiles.map((profile) => [profile.id, profile] as const));

  function getProfile(profileId: string) {
    const profile = profiles.get(profileId);

    if (!profile) {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  function getCheckProfile(profileId: string) {
    const profile = getProfile(profileId);

    if (profile.kind !== 'check') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  function getSaveProfile(profileId: string) {
    const profile = getProfile(profileId);

    if (profile.kind !== 'save') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  function getAttackProfile(profileId: string) {
    const profile = getProfile(profileId);

    if (profile.kind !== 'attack') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  function getContestProfile(profileId: string) {
    const profile = getProfile(profileId);

    if (profile.kind !== 'contest') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  // A request built outside the typed tool path can lack a valid subject (for example one that
  // names its actor by character id), so the subject is checked as unknown input.
  function getRuntimeSubject(subject: unknown) {
    if (!isSubjectReference(subject)) {
      throw new Error('Resolution subject not found: invalid subject reference');
    }

    const runtimeSubject = options.getSubject(subject);

    if (!runtimeSubject) {
      if (subject.kind === 'character') {
        throw new Error(`Resolution character not found: ${subject.id}`);
      }

      throw new Error(`Resolution subject not found: ${subject.kind}:${subject.id}`);
    }

    return runtimeSubject;
  }

  return {
    getCheckProfile,
    getSaveProfile,
    getAttackProfile,
    getContestProfile,
    getRuntimeSubject
  };
}
