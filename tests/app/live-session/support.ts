import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';

const tempDirs: string[] = [];
const tempSystemRoots: string[] = [];

export async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codex-dm-live-'));
  tempDirs.push(dir);
  return dir;
}

/** Removes every temp data dir and temp system module created by the current test. */
export async function cleanupTempDirs() {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
  await Promise.all(
    tempSystemRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true }))
  );
}

export async function createCapabilityEnabledRepoSystem() {
  const systemId = `advancement-derived-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const version = '0.0.1';
  const sourceRoot = path.join(process.cwd(), 'systems', 'example-fantasy', '0.2.0');
  const systemRoot = path.join(process.cwd(), 'systems', systemId);
  const targetRoot = path.join(systemRoot, version);
  const modulePath = path.join(targetRoot, 'module.yaml');

  tempSystemRoots.push(systemRoot);
  await fs.cp(sourceRoot, targetRoot, { recursive: true });

  const moduleDocument = YAML.parse(await fs.readFile(modulePath, 'utf8')) as Record<
    string,
    unknown
  >;
  moduleDocument.id = systemId;
  moduleDocument.version = version;
  moduleDocument.capabilities = {
    families: ['rules_compendium_access', 'advancement_derived_actor_state'],
    advancementDerivedActorState: {
      provider: 'dnd5e_srd_v1',
      config: 'capabilities/advancement-derived-state.yaml'
    }
  };

  await fs.mkdir(path.join(targetRoot, 'capabilities'), { recursive: true });
  await fs.writeFile(modulePath, YAML.stringify(moduleDocument), 'utf8');
  await fs.writeFile(
    path.join(targetRoot, 'capabilities', 'advancement-derived-state.yaml'),
    [
      'canonicalAdvancementPath: /mechanics/advancement',
      'lookupRoles: {}',
      'compatibility:',
      '  derivedCacheLayout: dnd5e_srd_v1'
    ].join('\n'),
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
        armor_class: 13
      }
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
    systemVersion: version
  };
}

export function createSpellGrantLookup(powerId: string) {
  return {
    resolveTrackRef: () => ({ kind: 'class' as const, id: 'cleric' }),
    resolveNumericScale: () => 2,
    resolveGrantedAccess: () => [{ kind: 'spell' as const, id: powerId }]
  };
}
