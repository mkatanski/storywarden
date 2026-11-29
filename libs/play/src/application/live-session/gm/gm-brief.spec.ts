import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { buildGmLifecycleBrief, buildGmTurnBrief } from './gm-brief';
import { buildGmContract } from './instructions';
import { baseGmLifecycleContext, baseGmRunContext } from '../../../testing/gm-contexts';

describe('buildGmTurnBrief', () => {
  it('asks the GM to answer the player input, with the standing instructions and the packet', () => {
    const brief = buildGmTurnBrief(baseGmRunContext, 'I step onto the bridge.');

    expect(brief).toEqual({
      kind: 'turn',
      instructions: expect.stringContaining(buildGmContract()),
      contextPacket: baseGmRunContext.contextPacket,
      locale: 'pl',
      request: 'I step onto the bridge.'
    });
    for (const fragment of [
      'Session play mode: solo',
      'Campaign override contract fragment.',
      'Narration fragment for atmospheric pacing.',
      'Rules fragment for fair adjudication.',
      'Runtime engine policy:',
      'Policy summary:'
    ]) {
      expect(brief.instructions).toContain(fragment);
    }
    // The packet travels as data, not inside the instructions.
    expect(brief.instructions).not.toContain('Current session packet');
  });

  it('names no locale when the policy has none', () => {
    const brief = buildGmTurnBrief(
      { ...baseGmRunContext, enginePolicy: { ...baseGmRunContext.enginePolicy, locale: '' } },
      'Hello.'
    );

    expect(brief).not.toHaveProperty('locale');
  });
});

describe('buildGmLifecycleBrief', () => {
  it('asks for a new session opening or a reconnection, with the opening fragment', () => {
    const resume = buildGmLifecycleBrief(baseGmLifecycleContext);
    const opening = buildGmLifecycleBrief({
      ...baseGmLifecycleContext,
      openingKind: 'new_session'
    });

    expect(resume).toMatchObject({
      kind: 'session_opening',
      request: 'Reconnect to the already-open session and brief the player before their next move.'
    });
    expect(resume.instructions).toContain('Lifecycle kind: session_opening\nOpening kind: resume');
    expect(resume.instructions).toContain(
      'Start the session with a short recap and clear next pressure.'
    );
    expect(opening.request).toBe(
      'Open the next session of the campaign and set the immediate situation.'
    );
  });

  it('asks for the wrap-up, with the wrap-up fragment and no opening kind', () => {
    const brief = buildGmLifecycleBrief({
      ...baseGmLifecycleContext,
      lifecycleKind: 'session_wrap_up',
      openingKind: undefined,
      promptBundle: { session_wrap_up: 'Close on a cliffhanger.' }
    });

    expect(brief).toMatchObject({
      kind: 'session_wrap_up',
      request:
        'Close the session, summarize what changed, and apply any system-guided wrap-up through deterministic tools if needed.'
    });
    expect(brief.instructions).toContain('Close on a cliffhanger.');
    expect(brief.instructions).not.toContain('Opening kind');
  });
});
