import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { CharacterCreation, type ValidateDraftSheet } from './character-creation';
import type { CreationConfig } from './character-creation.types';
import { CreationStepError } from './creation-step.error';
import { CreationStepHasNoOptionsError } from './creation-step-has-no-options.error';

const config: CreationConfig = {
  type: 'prompt_assisted',
  steps: [
    {
      id: 'archetype',
      prompt: 'Scout or Hedge Mage?',
      target: '/identity/archetype',
      options: [
        {
          id: 'scout',
          label: 'Scout',
          apply: [{ op: 'set', path: '/identity/archetype', value: 'Scout' }]
        }
      ]
    },
    {
      id: 'origin',
      prompt: 'Where did you learn your craft?',
      target: '/narrative/origin',
      options: []
    }
  ]
};

/** The creation rules over `config`, with a schema check that accepts every sheet. */
function creation() {
  const validateDraft = vi.fn<ValidateDraftSheet>((sheet) => sheet);

  return { rules: new CharacterCreation(config, validateDraft), validateDraft };
}

describe('CharacterCreation', () => {
  it('opens a draft at the first step with the base sheet, checking it apart from pending targets', () => {
    const { rules, validateDraft } = creation();

    expect(rules.start('draft-1', {})).toEqual({
      draftId: 'draft-1',
      sheet: {
        identity: { name: 'Unnamed', archetype: '' },
        narrative: { origin: '' },
        mechanics: { core: {} }
      },
      currentStepId: 'archetype',
      completedStepIds: [],
      nextPrompt: 'Scout or Hedge Mage?',
      nextOptions: [{ id: 'scout', label: 'Scout' }]
    });
    expect(validateDraft).toHaveBeenCalledWith(expect.any(Object), [
      '/identity/archetype',
      '/narrative/origin'
    ]);
  });

  it('opens a draft at the suggested step, with the suggested narrative and prompt', () => {
    const draft = creation().rules.start('draft-1', {
      narrative: { origin: 'Moss-road caravan child' },
      stepPrompt: 'Tell me where you come from.',
      suggestedStepId: 'origin'
    });

    expect(draft).toMatchObject({
      sheet: { narrative: { origin: 'Moss-road caravan child' } },
      currentStepId: 'origin',
      nextPrompt: 'Tell me where you come from.',
      // A step that takes a freeform value has no options.
      nextOptions: []
    });
  });

  it('takes an option, then a freeform value, and is complete when no step remains', () => {
    const { rules } = creation();
    const draft = rules.start('draft-1', {});

    const afterChoice = rules.answer(draft, 'archetype', 'scout');
    const finished = rules.answer(afterChoice, 'origin', 'River watch');

    expect(afterChoice).toMatchObject({
      sheet: { identity: { archetype: 'Scout' } },
      currentStepId: 'origin',
      completedStepIds: ['archetype'],
      nextPrompt: 'Where did you learn your craft?'
    });
    expect(finished).toMatchObject({
      sheet: { narrative: { origin: 'River watch' } },
      currentStepId: null,
      completedStepIds: ['archetype', 'origin'],
      nextPrompt: null
    });
  });

  it('refuses an answer for another step, an unknown option and the wrong kind of answer', () => {
    const { rules } = creation();
    const draft = rules.start('draft-1', {});
    const atOrigin = rules.applyChoice(draft, 'archetype', 'scout');

    expect(() => rules.applyChoice(draft, 'origin', 'caravan')).toThrow(
      CreationStepError.notAtStep('origin').message
    );
    expect(() => rules.applyChoice(draft, 'archetype', 'bard')).toThrow(
      'Unknown option "bard" for step "archetype"; choose one of: scout'
    );
    expect(() => rules.applyValue(draft, 'archetype', 'Scout')).toThrow(
      'Creation step does not accept freeform values: archetype'
    );
    expect(() => rules.applyChoice(atOrigin, 'origin', 'caravan')).toThrow(
      CreationStepHasNoOptionsError
    );
    expect(() => rules.answer(draft, 'archetype', 'bard')).toThrow(CreationStepError);
  });

  it('refuses a step the config does not declare', () => {
    const { rules } = creation();
    const draft = { ...rules.start('draft-1', {}), currentStepId: 'missing' };

    expect(() => rules.applyValue(draft, 'missing', 'whatever')).toThrow(
      'Unknown creation step: missing'
    );
  });
});
