import { afterEach, describe, it } from 'vitest';
import type { CampaignContext } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import type { RulesSystem } from '../ports/rules-system-source.port';
import { closeRules, openRules } from '../../testing/rules-fixture';
import { IndexRulesPackCommand } from './index-rules-pack.command';

afterEach(closeRules);

const campaign: CampaignContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'demo', systemModuleVersion: '0.1.0' }
};

/** The module `demo@0.1.0` with the rules sections `rules`. */
function demoSystem(rules: RulesSystem['rules']): RulesSystem {
  return { id: 'demo', version: '0.1.0', rules };
}

const stealth = {
  id: 'stealth',
  title: 'Stealth',
  text: 'Roll stealth when sneaking.',
  tags: [],
  linkedRules: [],
  relationships: [],
  source: []
};

describe('IndexRulesPackHandler', () => {
  it('indexes the rules pack of the pinned module under its id', async () => {
    const { commandBus, rules } = await openRules(demoSystem([stealth]));

    await commandBus.execute(new IndexRulesPackCommand(campaign));

    expect(rules.search({ packId: 'demo@0.1.0', term: 'sneaking' })).toEqual([
      {
        packId: 'demo@0.1.0',
        sectionId: 'stealth',
        title: 'Stealth',
        text: 'Roll stealth when sneaking.'
      }
    ]);
  });

  it('keeps the indexed pack when the module holds a pack that fails its checks', async () => {
    const { commandBus, rules } = await openRules(demoSystem([stealth, stealth]));
    rules.indexPack({
      id: 'demo@0.1.0',
      system: 'demo',
      version: '0.1.0',
      sections: [{ id: 'initiative', title: 'Initiative', text: 'Act in order.' }]
    });

    await expect(commandBus.execute(new IndexRulesPackCommand(campaign))).rejects.toThrow(
      'Duplicate rules section id: stealth'
    );
    expect(rules.search({ packId: 'demo@0.1.0', term: 'order' })).toEqual([
      expect.objectContaining({ sectionId: 'initiative' })
    ]);
  });
});
