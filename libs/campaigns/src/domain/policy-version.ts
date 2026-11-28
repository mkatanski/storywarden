import { Entity } from '@storywarden/shared/domain';
import type { PolicyVersionStatus } from './policy/policy-version.types';

/**
 * One version of a campaign's policy, and where it is in its lifecycle: a draft until it is
 * activated, active while the campaign plays by it, and superseded once another version is
 * activated. A superseded version can be activated again; a draft stays a draft until then. Its
 * campaign changes it, and keeps exactly one version active.
 */
export class PolicyVersion extends Entity {
  private constructor(
    readonly version: number,
    private lifecycle: PolicyVersionStatus
  ) {
    super(String(version));
  }

  /** A new draft version. */
  static draft(version: number): PolicyVersion {
    return new PolicyVersion(version, 'draft');
  }

  /** The version a new campaign starts with, active from the start. */
  static initial(version: number): PolicyVersion {
    return new PolicyVersion(version, 'active');
  }

  /** A version as it was stored. */
  static restore(version: number, status: PolicyVersionStatus): PolicyVersion {
    return new PolicyVersion(version, status);
  }

  get status(): PolicyVersionStatus {
    return this.lifecycle;
  }

  /** Makes this the version the campaign plays by. */
  activate(): void {
    this.lifecycle = 'active';
  }

  /** Retires this version when another one is activated; a draft or a superseded one stays. */
  supersede(): void {
    if (this.lifecycle === 'active') {
      this.lifecycle = 'superseded';
    }
  }
}
