import { describe, expect, it } from 'vitest';
import { buildGmLifecycleBrief, buildGmTurnBrief } from './gm-brief';
import { renderGmInput } from './gm-input';
import { baseGmLifecycleContext, baseGmRunContext } from '../../../testing/gm-contexts';

describe('renderGmInput', () => {
  it('renders a turn with the player input, the prompt fragments, the policy and the session packet', () => {
    const input = renderGmInput(buildGmTurnBrief(baseGmRunContext, 'I step onto the bridge.'));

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

  it('renders a lifecycle step without a player turn envelope', () => {
    const input = renderGmInput(buildGmLifecycleBrief(baseGmLifecycleContext));

    expect(input).toContain('Lifecycle kind: session_opening');
    expect(input).toContain('Opening kind: resume');
    expect(input).toContain(
      'Lifecycle request:\nReconnect to the already-open session and brief the player before their next move.'
    );
    expect(input).toContain('Start the session with a short recap and clear next pressure.');
    expect(input).not.toContain('Player input:');
  });

  it('leaves the locale out when the policy names none', () => {
    const input = renderGmInput(
      buildGmTurnBrief(
        { ...baseGmRunContext, enginePolicy: { ...baseGmRunContext.enginePolicy, locale: '' } },
        'Hello.'
      )
    );

    expect(input).not.toContain('Session locale:');
  });
});

describe('GM inputs', () => {
  it('say nothing about MCP, coding or the shell', () => {
    for (const input of [
      renderGmInput(buildGmTurnBrief(baseGmRunContext, 'I step onto the bridge.')),
      renderGmInput(buildGmLifecycleBrief(baseGmLifecycleContext))
    ]) {
      expect(input).not.toContain('MCP');
      expect(input).not.toContain('coding assistant');
      expect(input).not.toContain('shell');
    }
  });
});
