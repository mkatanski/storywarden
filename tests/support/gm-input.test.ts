import { describe, expect, it } from 'vitest';
import { buildGmLifecycleInput, buildGmTurnInput } from '#use-cases/live-session/gm/gm-input.js';
import { baseGmLifecycleContext, baseGmRunContext } from './gm-contexts.js';
import { parseGmInput } from './gm-input.js';

describe('parseGmInput', () => {
  it('round-trips a turn input', () => {
    const parsed = parseGmInput(
      buildGmTurnInput('I step onto the bridge.\n\nCarefully.', baseGmRunContext)
    );

    expect(parsed).toEqual({
      kind: 'turn',
      request: 'I step onto the bridge.\n\nCarefully.',
      playMode: baseGmRunContext.playMode,
      locale: 'pl',
      enginePolicy: baseGmRunContext.enginePolicy,
      policySummary: baseGmRunContext.policySummary,
      packet: baseGmRunContext.contextPacket
    });
  });

  it('round-trips a lifecycle input', () => {
    const parsed = parseGmInput(
      buildGmLifecycleInput('Open the resumed session.', baseGmLifecycleContext)
    );

    expect(parsed).toEqual({
      kind: 'lifecycle',
      request: 'Open the resumed session.',
      lifecycleKind: 'session_opening',
      openingKind: 'resume',
      playMode: baseGmLifecycleContext.playMode,
      locale: 'pl',
      enginePolicy: baseGmLifecycleContext.enginePolicy,
      policySummary: baseGmLifecycleContext.policySummary,
      packet: baseGmLifecycleContext.contextPacket
    });
  });

  it('leaves out the locale and the opening kind when the input has none', () => {
    const parsed = parseGmInput(
      buildGmLifecycleInput('Wrap up.', {
        ...baseGmLifecycleContext,
        lifecycleKind: 'session_wrap_up',
        openingKind: undefined,
        enginePolicy: { ...baseGmLifecycleContext.enginePolicy, locale: '' }
      })
    );

    expect(parsed.lifecycleKind).toBe('session_wrap_up');
    expect(parsed).not.toHaveProperty('openingKind');
    expect(parsed).not.toHaveProperty('locale');
    expect(parsed.enginePolicy).toEqual({ ...baseGmLifecycleContext.enginePolicy, locale: '' });
  });

  it('throws on a string that is not a GM input', () => {
    expect(() => parseGmInput('Hello there.')).toThrow(/Not a GM input/);
  });
});
