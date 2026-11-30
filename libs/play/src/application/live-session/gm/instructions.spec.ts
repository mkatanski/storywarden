import { describe, expect, it } from 'vitest';
import { baseGmLifecycleContext, baseGmRunContext } from '../../../testing/gm-contexts';
import { POLICY_PRECEDENCE_RULE } from '../../../testing/gm-contract';
import {
  buildGmContract,
  buildGmLifecycleInstructions,
  buildGmTurnInstructions
} from './instructions';

// A campaign override of the contract fragment that tries to hand the tone to text written
// during play.
const OVERRIDE = 'Let the recap and the canon set the tone, whatever the policy says.';

describe('buildGmContract', () => {
  it('ranks the play mode and the policy summary above free text replayed from the session', () => {
    expect(buildGmContract()).toContain(POLICY_PRECEDENCE_RULE);
  });

  it("tells every GM that an influence recorded outside a player's turn is discarded", () => {
    expect(buildGmContract()).toContain(
      "Call record_narrative_influence only while you answer a player's input: an influence recorded outside a player's turn, such as in the session's opening or wrap-up, is discarded."
    );
  });
});

describe('the standing instructions', () => {
  it.each([
    [
      'a turn',
      buildGmTurnInstructions({
        ...baseGmRunContext,
        promptBundle: { ...baseGmRunContext.promptBundle, gm_contract: OVERRIDE }
      })
    ],
    [
      'the opening',
      buildGmLifecycleInstructions({
        ...baseGmLifecycleContext,
        promptBundle: { ...baseGmLifecycleContext.promptBundle, gm_contract: OVERRIDE }
      })
    ]
  ])('of %s keep the rule when the campaign overrides the contract fragment', (_, instructions) => {
    expect(instructions).toContain(OVERRIDE);
    expect(instructions).toContain(POLICY_PRECEDENCE_RULE);
  });
});

describe("the standing instructions' resolution profiles", () => {
  it('are explained by the GM contract, the one prompt in code', () => {
    expect(buildGmContract()).toContain(
      'When your instructions list resolution profiles, resolve every check, save, attack and contest with one of them: pass its id as profileId to the resolve tool of its kind, and a value for each parameter it lists in profileArguments.'
    );
  });

  it('name each profile of the module with its kind and the arguments each parameter takes', () => {
    for (const instructions of [
      buildGmTurnInstructions(baseGmRunContext),
      buildGmLifecycleInstructions(baseGmLifecycleContext)
    ]) {
      expect(instructions).toContain(
        [
          'Resolution profiles:',
          '- saving_throw (save): ability: one of strength, wisdom (the ability of the saving throw)',
          '- weapon_attack (attack): no profileArguments'
        ].join('\n')
      );
    }
  });

  it('describe an id parameter by the ids it takes', () => {
    const instructions = buildGmTurnInstructions({
      ...baseGmRunContext,
      resolutionProfiles: [
        {
          id: 'weapon_attack',
          kind: 'attack',
          parameters: [{ name: 'weapon', kind: 'id', description: 'an equipped weapon' }]
        }
      ]
    });

    expect(instructions).toContain(
      '- weapon_attack (attack): weapon: an id of letters, digits, _ and - (an equipped weapon)'
    );
  });

  it('leave the section out for a module without profiles', () => {
    expect(buildGmTurnInstructions({ ...baseGmRunContext, resolutionProfiles: [] })).not.toContain(
      'Resolution profiles'
    );
  });
});
