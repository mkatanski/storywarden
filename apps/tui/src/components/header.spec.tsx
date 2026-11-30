import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { Header } from './header';
import type { HeaderView } from '../controller/view';

describe('Header', () => {
  it('renders app name, campaign, session, system, play mode and phase when all extras are present', () => {
    const view: HeaderView = {
      phase: 'session',
      activeCampaign: { id: 'camp-1', name: 'Moonshadow Keep' },
      activeSession: { id: 'sess-3', title: 'Session 3' },
      systemModule: { id: 'srd5e-basic', version: '1.0.0' },
      playMode: 'mixed',
      onboardingStep: undefined
    };
    const { lastFrame } = render(<Header view={view} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Storywarden');
    expect(frame).toContain('Moonshadow Keep');
    expect(frame).toContain('Session 3');
    expect(frame).toContain('srd5e-basic@1.0.0');
    expect(frame).toContain('play=mixed');
    expect(frame).toContain('phase=session');
  });

  it('renders only phase in idle mode without any extras', () => {
    const view: HeaderView = {
      phase: 'idle',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    };
    const { lastFrame } = render(<Header view={view} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Storywarden');
    expect(frame).toContain('phase=idle');
    expect(frame).not.toContain('Moonshadow');
    expect(frame).not.toContain('Session 3');
    expect(frame).not.toContain('@');
    expect(frame).not.toContain('play=');
  });
});
