import { afterEach, describe, expect, it } from 'vitest';
import { closeChecks, openChecks } from '../../testing/checks-fixture';
import { checksCampaign } from '../../testing/checks-systems';
import type { CheckProfile, CheckProfileKind, SummedValue } from '../../domain/check.types';
import { CheckProfileNotFoundError } from '../../domain/check-profile-not-found.error';
import { GetCheckProfileHandler } from './get-check-profile.handler';
import { GetCheckProfileQuery } from './get-check-profile.query';

afterEach(closeChecks);

const modifier: SummedValue = { terms: [{ label: 'Flat', source: 'constant', value: 1 }] };

const profiles: CheckProfile[] = [
  { id: 'stealth', kind: 'check', modifier },
  { id: 'dex_save', kind: 'save', modifier },
  {
    id: 'longsword',
    kind: 'attack',
    modifier,
    target: {
      label: 'Armor class',
      source: 'derived_cache',
      scope: 'opponent',
      path: '/armor_class',
      targetKind: 'armor_class'
    }
  },
  {
    id: 'grapple',
    kind: 'contest',
    actorModifier: modifier,
    opponentModifier: modifier,
    ties: 'opponent_wins'
  }
];

/** The query handler, asked directly as a spec of one handler does. */
async function createLookup() {
  const handler = (await openChecks(profiles, () => null)).moduleRef.get(GetCheckProfileHandler);

  return (profileId: string, kind: CheckProfileKind, campaign = checksCampaign) =>
    handler.execute(new GetCheckProfileQuery(campaign, profileId, kind));
}

describe('GetCheckProfileHandler', () => {
  it('returns each profile by id for its kind', async () => {
    const profile = await createLookup();

    expect((await profile('stealth', 'check')).id).toBe('stealth');
    expect((await profile('dex_save', 'save')).id).toBe('dex_save');
    expect((await profile('longsword', 'attack')).id).toBe('longsword');
    expect((await profile('grapple', 'contest')).id).toBe('grapple');
  });

  it('reports an unknown profile id and a profile of another kind the same way', async () => {
    const profile = await createLookup();

    await expect(profile('missing', 'check')).rejects.toThrow(
      'Resolution profile not found: missing'
    );
    await expect(profile('dex_save', 'check')).rejects.toThrow(
      'Resolution profile not found: dex_save'
    );
    await expect(profile('stealth', 'save')).rejects.toThrow(
      'Resolution profile not found: stealth'
    );
    await expect(profile('grapple', 'attack')).rejects.toThrow(
      'Resolution profile not found: grapple'
    );
    await expect(profile('longsword', 'contest')).rejects.toThrow(
      'Resolution profile not found: longsword'
    );
    await expect(profile('missing', 'check')).rejects.toThrow(CheckProfileNotFoundError);
  });

  it('looks the profiles up in the module the campaign of the call is pinned to', async () => {
    const profile = await createLookup();

    await expect(
      profile('stealth', 'check', {
        ...checksCampaign,
        system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.1.0' }
      })
    ).rejects.toThrow('No system module example-fantasy@0.1.0 in this spec');
  });

  it('answers the query through the query bus', async () => {
    const { queryBus } = await openChecks(profiles, () => null);

    await expect(
      queryBus.execute(new GetCheckProfileQuery(checksCampaign, 'longsword', 'attack'))
    ).resolves.toBe(profiles[2]);
  });
});
