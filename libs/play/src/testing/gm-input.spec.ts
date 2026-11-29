import { describe, expect, it } from 'vitest';
import { buildGmLifecycleBrief, buildGmTurnBrief } from '../application/live-session/gm/gm-brief';
import { renderGmInput } from '../application/live-session/gm/gm-input';
import { baseGmLifecycleContext, baseGmRunContext } from './gm-contexts';
import { parseGmInput } from './gm-input';

describe('parseGmInput', () => {
  it('round-trips a turn input', () => {
    const parsed = parseGmInput(
      renderGmInput(buildGmTurnBrief(baseGmRunContext, 'I step onto the bridge.\n\nCarefully.'))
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
    const parsed = parseGmInput(renderGmInput(buildGmLifecycleBrief(baseGmLifecycleContext)));

    expect(parsed).toEqual({
      kind: 'lifecycle',
      request: 'Reconnect to the already-open session and brief the player before their next move.',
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
      renderGmInput(
        buildGmLifecycleBrief({
          ...baseGmLifecycleContext,
          lifecycleKind: 'session_wrap_up',
          openingKind: undefined,
          enginePolicy: { ...baseGmLifecycleContext.enginePolicy, locale: '' }
        })
      )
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
