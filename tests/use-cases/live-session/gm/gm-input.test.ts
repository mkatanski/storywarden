import { describe, expect, it } from 'vitest';
import { buildGmLifecycleInput, buildGmTurnInput } from '#use-cases/live-session/gm/gm-input.js';
import { baseGmLifecycleContext, baseGmRunContext } from '../../../support/gm-contexts.js';

describe('buildGmTurnInput', () => {
  it('carries the player input, the prompt fragments, the policy and the session packet', () => {
    const input = buildGmTurnInput('I step onto the bridge.', baseGmRunContext);

    for (const fragment of [
      'You are the sole GM',
      'Player input:\nI step onto the bridge.',
      'update_scene_state',
      'Session play mode: solo',
      'Session locale: pl',
      '"title": "Collapsed Bridge"',
      '"encounterId": "enc_1"',
      '"narrative": {',
      'Campaign override contract fragment.',
      'Narration fragment for atmospheric pacing.',
      'Rules fragment for fair adjudication.',
      'Runtime engine policy:',
      '"allowHiddenRolls": true',
      '"failForward": "soft"',
      'Use tools before stating any durable state change or rule outcome.'
    ]) {
      expect(input).toContain(fragment);
    }
  });
});

describe('buildGmLifecycleInput', () => {
  it('renders lifecycle prompts without a player turn envelope', () => {
    const input = buildGmLifecycleInput('Open the resumed session.', baseGmLifecycleContext);

    expect(input).toContain('Lifecycle kind: session_opening');
    expect(input).toContain('Opening kind: resume');
    expect(input).toContain('Lifecycle request:\nOpen the resumed session.');
    expect(input).toContain('Start the session with a short recap and clear next pressure.');
    expect(input).not.toContain('Player input:');
  });
});

describe('GM inputs', () => {
  it('say nothing about MCP, coding or the shell', () => {
    for (const input of [
      buildGmTurnInput('I step onto the bridge.', baseGmRunContext),
      buildGmLifecycleInput('Open the resumed session.', baseGmLifecycleContext)
    ]) {
      expect(input).not.toContain('MCP');
      expect(input).not.toContain('coding assistant');
      expect(input).not.toContain('shell');
    }
  });
});
