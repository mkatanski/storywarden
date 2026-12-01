import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import type { CharacterRulesLookups } from '@storywarden/characters';
import { StaticCharacterRulesLookups } from '@storywarden/characters/testing';
import { REPO_SYSTEMS_ROOT, srd5eBasicLookup } from '@storywarden/game-systems/testing';

/**
 * The numbers of `srd5e-basic`'s wolf that the `srd5e_v1` provider reads for an encounter entity's
 * derived cache, which an entity's instantiation computes to start its resources. Its Armor Class
 * is the one the record's module sheet gives the longsword attack (`defense.armor_class`).
 */
const WOLF_STAT_BLOCK = {
  armorClass: 12,
  hitPoints: { average: 11 },
  abilities: {
    strength: { modifier: 2, save: 2 },
    dexterity: { modifier: 2, save: 2 },
    constitution: { modifier: 1, save: 1 },
    intelligence: { modifier: -4, save: -4 },
    wisdom: { modifier: 1, save: 1 },
    charisma: { modifier: -2, save: -2 }
  },
  skills: { perception: 5, stealth: 4 },
  actions: [{ id: 'bite', name: 'Bite', attackBonus: 4 }]
};

/**
 * Copies `example-fantasy@0.2.0` under `systemsRoot` as a new module with the advancement-derived
 * actor state capability, a `creature` compendium kind with a wolf whose stat block the
 * `srd5e_v1` provider reads, and a longsword attack that reads its target from the module sheet.
 * `systemsRoot` must be a temporary folder: tests never write into the repository's `systems/`
 * folder, which other test files read at the same time.
 */
export async function createCapabilityEnabledSystem(systemsRoot: string) {
  const systemId = `advancement-derived-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const systemVersion = '0.0.1';
  const sourceRoot = path.join(REPO_SYSTEMS_ROOT, 'example-fantasy', '0.2.0');
  const targetRoot = path.join(systemsRoot, systemId, systemVersion);
  const modulePath = path.join(targetRoot, 'module.yaml');

  await fs.cp(sourceRoot, targetRoot, { recursive: true });

  const moduleDocument = YAML.parse(await fs.readFile(modulePath, 'utf8')) as Record<
    string,
    unknown
  >;
  moduleDocument.id = systemId;
  moduleDocument.version = systemVersion;
  moduleDocument.capabilities = {
    families: ['rules_compendium_access', 'advancement_derived_actor_state'],
    advancementDerivedActorState: {
      provider: 'srd5e_v1',
      config: 'capabilities/advancement-derived-state.yaml'
    }
  };

  await fs.mkdir(path.join(targetRoot, 'capabilities'), { recursive: true });
  await fs.writeFile(modulePath, YAML.stringify(moduleDocument), 'utf8');
  await fs.writeFile(
    path.join(targetRoot, 'capabilities', 'advancement-derived-state.yaml'),
    'canonicalAdvancementPath: /mechanics/advancement',
    'utf8'
  );

  const definitionsPath = path.join(targetRoot, 'compendium', 'definitions.yaml');
  const definitions = YAML.parse(await fs.readFile(definitionsPath, 'utf8')) as {
    kinds: Array<Record<string, unknown>>;
  };
  definitions.kinds.push({
    id: 'creature',
    dataSchema: 'schema/creature.schema.yaml',
    filterableFacetKeys: ['role']
  });
  await fs.writeFile(definitionsPath, YAML.stringify(definitions), 'utf8');
  await fs.writeFile(
    path.join(targetRoot, 'compendium', 'schema', 'creature.schema.yaml'),
    ['type: object', 'additionalProperties: true'].join('\n'),
    'utf8'
  );

  const recordsPath = path.join(targetRoot, 'compendium', 'records.yaml');
  const recordsDocument = YAML.parse(await fs.readFile(recordsPath, 'utf8')) as {
    records: Array<Record<string, unknown>>;
  };
  recordsDocument.records.push({
    kind: 'creature',
    id: 'wolf',
    name: 'Wolf',
    aliases: [],
    summary: 'A lean hunting wolf.',
    text: 'A fast predator that fights with tooth and momentum.',
    tags: ['beast'],
    facets: [
      {
        key: 'role',
        type: 'string',
        value: 'skirmisher'
      }
    ],
    linkedRules: [{ kind: 'rules_section', id: 'initiative' }],
    relationships: [],
    source: [{ sourceId: 'core_rules', citation: 'Core Rules', locator: 'Wolf' }],
    data: {
      defense: {
        armor_class: WOLF_STAT_BLOCK.armorClass
      },
      ...WOLF_STAT_BLOCK
    }
  });
  await fs.writeFile(recordsPath, YAML.stringify(recordsDocument), 'utf8');

  const profilesPath = path.join(targetRoot, 'resolution', 'profiles.yaml');
  const profilesDocument = YAML.parse(await fs.readFile(profilesPath, 'utf8')) as {
    profiles: Array<Record<string, unknown>>;
  };
  const longswordAttack = profilesDocument.profiles.find(
    (profile) => profile.id === 'longsword_attack'
  );

  if (longswordAttack && typeof longswordAttack.target === 'object' && longswordAttack.target) {
    (longswordAttack.target as Record<string, unknown>).source = 'module_sheet';
  }

  await fs.writeFile(profilesPath, YAML.stringify(profilesDocument), 'utf8');

  return {
    systemId,
    systemVersion
  };
}

/**
 * The rules lookups of a capability-enabled system: the `srd5e_v1` lookup over `srd5e-basic`'s
 * compendium, whose items and classes it reads, except that a character's advancement grants the
 * spell `powerId`.
 */
export function createSpellGrantRulesLookups(powerId: string): CharacterRulesLookups {
  return new StaticCharacterRulesLookups({
    advancementDerivedStateLookup: {
      ...srd5eBasicLookup(),
      resolveGrantedAccess: () => [{ kind: 'spell' as const, id: powerId }]
    }
  });
}
