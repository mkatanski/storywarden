import { describe, expect, it } from 'vitest';
import {
  presentCheckpoint,
  presentPolicyActivated,
  presentPolicyDiff,
  presentPolicyDraft,
  presentPolicyShown,
  presentRuleHit
} from '#apps/tui/presenters/session.js';

describe('presentRuleHit', () => {
  it('names the hit and the query', () => {
    expect(presentRuleHit({ title: 'Grappling' }, 'grapple')).toBe('Rule: Grappling (grapple)');
  });

  it('reports a miss', () => {
    expect(presentRuleHit(null, 'nothing')).toBe('Rule: not found');
  });
});

describe('presentCheckpoint', () => {
  it('names the label', () => {
    expect(presentCheckpoint({ id: 'k1', label: 'before the vault' })).toBe(
      'Checkpoint saved: before the vault'
    );
  });
});

describe('policy messages', () => {
  it('prints the active policy as JSON', () => {
    const enginePolicy = { locale: 'en', showDcs: true, allowHiddenRolls: false };
    const policySummary = {
      version: 2,
      rollDisposition: 'standard' as const,
      failForward: 'soft' as const,
      informationGenerosity: 'medium' as const,
      retreatSafetyValve: 'off' as const,
      rewardCadence: 'standard' as const,
      narrationDensity: 'balanced' as const,
      npcWarmth: 'neutral' as const,
      kidSafetyLevel: 'standard' as const
    };
    const view = { version: 2, enginePolicy, policySummary };
    const output = presentPolicyShown(view);

    expect(output).toBe(
      `Policy v2 (active):\n${JSON.stringify({ version: 2, enginePolicy, policySummary }, null, 2)}`
    );
  });

  it('prints a diff', () => {
    const diff = [{ path: 'a.b', from: 1, to: 2 }];

    expect(presentPolicyDiff(1, 2, diff)).toBe(
      `Policy diff 1 -> 2:\n${JSON.stringify(diff, null, 2)}`
    );
  });

  it('words a draft and an activation', () => {
    expect(presentPolicyDraft({ version: 3 })).toBe('Policy draft created: v3');
    expect(presentPolicyActivated(3)).toBe('Policy v3 activated for the next turn.');
  });
});
