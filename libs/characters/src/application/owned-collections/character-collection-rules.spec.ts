import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn, seedCampaign } from '@storywarden/core/testing';
import {
  NO_OWNED_COLLECTION_RULES,
  type OwnedCollectionRules
} from '../../domain/owned-collection-rules';
import { DrizzleCharacterDerivedStateRepository } from '../../infrastructure/persistence/drizzle-character-derived-state.repository';
import { DrizzleCharacterRepository } from '../../infrastructure/persistence/drizzle-character.repository';
import { charactersCampaign } from '../../testing/characters-contexts';
import {
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from '../../testing/characters-systems';
import { AdvancementDerivedStateService } from '../advancement/advancement-derived-state.service';
import { CharacterCollectionRules } from './character-collection-rules';

const lookup = { classes: ['Cleric'] };
const sheetRules: OwnedCollectionRules = {
  ...NO_OWNED_COLLECTION_RULES,
  describePreparation: () => ['the sheet rules']
};

/**
 * `CharacterCollectionRules` over campaign `camp_a` on a module whose provider sets the rules the
 * returned spy builds, campaign `camp_b` on one without advancement, and character `pc_1` of
 * `camp_a`.
 */
function seedRules() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  seedCampaign(db, { id: 'camp_a' });
  seedCampaign(db, { id: 'camp_b' });
  const drizzle = drizzleDatabaseOn(db);
  const characters = new DrizzleCharacterRepository(drizzle);
  const ownedCollectionRules = vi.fn<() => OwnedCollectionRules>().mockReturnValue(sheetRules);
  const pin = { systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' };
  const derivedState = new AdvancementDerivedStateService(
    new DrizzleCharacterDerivedStateRepository(drizzle),
    new StaticAdvancementProviders({
      srd5e_v1: {
        id: 'srd5e_v1',
        version: '3',
        compile: () => {
          throw new Error('The rules compile nothing.');
        },
        ownedCollectionRules
      }
    }),
    new StaticCharactersSystemSource(
      charactersSystem(),
      charactersSystem({
        id: 'srd5e-basic',
        version: '1.0.0',
        advancementDerivedActorState: {
          provider: 'srd5e_v1',
          configPath: 'capabilities/advancement-derived-state.yaml',
          config: { canonicalAdvancementPath: '/mechanics/advancement' }
        }
      })
    )
  );

  characters.upsert({
    id: 'pc_1',
    campaignId: 'camp_a',
    ...pin,
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: { identity: { name: 'Elian', className: 'Cleric' } }
  });

  return {
    rules: new CharacterCollectionRules(
      characters,
      derivedState,
      new StaticCharacterRulesLookups({ advancementDerivedStateLookup: lookup })
    ),
    ownedCollectionRules,
    withAdvancement: charactersCampaign('camp_a', { system: pin }),
    withoutAdvancement: charactersCampaign('camp_b')
  };
}

const owner = { kind: 'character', id: 'pc_1' } as const;

describe('CharacterCollectionRules', () => {
  it("reads the provider's rules for the character's stored sheet, or for a given one", () => {
    const { rules, ownedCollectionRules, withAdvancement } = seedRules();
    const config = { canonicalAdvancementPath: '/mechanics/advancement' };

    expect(rules.of(withAdvancement, owner)).toBe(sheetRules);
    expect(
      rules.forSheet(withAdvancement, {
        characterId: 'pc_1',
        moduleSheet: { identity: { className: 'Fighter' } }
      })
    ).toBe(sheetRules);
    expect(ownedCollectionRules.mock.calls).toEqual([
      [{ moduleSheet: { identity: { name: 'Elian', className: 'Cleric' } }, config, lookup }],
      [{ moduleSheet: { identity: { className: 'Fighter' } }, config, lookup }]
    ]);
  });

  it('has none for a module without advancement, and reads no character for it', () => {
    const { rules, ownedCollectionRules, withoutAdvancement } = seedRules();

    expect(rules.of(withoutAdvancement, { kind: 'character', id: 'missing' })).toBe(
      NO_OWNED_COLLECTION_RULES
    );
    expect(ownedCollectionRules).not.toHaveBeenCalled();
  });

  it('refuses a character the campaign does not hold', () => {
    const { rules, withAdvancement } = seedRules();

    expect(() => rules.of(withAdvancement, { kind: 'character', id: 'pc_2' })).toThrow(
      'Character not found: pc_2'
    );
    expect(() => rules.of({ ...withAdvancement, campaignId: 'camp_b' }, owner)).toThrow(
      'Character not found: pc_1'
    );
  });
});
