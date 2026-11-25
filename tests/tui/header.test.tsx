import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { Header } from '../../src/tui/components/header.js';
import type { ShellViewState } from '../../src/app/shell.js';

describe('Header', () => {
  it('renders app name, campaign, session, system, play mode and phase when all extras are present', () => {
    const state: ShellViewState = {
      phase: 'session',
      activeCampaign: { id: 'camp-1', name: 'Moonshadow Keep' },
      activeSession: { id: 'sess-3', title: 'Session 3' },
      systemModule: { id: 'dnd5e-basic', version: '1.0.0' },
      playMode: 'mixed',
      onboardingStep: undefined
    };
    const { lastFrame } = render(<Header state={state} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('codex-dm');
    expect(frame).toContain('Moonshadow Keep');
    expect(frame).toContain('Session 3');
    expect(frame).toContain('dnd5e-basic@1.0.0');
    expect(frame).toContain('play=mixed');
    expect(frame).toContain('phase=session');
  });

  it('renders only phase in idle mode without any extras', () => {
    const state: ShellViewState = {
      phase: 'idle',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    };
    const { lastFrame } = render(<Header state={state} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('codex-dm');
    expect(frame).toContain('phase=idle');
    expect(frame).not.toContain('Moonshadow');
    expect(frame).not.toContain('Session 3');
    expect(frame).not.toContain('@');
    expect(frame).not.toContain('play=');
  });
});
