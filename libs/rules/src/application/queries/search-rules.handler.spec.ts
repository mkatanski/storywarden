import { afterEach, describe, it, vi } from 'vitest';
import type { CampaignContext } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { closeRules, openRules } from '../../testing/rules-fixture';
import { SearchRulesQuery } from './search-rules.query';

afterEach(closeRules);

/** The pack of the module the static system source serves by default, which the campaign pins. */
const packId = 'example-fantasy@0.2.0';

const campaign: CampaignContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
};

describe('SearchRulesHandler', () => {
  it('searches the pinned pack, returns every hit and logs nothing', async () => {
    const hits = Array.from({ length: 7 }, (_, index) => ({
      packId,
      sectionId: `section-${String(index)}`,
      title: `Section ${String(index)}`,
      text: 'Rules text.'
    }));
    const { queryBus, eventLog, rules } = await openRules();
    const search = vi.spyOn(rules, 'search').mockReturnValue(hits);

    await expect(queryBus.execute(new SearchRulesQuery(campaign, 'grapple'))).resolves.toEqual(
      hits
    );
    expect(search).toHaveBeenCalledWith({ packId, term: 'grapple' });
    expect(eventLog.events).toEqual([]);
  });

  it('fails when the campaign is pinned to a module the system source does not serve', async () => {
    const { queryBus } = await openRules();

    await expect(
      queryBus.execute(
        new SearchRulesQuery(
          { ...campaign, system: { systemModuleId: 'missing', systemModuleVersion: '1.0.0' } },
          'grapple'
        )
      )
    ).rejects.toThrow('No system module missing@1.0.0 in this spec');
  });
});
