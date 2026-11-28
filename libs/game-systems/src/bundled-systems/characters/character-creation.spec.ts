import { cpSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  CharacterCreationService,
  CreationStepHasNoOptionsError,
  type CharactersSystem
} from '@storywarden/characters';
import {
  charactersCampaign,
  FileSystemCharacterCreationConfigs,
  FileSystemCharacterSchemas,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import { promiseTry } from '@storywarden/shared/util';
import { builtInAdvancementProviders } from '../../testing/providers';

function writeFile(filePath: string, content: string) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, 'utf8');
}

function copyExampleModule(sourceDir: string, targetDir: string) {
  mkdirSync(path.dirname(targetDir), { recursive: true });
  cpSync(sourceDir, targetDir, { recursive: true });
}

function loadExampleFantasySystem() {
  return loadSystemModule(
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url),
    builtInAdvancementProviders
  );
}

/** The creation service over the character schema and creation config of `system`. */
function creationServiceFor(system: CharactersSystem) {
  const systems = new StaticCharactersSystemSource(system);

  return new CharacterCreationService(
    new FileSystemCharacterSchemas(systems),
    new FileSystemCharacterCreationConfigs(systems)
  );
}

const campaign = charactersCampaign('cmp_1');

describe('CharacterCreationService', () => {
  const exampleModuleRoot = fileURLToPath(
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
  );

  it('starts a draft without failing on pending required fields and completes the flow', async () => {
    const service = creationServiceFor(loadExampleFantasySystem());

    const draft = await service.startDraft(campaign, {
      seedPrompt: 'I want a road scout',
      suggest: ({ seedPrompt }) =>
        promiseTry(() => {
          expect(seedPrompt).toBe('I want a road scout');
          return {
            stepPrompt: 'What kind of wanderer are you?',
            suggestedStepId: 'archetype'
          };
        })
    });

    expect(draft).toEqual({
      draftId: expect.any(String),
      sheet: {
        identity: {
          name: 'Unnamed',
          archetype: ''
        },
        narrative: {
          origin: ''
        },
        mechanics: {
          core: {}
        }
      },
      currentStepId: 'archetype',
      completedStepIds: [],
      nextPrompt: 'What kind of wanderer are you?'
    });

    const afterChoice = service.applyChoice(campaign, {
      draft,
      stepId: 'archetype',
      optionId: 'scout'
    });

    expect(afterChoice).toEqual({
      ...draft,
      sheet: {
        identity: {
          name: 'Unnamed',
          archetype: 'Scout'
        },
        narrative: {
          origin: ''
        },
        mechanics: {
          core: {
            focus: 'awareness'
          }
        }
      },
      currentStepId: 'origin',
      completedStepIds: ['archetype'],
      nextPrompt: 'Ask where the character learned their craft.'
    });

    const finished = service.applyValue(campaign, {
      draft: afterChoice,
      stepId: 'origin',
      value: 'Moss-road caravan child'
    });

    expect(finished).toEqual({
      ...afterChoice,
      sheet: {
        identity: {
          name: 'Unnamed',
          archetype: 'Scout'
        },
        narrative: {
          origin: 'Moss-road caravan child'
        },
        mechanics: {
          core: {
            focus: 'awareness'
          }
        }
      },
      currentStepId: null,
      completedStepIds: ['archetype', 'origin'],
      nextPrompt: null
    });
  });

  it('rejects invalid mutations and invalid step usage', async () => {
    const rootDir = mkdtempSync(path.join(os.tmpdir(), 'codex-dm-creation-invalid-'));
    const systemDir = path.join(rootDir, 'systems', 'example-fantasy', '0.2.0');

    copyExampleModule(exampleModuleRoot, systemDir);
    writeFile(
      path.join(systemDir, 'creation', 'character.yaml'),
      [
        'type: prompt_assisted',
        'steps:',
        '  - id: archetype',
        '    prompt: Ask what kind of wanderer they want to be.',
        '    target: /identity/archetype',
        '    options:',
        '      - id: scout',
        '        label: Scout',
        '        apply:',
        '          - op: set',
        '            path: /identity/archetype',
        '            value: Scout',
        '          - op: set',
        '            path: /mechanics/core/focus',
        '            value: awareness',
        '      - id: broken',
        '        label: Broken',
        '        apply:',
        '          - op: set',
        '            path: /identity/name',
        '            value: ""',
        '  - id: origin',
        '    prompt: Ask where the character learned their craft.',
        '    target: /narrative/origin'
      ].join('\n')
    );

    const system = loadSystemModule(pathToFileURL(`${systemDir}/`), builtInAdvancementProviders);
    const service = creationServiceFor(system);

    const draft = await service.startDraft(campaign, {
      seedPrompt: 'I want a road scout',
      suggest: () =>
        Promise.resolve({
          suggestedStepId: 'archetype'
        })
    });

    expect(() =>
      service.applyChoice(campaign, {
        draft,
        stepId: 'archetype',
        optionId: 'broken'
      })
    ).toThrow(/Character sheet validation failed/);

    expect(() =>
      service.applyValue(campaign, {
        draft,
        stepId: 'archetype',
        value: 'Scout'
      })
    ).toThrow(/does not accept freeform values/);

    const afterChoice = service.applyChoice(campaign, {
      draft,
      stepId: 'archetype',
      optionId: 'scout'
    });

    expect(() =>
      service.applyChoice(campaign, {
        draft: afterChoice,
        stepId: 'origin',
        optionId: 'caravan'
      })
    ).toThrow(CreationStepHasNoOptionsError);

    expect(() =>
      service.applyValue(campaign, {
        draft: afterChoice,
        stepId: 'missing',
        value: 'whatever'
      })
    ).toThrow(/Creation draft is not at step "missing"/);
  });
});
