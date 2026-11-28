import type { SystemModulePin } from '@storywarden/shared/domain';
import {
  CharactersSystemSource,
  type CharactersSystem
} from '../application/ports/characters-system-source.port';
import { AdvancementProviders } from '../application/ports/advancement-providers.port';
import { CharacterRulesLookups } from '../application/ports/character-rules-lookups.port';
import type {
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProviderRegistry
} from '../application/ports/advancement-providers.port';
import type { OwnedRuntimeCollectionsLookup } from '../application/ports/character-rules-lookups.port';

/**
 * A system module as the characters context reads it, for specs that need only some of its
 * definitions: `example-fantasy@0.2.0` with no resources, effects or recoveries, a character
 * contract whose files do not exist, and the given fields on top.
 */
export function charactersSystem(overrides: Partial<CharactersSystem> = {}): CharactersSystem {
  return {
    id: 'example-fantasy',
    version: '0.2.0',
    resources: { resources: [], recoveries: [] },
    effects: { effects: [] },
    character: {
      schemaPath: 'schema/character.yaml',
      creationPath: 'creation/character.yaml',
      mappings: { displayName: '/identity/name', summary: [] }
    },
    ...overrides
  };
}

/**
 * The system source game-systems binds, over the modules a spec hands in: each answers the pin of
 * its id and version, and any other pin throws.
 */
export class StaticCharactersSystemSource extends CharactersSystemSource {
  private readonly systems: Map<string, CharactersSystem>;

  constructor(...systems: CharactersSystem[]) {
    super();
    this.systems = new Map(systems.map((system) => [`${system.id}@${system.version}`, system]));
  }

  override get(pin: SystemModulePin): CharactersSystem {
    const key = `${pin.systemModuleId}@${pin.systemModuleVersion}`;
    const system = this.systems.get(key);

    if (!system) {
      throw new Error(`No system module ${key} in this spec`);
    }

    return system;
  }
}

/** The advancement providers game-systems binds, as a registry a spec builds. */
export class StaticAdvancementProviders extends AdvancementProviders {
  constructor(override readonly registry: AdvancementDerivedStateProviderRegistry = {}) {
    super();
  }
}

/** The lookups a spec hands to `StaticCharacterRulesLookups`; a missing one is `undefined`. */
export type StaticCharacterRules = {
  advancementDerivedStateLookup?: AdvancementDerivedStateLookup;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
};

/**
 * The rules lookups game-systems binds, as a spec sets them: the same lookups for every pin, and
 * none by default.
 */
export class StaticCharacterRulesLookups extends CharacterRulesLookups {
  constructor(private readonly rules: StaticCharacterRules = {}) {
    super();
  }

  override advancementDerivedStateLookup(): AdvancementDerivedStateLookup | undefined {
    return this.rules.advancementDerivedStateLookup;
  }

  override ownedRuntimeCollectionsLookup(): OwnedRuntimeCollectionsLookup | undefined {
    return this.rules.ownedRuntimeCollectionsLookup;
  }
}
