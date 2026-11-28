import { describe, expect, it } from 'vitest';
import { Campaign } from './campaign';
import { CampaignCreatedEvent } from './events/campaign-created.event';
import { PolicyActivatedEvent } from './events/policy-activated.event';
import { PolicyVersionDraftedEvent } from './events/policy-version-drafted.event';

const pin = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };

function newCampaign() {
  return Campaign.create({ id: 'camp-1', name: 'Ashfall', playMode: 'solo', pin });
}

function stored(policyVersions: { version: number; status: 'draft' | 'active' | 'superseded' }[]) {
  return Campaign.restore(
    {
      id: 'camp-1',
      name: 'Ashfall',
      playMode: 'solo',
      ...pin,
      locale: 'en',
      activePolicyVersion: 1
    },
    policyVersions.map((row) => ({
      campaignId: 'camp-1',
      createdAt: '2026-04-19 10:00:00',
      activatedAt: null,
      ...row
    }))
  );
}

const statuses = (campaign: Campaign) =>
  campaign.policyVersions.map(({ version, status }) => ({ version, status }));

describe('Campaign', () => {
  it('starts with its first policy version active, in English unless it names a locale', () => {
    const campaign = newCampaign();

    expect(campaign.toRecord()).toEqual({
      id: 'camp-1',
      name: 'Ashfall',
      playMode: 'solo',
      ...pin,
      locale: 'en',
      activePolicyVersion: 1
    });
    expect(statuses(campaign)).toEqual([{ version: 1, status: 'active' }]);
    expect(campaign.getUncommittedEvents()).toEqual([new CampaignCreatedEvent('camp-1', pin)]);
  });

  it('keeps the pin it was created with, whatever happens to the input', () => {
    const input = { ...pin };
    const campaign = Campaign.create({
      id: 'camp-1',
      name: 'Ashfall',
      playMode: 'solo',
      pin: input
    });

    input.systemModuleVersion = '9.9.9';

    expect(campaign.pin).toEqual(pin);
    expect(Object.isFrozen(campaign.pin)).toBe(true);
  });

  it('drafts the next version after the active one and every version it has', () => {
    const campaign = stored([
      { version: 1, status: 'active' },
      { version: 4, status: 'draft' }
    ]);

    expect(campaign.draftPolicyVersion()).toBe(5);
    expect(statuses(campaign)).toEqual([
      { version: 1, status: 'active' },
      { version: 4, status: 'draft' },
      { version: 5, status: 'draft' }
    ]);
    expect(campaign.activePolicyVersion).toBe(1);
    expect(campaign.getUncommittedEvents()).toEqual([new PolicyVersionDraftedEvent('camp-1', 5)]);
  });

  it('activates a version, supersedes the active one, and takes its locale', () => {
    const campaign = stored([
      { version: 1, status: 'active' },
      { version: 2, status: 'draft' },
      { version: 3, status: 'draft' }
    ]);

    campaign.activatePolicyVersion(2, 'pl');

    expect(statuses(campaign)).toEqual([
      { version: 1, status: 'superseded' },
      { version: 2, status: 'active' },
      { version: 3, status: 'draft' }
    ]);
    expect(campaign.activePolicyVersion).toBe(2);
    expect(campaign.locale).toBe('pl');
    expect(campaign.getUncommittedEvents()).toEqual([new PolicyActivatedEvent('camp-1', 2, 'pl')]);
  });

  it('activates a superseded version again', () => {
    const campaign = stored([
      { version: 1, status: 'superseded' },
      { version: 2, status: 'active' }
    ]);

    campaign.activatePolicyVersion(1, 'en');

    expect(statuses(campaign)).toEqual([
      { version: 1, status: 'active' },
      { version: 2, status: 'superseded' }
    ]);
  });

  it('refuses to activate a version it does not have, and records nothing', () => {
    const campaign = stored([{ version: 1, status: 'active' }]);

    expect(() => {
      campaign.activatePolicyVersion(3, 'en');
    }).toThrow('Cannot activate missing policy version 3 for campaign camp-1');
    expect(campaign.activePolicyVersion).toBe(1);
    expect(campaign.getUncommittedEvents()).toEqual([]);
  });
});
