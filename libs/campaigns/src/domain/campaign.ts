import { AggregateRoot, type SystemModulePin } from '@storywarden/shared/domain';
import type { CampaignRecord } from './campaign.types';
import { CampaignCreatedEvent } from './events/campaign-created.event';
import { PolicyActivatedEvent } from './events/policy-activated.event';
import { PolicyVersionDraftedEvent } from './events/policy-version-drafted.event';
import type { PlayMode } from './play-mode.types';
import type { PolicyVersionRow } from './policy/policy-version.types';
import { PolicyVersionNotFoundError } from './policy-version-not-found.error';
import { PolicyVersion } from './policy-version';

/** The locale a new campaign starts with when its creator names none. */
export const DEFAULT_CAMPAIGN_LOCALE = 'en';

/** The policy version a new campaign starts with when its creator names none. */
export const FIRST_POLICY_VERSION = 1;

/** What a new campaign is created with; the locale and the first policy version have defaults. */
export type NewCampaign = {
  id: string;
  name: string;
  playMode: PlayMode;
  pin: SystemModulePin;
  locale?: string;
  activePolicyVersion?: number;
};

type CampaignEvent = CampaignCreatedEvent | PolicyVersionDraftedEvent | PolicyActivatedEvent;

/**
 * A campaign: its name and play mode, the exact system module version it is pinned to, and its
 * policy versions, one of them active. The pin is set when the campaign is created and never
 * changes, so every session of the campaign plays the same module. The campaign drafts its next
 * policy version and activates one, and the active version's policy sets its locale.
 */
export class Campaign extends AggregateRoot<CampaignEvent> {
  private readonly versions = new Map<number, PolicyVersion>();
  private activeVersion: number;
  private currentLocale: string;

  private constructor(
    id: string,
    readonly name: string,
    readonly playMode: PlayMode,
    readonly pin: SystemModulePin,
    locale: string,
    activePolicyVersion: number
  ) {
    super(id);
    this.currentLocale = locale;
    this.activeVersion = activePolicyVersion;
  }

  /** A new campaign, whose first policy version is active from the start. */
  static create(input: NewCampaign): Campaign {
    const campaign = new Campaign(
      input.id,
      input.name,
      input.playMode,
      Object.freeze({ ...input.pin }),
      input.locale ?? DEFAULT_CAMPAIGN_LOCALE,
      input.activePolicyVersion ?? FIRST_POLICY_VERSION
    );

    campaign.apply(new CampaignCreatedEvent(input.id, campaign.pin));

    return campaign;
  }

  /** A campaign as it was stored, with the lifecycle rows of its policy versions. */
  static restore(record: CampaignRecord, policyVersions: readonly PolicyVersionRow[]): Campaign {
    const campaign = new Campaign(
      record.id,
      record.name,
      record.playMode,
      Object.freeze({
        systemModuleId: record.systemModuleId,
        systemModuleVersion: record.systemModuleVersion
      }),
      record.locale,
      record.activePolicyVersion
    );

    for (const row of policyVersions) {
      campaign.versions.set(row.version, PolicyVersion.restore(row.version, row.status));
    }

    return campaign;
  }

  get locale(): string {
    return this.currentLocale;
  }

  get activePolicyVersion(): number {
    return this.activeVersion;
  }

  /** The campaign's policy versions, oldest first. */
  get policyVersions(): readonly PolicyVersion[] {
    return [...this.versions.values()].sort((left, right) => left.version - right.version);
  }

  /**
   * Drafts the next policy version, numbered after the active version and every version the
   * campaign has, and returns its number.
   */
  draftPolicyVersion(): number {
    const version = Math.max(this.activeVersion, ...this.versions.keys()) + 1;

    this.apply(new PolicyVersionDraftedEvent(this.id, version));

    return version;
  }

  /**
   * Makes `version` the active policy version, superseding the one active before, and takes
   * `locale`, the locale of that version's policy. Refuses a version the campaign does not have.
   */
  activatePolicyVersion(version: number, locale: string): void {
    if (!this.versions.has(version)) {
      throw new PolicyVersionNotFoundError(this.id, version);
    }

    this.apply(new PolicyActivatedEvent(this.id, version, locale));
  }

  /** The campaign as the repositories and queries return it. */
  toRecord(): CampaignRecord {
    return {
      id: this.id,
      name: this.name,
      playMode: this.playMode,
      systemModuleId: this.pin.systemModuleId,
      systemModuleVersion: this.pin.systemModuleVersion,
      locale: this.currentLocale,
      activePolicyVersion: this.activeVersion
    };
  }

  protected onCampaignCreatedEvent(): void {
    this.versions.set(this.activeVersion, PolicyVersion.initial(this.activeVersion));
  }

  protected onPolicyVersionDraftedEvent(event: PolicyVersionDraftedEvent): void {
    this.versions.set(event.version, PolicyVersion.draft(event.version));
  }

  protected onPolicyActivatedEvent(event: PolicyActivatedEvent): void {
    for (const policyVersion of this.versions.values()) {
      if (policyVersion.version === event.version) {
        policyVersion.activate();
      } else {
        policyVersion.supersede();
      }
    }

    this.activeVersion = event.version;
    this.currentLocale = event.locale;
  }
}
