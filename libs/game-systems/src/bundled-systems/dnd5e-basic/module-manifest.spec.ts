import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import { moduleRoot, moduleUrl, promptsRoot } from '../../testing/dnd5e-basic';
import { builtInAdvancementProviders } from '../../testing/providers';

/**
 * The attribution statement the SRD 5.2.1 asks every work that uses it to include, word for word
 * from the "Legal Information" page of the SRD 5.2.1, typographic quotes included.
 */
const SRD_ATTRIBUTION =
  'This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by ' +
  'Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is ' +
  'licensed under the Creative Commons Attribution 4.0 International License, available at ' +
  'https://creativecommons.org/licenses/by/4.0/legalcode.';

describe('dnd5e-basic module', () => {
  it('loads the dnd5e-basic module skeleton', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);

    expect(system.id).toBe('dnd5e-basic');
    expect(system.version).toBe('1.0.0');
    expect(system.displayName).toBe('D&D 5e Basic');
    expect(system.defaultLocale).toBe('en');
    expect(system.supportedLocales).toEqual(['en']);
    expect(system.promptsRoot).toBe(promptsRoot);
    expect(system.templates).toEqual({
      charactersRoot: path.join(moduleRoot, 'templates', 'characters')
    });
  });

  it('carries its CC-BY-4.0 license, and its README opens with the SRD 5.2.1 attribution', () => {
    const readme = fs.readFileSync(path.join(moduleRoot, 'README.md'), 'utf8');
    const license = fs.readFileSync(path.join(moduleRoot, 'LICENSE'), 'utf8');

    expect(readme.split('\n\n')[0]).toBe(SRD_ATTRIBUTION);
    expect(license.split('\n')[0]).toBe('Attribution 4.0 International');
    expect(license).toContain('Creative Commons Attribution 4.0 International Public License');
  });

  it('keeps implementation status language out of GM-facing prompt fragments', () => {
    for (const fragment of ['gm_contract.md', 'gm_narration.md', 'rules_rulings.md']) {
      const promptText = fs.readFileSync(path.join(moduleRoot, 'prompts', 'en', fragment), 'utf8');

      expect(promptText).not.toMatch(/\bskeleton\b/i);
      expect(promptText).not.toMatch(/\blight D&D\b/i);
      expect(promptText).not.toMatch(/\bnot a complete\b/i);
    }
  });

  it('declares all four capability families and the dnd5e_srd_v1 provider config', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);

    expect(system.capabilities).toEqual({
      families: [
        'rules_compendium_access',
        'advancement_derived_actor_state',
        'owned_runtime_collections',
        'entity_instantiation'
      ],
      advancementDerivedActorState: {
        provider: 'dnd5e_srd_v1',
        config: 'capabilities/advancement-derived-state.yaml'
      }
    });
    expect(system.advancementDerivedActorState?.config).toEqual({
      canonicalAdvancementPath: '/mechanics/advancement'
    });
  });

  it('declares the dnd5e-basic compendium kinds and recipes', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);

    expect(system.compendium?.definitions.kinds.map((kind) => kind.id).sort()).toEqual([
      'background',
      'class',
      'condition',
      'creature',
      'feat',
      'feature',
      'item',
      'species',
      'spell',
      'subclass'
    ]);
    expect(system.compendium?.recipes.map((recipe) => recipe.id).sort()).toEqual([
      'attack',
      'creature_lookup',
      'feature_use',
      'rest_or_recovery',
      'spell_use',
      'starter_class_reference'
    ]);
  });
});
