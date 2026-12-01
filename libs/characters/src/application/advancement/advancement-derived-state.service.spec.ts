import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AdvancementDerivedStateService } from './advancement-derived-state.service';
import { defined } from '@storywarden/shared/testing';
import { CharacterDerivedStateRepository } from '../ports/character-derived-state.repository';
import type { CharacterDerivedStateRecord } from '../../domain/advancement.types';
import {
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharactersSystemSource
} from '../../testing/characters-systems';
import { charactersCampaign } from '../../testing/characters-contexts';
import { DerivedStateCompileError } from '../../domain/derived-state-compile.error';
import { InvalidAdvancementLookupError } from '../../domain/invalid-advancement-lookup.error';
import type { RegisteredAdvancementDerivedStateProvider } from '../ports/advancement-providers.port';
import { NO_OWNED_COLLECTION_RULES } from '../../domain/owned-collection-rules';
import { withLookupCheck } from './provider-registry';

/** A derived-state store that holds one stored record and keeps what is upserted. */
class OneRecordRepository extends CharacterDerivedStateRepository {
  constructor(private readonly stored: CharacterDerivedStateRecord) {
    super();
  }

  override upsert(): void {
    // The spec reads the upserts from a spy on this method.
  }

  override get(characterId: string): CharacterDerivedStateRecord | null {
    return characterId === this.stored.characterId ? this.stored : null;
  }
}

/** A service whose campaign's module names `provider`. */
function serviceWith(provider: RegisteredAdvancementDerivedStateProvider) {
  return new AdvancementDerivedStateService(
    new OneRecordRepository({
      characterId: 'none',
      advancementState: { tracks: [] },
      document: {
        providerId: 'srd5e_v1',
        providerVersion: '3',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-20T11:00:00.000Z',
        outputs: []
      }
    }),
    new StaticAdvancementProviders({ srd5e_v1: provider }),
    new StaticCharactersSystemSource(
      charactersSystem({
        advancementDerivedActorState: {
          provider: 'srd5e_v1',
          configPath: '/tmp/advancement-derived-state.yaml',
          config: { canonicalAdvancementPath: '/mechanics/advancement' }
        }
      })
    )
  );
}

/**
 * A compile of Elian's sheet through a service over `provider`, the provider of the campaign's
 * module, with an empty lookup.
 */
function serviceOver(provider: RegisteredAdvancementDerivedStateProvider) {
  const service = serviceWith(provider);

  return () =>
    service.compile(charactersCampaign('cmp_1'), {
      characterId: 'pc_cleric_1',
      sheetVersion: 1,
      moduleSheet: { identity: { name: 'Elian' } },
      lookup: {}
    });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-20T12:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AdvancementDerivedStateService', () => {
  it('marks missing or mismatched persisted projections as stale and upserts compiled documents', () => {
    const repo = new OneRecordRepository({
      characterId: 'pc_1',
      advancementState: { tracks: [] },
      document: {
        providerId: 'srd5e_v1',
        providerVersion: '0',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-20T11:00:00.000Z',
        outputs: []
      }
    });
    const upsert = vi.spyOn(repo, 'upsert');

    const fakeProvider = {
      id: 'srd5e_v1',
      version: '1',
      compile: vi.fn().mockReturnValue({
        advancementState: { tracks: [] },
        providerAdvancementView: { tracks: [] },
        document: {
          providerId: 'srd5e_v1',
          providerVersion: '1',
          sourceSheetVersion: 2,
          compiledAt: '2026-04-20T12:00:00.000Z',
          outputs: [{ kind: 'numeric_value', id: 'proficiency_bonus', value: 2 }]
        },
        derivedCacheView: {
          progression: {
            proficiencyBonus: 2
          }
        }
      })
    };

    const service = new AdvancementDerivedStateService(
      repo,
      new StaticAdvancementProviders({
        srd5e_v1: fakeProvider
      }),
      new StaticCharactersSystemSource(
        charactersSystem({
          id: 'srd5e-basic',
          version: '1.0.0',
          advancementDerivedActorState: {
            provider: 'srd5e_v1',
            configPath: '/tmp/advancement-derived-state.yaml',
            config: {
              canonicalAdvancementPath: '/mechanics/advancement'
            }
          }
        })
      )
    );
    const campaign = charactersCampaign('cmp_1', {
      system: { systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' }
    });

    const character = {
      id: 'pc_1',
      campaignId: 'cmp_1',
      systemModuleId: 'srd5e-basic',
      systemModuleVersion: '1.0.0',
      kind: 'player',
      sheetVersion: 2,
      moduleSheet: {
        mechanics: {
          advancement: {
            tracks: []
          }
        }
      },
      derivedCache: {}
    };

    expect(service.needsRebuild(campaign, { character })).toBe(true);

    const compiled = service.compile(campaign, {
      characterId: character.id,
      sheetVersion: character.sheetVersion,
      moduleSheet: character.moduleSheet,
      // The fake provider reads no lookup.
      lookup: {}
    });

    service.upsert({
      characterId: character.id,
      compiled: defined(compiled, 'compiled projection')
    });

    expect(fakeProvider.compile).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith({
      characterId: 'pc_1',
      advancementState: { tracks: [] },
      document: {
        providerId: 'srd5e_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [{ kind: 'numeric_value', id: 'proficiency_bonus', value: 2 }]
      }
    });
  });
  it('names the character and the provider when the provider fails to compile it', () => {
    const failure = new Error(`The module's compendium has no item "longsword"`);
    const compile = serviceOver({
      id: 'srd5e_v1',
      version: '3',
      compile: () => {
        throw failure;
      }
    });

    expect(compile).toThrow(
      new DerivedStateCompileError(
        {
          characterId: 'pc_cleric_1',
          characterName: 'Elian',
          providerId: 'srd5e_v1',
          providerVersion: '3'
        },
        failure
      )
    );
    expect(compile).toThrow(
      `Character "Elian" (pc_cleric_1) cannot be compiled by advancement provider srd5e_v1: The module's compendium has no item "longsword"`
    );
  });

  it('lets a lookup of the wrong shape through unwrapped, since it is the wiring, not a character', () => {
    const compile = serviceOver(
      withLookupCheck({
        id: 'srd5e_v1',
        version: '3',
        lookupSchema: z.object({ proficiencyBonus: z.number() }),
        compile: () => {
          throw new Error('not reached');
        }
      })
    );

    expect(compile).toThrow(InvalidAdvancementLookupError);
    expect(compile).not.toThrow(DerivedStateCompileError);
  });

  it("reads the rules the provider sets for a character's sheet, with the module's config and the lookup", () => {
    const rules = { ...NO_OWNED_COLLECTION_RULES, describePreparation: () => ['none'] };
    const ownedCollectionRules = vi.fn().mockReturnValue(rules);
    const service = serviceWith({
      id: 'srd5e_v1',
      version: '3',
      compile: () => {
        throw new Error('not reached');
      },
      ownedCollectionRules
    });
    const moduleSheet = { identity: { name: 'Elian' } };
    const lookup = { proficiencyBonus: 2 };

    expect(
      service.ownedCollectionRules(charactersCampaign('cmp_1'), {
        characterId: 'pc_cleric_1',
        moduleSheet,
        lookup
      })
    ).toBe(rules);
    expect(ownedCollectionRules).toHaveBeenCalledWith({
      moduleSheet,
      config: { canonicalAdvancementPath: '/mechanics/advancement' },
      lookup
    });
    expect(() =>
      service.ownedCollectionRules(charactersCampaign('cmp_1'), {
        characterId: 'pc_cleric_1',
        moduleSheet,
        lookup: undefined
      })
    ).toThrow(
      'advancementDerivedStateLookup is required for the owned-collection rules of advancement provider srd5e_v1'
    );
  });

  it('has no rules for a provider that sets none, or a module without a provider', () => {
    const provider = {
      id: 'srd5e_v1',
      version: '3',
      compile: () => {
        throw new Error('not reached');
      }
    };
    const input = { characterId: 'pc_1', moduleSheet: {}, lookup: undefined };
    const withoutProvider = new AdvancementDerivedStateService(
      new OneRecordRepository({
        characterId: 'none',
        advancementState: { tracks: [] },
        document: {
          providerId: 'srd5e_v1',
          providerVersion: '3',
          sourceSheetVersion: 1,
          compiledAt: '2026-04-20T11:00:00.000Z',
          outputs: []
        }
      }),
      new StaticAdvancementProviders({ srd5e_v1: provider }),
      new StaticCharactersSystemSource(charactersSystem())
    );

    expect(
      serviceWith(provider).ownedCollectionRules(charactersCampaign('cmp_1'), input)
    ).toBeNull();
    expect(withoutProvider.ownedCollectionRules(charactersCampaign('cmp_1'), input)).toBeNull();
  });

  it('names the character when the provider cannot read its sheet for the rules', () => {
    const failure = new Error(`The module's compendium has no class "Wizard"`);
    const service = serviceWith({
      id: 'srd5e_v1',
      version: '3',
      compile: () => {
        throw new Error('not reached');
      },
      ownedCollectionRules: () => {
        throw failure;
      }
    });

    expect(() =>
      service.ownedCollectionRules(charactersCampaign('cmp_1'), {
        characterId: 'pc_cleric_1',
        moduleSheet: { identity: { name: 'Elian' } },
        lookup: {}
      })
    ).toThrow(
      `Character "Elian" (pc_cleric_1) cannot be compiled by advancement provider srd5e_v1: The module's compendium has no class "Wizard"`
    );
  });
});
