import { cpSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createCharacterCreationService } from '../../src/characters/creation-service.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';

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
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
}

describe('createCharacterCreationService', () => {
  const exampleModuleRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );

  function createService(system = loadExampleFantasySystem()) {
    return createCharacterCreationService({
      system,
      suggest: async ({ seedPrompt }) => {
        expect(seedPrompt).toBe('I want a road scout');
        return {
          stepPrompt: 'What kind of wanderer are you?',
          suggestedStepId: 'archetype'
        };
      }
    });
  }

  it('starts a draft without failing on pending required fields and completes the flow', async () => {
    const service = createService();

    const draft = await service.startDraft({
      seedPrompt: 'I want a road scout'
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
        },
        resources: {
          stamina: {
            current: 6,
            max: 6
          }
        }
      },
      currentStepId: 'archetype',
      completedStepIds: [],
      nextPrompt: 'What kind of wanderer are you?'
    });

    const afterChoice = service.applyChoice({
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
        },
        resources: {
          stamina: {
            current: 6,
            max: 6
          }
        }
      },
      currentStepId: 'origin',
      completedStepIds: ['archetype'],
      nextPrompt: 'Ask where the character learned their craft.'
    });

    const finished = service.applyValue({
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
        },
        resources: {
          stamina: {
            current: 6,
            max: 6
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
        '            path: /identity/archetype',
        '            value: Scout',
        '          - op: set',
        '            path: /resources/stamina/current',
        '            value: not-a-number',
        '  - id: origin',
        '    prompt: Ask where the character learned their craft.',
        '    target: /narrative/origin'
      ].join('\n')
    );

    const service = createCharacterCreationService({
      system: loadSystemModule(pathToFileURL(`${systemDir}/`)),
      suggest: async () => ({
        suggestedStepId: 'archetype'
      })
    });

    const draft = await service.startDraft({
      seedPrompt: 'I want a road scout'
    });

    expect(() =>
      service.applyChoice({
        draft,
        stepId: 'archetype',
        optionId: 'broken'
      })
    ).toThrow(/Character sheet validation failed/);

    expect(() =>
      service.applyValue({
        draft,
        stepId: 'archetype',
        value: 'Scout'
      })
    ).toThrow(/does not accept freeform values/);

    const afterChoice = service.applyChoice({
      draft,
      stepId: 'archetype',
      optionId: 'scout'
    });

    expect(() =>
      service.applyChoice({
        draft: afterChoice,
        stepId: 'origin',
        optionId: 'caravan'
      })
    ).toThrow(/does not support options/);

    expect(() =>
      service.applyValue({
        draft: afterChoice,
        stepId: 'missing',
        value: 'whatever'
      })
    ).toThrow(/Creation draft is not at step "missing"/);
  });
});
