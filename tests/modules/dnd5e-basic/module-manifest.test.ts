import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSystemModule } from '../../../src/modules/module-loader.js';
import { moduleRoot, moduleUrl, promptsRoot } from './support.js';

describe('dnd5e-basic module', () => {
  it('loads the dnd5e-basic module skeleton', () => {
    const system = loadSystemModule(moduleUrl);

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

  it('keeps implementation status language out of GM-facing prompt fragments', () => {
    for (const fragment of ['gm_contract.md', 'gm_narration.md', 'rules_rulings.md']) {
      const promptText = fs.readFileSync(path.join(moduleRoot, 'prompts', 'en', fragment), 'utf8');

      expect(promptText).not.toMatch(/\bskeleton\b/i);
      expect(promptText).not.toMatch(/\blight D&D\b/i);
      expect(promptText).not.toMatch(/\bnot a complete\b/i);
    }
  });

  it('declares all Phase 1 capability families and dnd5e provider config', () => {
    const system = loadSystemModule(moduleUrl);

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
      canonicalAdvancementPath: '/mechanics/advancement',
      lookupRoles: {
        classTrackSource: 'required',
        subclassOptionSource: 'optional',
        breakpointResolution: 'required',
        progressionScaling: 'required',
        grantedFeatureResolution: 'required'
      },
      compatibility: {
        derivedCacheLayout: 'dnd5e_srd_v1'
      }
    });
  });

  it('declares the dnd5e-basic compendium kinds and recipes', () => {
    const system = loadSystemModule(moduleUrl);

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
