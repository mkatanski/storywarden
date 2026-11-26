import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { Footer } from '../../src/tui/components/footer.js';
import { FORCE_EXIT_HINT } from '../../src/tui/text.js';

describe('Footer', () => {
  it('renders idle hints when pending is false', () => {
    const { lastFrame } = render(<Footer pending={false} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('enter submit');
    expect(frame).toContain('shift+enter newline');
    expect(frame).toContain('ctrl+c exit');
  });

  it('renders a thinking spinner when pending is true', () => {
    const { lastFrame } = render(<Footer pending={true} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('thinking');
  });

  it('adds the force-exit hint to the spinner once a first Ctrl+C armed it', () => {
    const { lastFrame } = render(<Footer pending={true} forceExitArmed={true} />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('thinking');
    expect(frame).toContain(FORCE_EXIT_HINT);
  });

  it('shows no force-exit hint while idle', () => {
    const { lastFrame } = render(<Footer pending={false} forceExitArmed={true} />);
    expect(lastFrame() ?? '').not.toContain(FORCE_EXIT_HINT);
  });

  it('renders the status message instead of hints when status is set', () => {
    const { lastFrame } = render(<Footer pending={false} status="Copied 12 chars" />);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('Copied 12 chars');
    expect(frame).not.toContain('enter submit');
  });
});
