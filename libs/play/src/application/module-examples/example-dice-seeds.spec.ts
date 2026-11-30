import { describe, expect, it } from 'vitest';
import type { ExampleOfKind, ModuleExample } from '@storywarden/game-systems';
import { exampleDiceSeeds, resolutionRequestOf } from './example-dice-seeds';

const actorSubject = { kind: 'character' as const, id: 'pc-1' };
const opponentSubject = { kind: 'character' as const, id: 'npc-1' };

/** A resolution example with `request`, and nothing else an example needs for these rules. */
function resolutionExample(
  request: ExampleOfKind<'resolution'>['request']
): ExampleOfKind<'resolution'> {
  return { id: 'example', kind: 'resolution', ruleIds: [], characters: [], expect: {}, request };
}

const contest = resolutionExample({
  method: 'contest',
  payload: {
    profileId: 'grapple',
    actorSubject,
    opponentSubject,
    actor: { source: 'rolled', seed: 11, edge: { advantageCount: 1, disadvantageCount: 0 } },
    opponent: { source: 'hidden_roll', seed: 7 }
  }
});

describe('the dice seeds of a module example', () => {
  it("names the seeds in the order the engine rolls: the actor's, then the opponent's", () => {
    expect(exampleDiceSeeds(contest)).toEqual([11, 7]);
  });

  it('names no seed for a side that does not roll, nor for an example that resolves nothing', () => {
    const passiveCheck = resolutionExample({
      method: 'check',
      payload: {
        profileId: 'stealth',
        actorSubject,
        actor: { source: 'passive', reasonCode: 'watching' },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      }
    });
    const character: ModuleExample = {
      id: 'sheet',
      kind: 'character',
      ruleIds: [],
      characters: [],
      expect: {},
      request: { sheet: {} }
    };

    expect(exampleDiceSeeds(passiveCheck)).toEqual([]);
    expect(exampleDiceSeeds(character)).toEqual([]);
  });

  it('sends the request without its seeds, as a tool would, keeping everything else', () => {
    expect(resolutionRequestOf(contest.request.payload)).toEqual({
      profileId: 'grapple',
      actorSubject,
      opponentSubject,
      actor: { source: 'rolled', edge: { advantageCount: 1, disadvantageCount: 0 } },
      opponent: { source: 'hidden_roll' }
    });
  });
});
