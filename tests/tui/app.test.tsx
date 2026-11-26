import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/tui/app.js';
import { COMMAND_CATALOG } from '../../src/app/command-catalog.js';
import type { CliShell } from '../../src/app/shell.js';
import { promiseTry } from '../../src/core/promise-try.js';
import { FORCE_EXIT_HINT, THINKING_LABEL } from '../../src/tui/text.js';

type StubShell = Pick<
  CliShell,
  'getWelcomeMessage' | 'getState' | 'getAvailableCommands' | 'handleInput' | 'dispose'
>;

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const flushEscape = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30));

/** Lets React flush the effects that re-enable the input box after a reply. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30));

function makeIdleShell(overrides: Partial<StubShell> = {}): StubShell {
  return {
    getWelcomeMessage: () => 'Welcome to codex-dm test shell.',
    getState: () => ({
      phase: 'idle',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    }),
    getAvailableCommands: () => COMMAND_CATALOG.idle,
    handleInput: vi.fn(() => Promise.resolve({ output: 'ok' })),
    dispose: () => {},
    ...overrides
  };
}

function makeSessionShell(overrides: Partial<StubShell> = {}): StubShell {
  return {
    getWelcomeMessage: () => 'Welcome to codex-dm test shell.',
    getState: () => ({
      phase: 'session',
      activeCampaign: { id: 'c1', name: 'Camp' },
      activeSession: { id: 's1', title: 'Session 1' },
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    }),
    getAvailableCommands: () => COMMAND_CATALOG.session,
    handleInput: vi.fn(() => Promise.resolve({ output: 'ok' })),
    dispose: () => {},
    ...overrides
  };
}

function renderApp(shell: StubShell, onForceExit: () => void = vi.fn()) {
  return render(<App shell={shell} onForceExit={onForceExit} />);
}

const LONG_REPLY = Array.from(
  { length: 40 },
  (_, index) => `Line ${index + 1}: cold water laps at the broken pillars of the undercroft.`
).join('\n');

/** A shell whose every reply is long enough to overflow the scrollback viewport. */
function makeLongReplyShell(): StubShell {
  return makeIdleShell({ handleInput: vi.fn(() => Promise.resolve({ output: LONG_REPLY })) });
}

const CTRL_C = '\u0003';

/** A session shell whose GM keeps thinking until the test calls `answer`. */
function makeThinkingShell(): { shell: StubShell; answer: (output: string) => void } {
  const pendingReplies: Array<(reply: { output: string }) => void> = [];
  const shell = makeSessionShell({
    handleInput: vi.fn(
      () =>
        new Promise<{ output: string }>((resolve) => {
          pendingReplies.push(resolve);
        })
    )
  });

  return {
    shell,
    answer: (output) => {
      for (const resolve of pendingReplies.splice(0)) {
        resolve({ output });
      }
    }
  };
}

async function submitLine(stdin: { write(input: string): void }, line: string): Promise<void> {
  stdin.write(line);
  await tick();
  stdin.write('\r');
  await tick();
}

async function seedScrollback(stdin: { write(input: string): void }): Promise<void> {
  stdin.write('look around');
  await tick();
  stdin.write('\r');
  await tick();
  await tick();
}

describe('App', () => {
  it('renders the welcome message on mount', async () => {
    const shell = makeIdleShell();
    const { lastFrame } = renderApp(shell);
    await tick();
    expect(lastFrame() ?? '').toContain('Welcome to codex-dm test shell.');
  });

  it('shows the slash popup filtered by prefix when input starts with /ca', async () => {
    const shell = makeIdleShell();
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    stdin.write('/ca');
    await tick();
    const frame = lastFrame() ?? '';
    expect(frame).toContain('campaign list');
    expect(frame).toContain('campaign create');
    expect(frame).toContain('campaign resume');
  });

  it('completes the first match on Tab keeping the popup visible for the selected command', async () => {
    const shell = makeIdleShell();
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    stdin.write('/ca');
    await tick();
    stdin.write('\t');
    await tick();
    const frame = lastFrame() ?? '';
    expect(frame).toContain('/campaign list ');
    expect(frame).toContain('campaign list');
    expect(frame).not.toContain('campaign create');
  });

  it('dismisses the popup on Esc but preserves the input text', async () => {
    const shell = makeIdleShell();
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    stdin.write('/ca');
    await tick();
    stdin.write('\u001b');
    await flushEscape();
    await tick();
    const frame = lastFrame() ?? '';
    // Popup rows render "▸ /<command>" — the message-label "sys ▸" is unrelated.
    expect(frame).not.toMatch(/▸ \/campaign/);
    expect(frame).not.toContain('campaign list');
    expect(frame).toContain('/ca');
  });

  it('keeps the popup hidden after Esc while additional letters are typed under the slash prefix', async () => {
    const shell = makeIdleShell();
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    stdin.write('/ca');
    await tick();
    stdin.write('\u001b');
    await flushEscape();
    await tick();
    stdin.write('r');
    await tick();
    const afterLetter = lastFrame() ?? '';
    expect(afterLetter).not.toMatch(/▸ \/campaign/);
    expect(afterLetter).not.toContain('campaign list');
    expect(afterLetter).toContain('/car');
  });

  it('re-enables the popup after the slash prefix is removed and typed again', async () => {
    const shell = makeIdleShell();
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    stdin.write('/ca');
    await tick();
    stdin.write('\u001b');
    await flushEscape();
    await tick();
    // Backspace three times: remove 'a', 'c', '/'
    stdin.write('\u007f');
    await tick();
    stdin.write('\u007f');
    await tick();
    stdin.write('\u007f');
    await tick();
    stdin.write('/');
    await tick();
    const frame = lastFrame() ?? '';
    // Popup back: first row (any command) now rendered with the "▸" selector.
    expect(frame).toMatch(/▸ \//);
    expect(frame).toContain('campaign list');
  });

  it('submits plain text and appends a gm reply in session phase', async () => {
    const handleInput = vi.fn(() => Promise.resolve({ output: 'ok' }));
    const shell = makeSessionShell({ handleInput });
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    stdin.write('hi');
    await tick();
    stdin.write('\r');
    await tick();
    await tick();
    expect(handleInput).toHaveBeenCalledWith('hi');
    const frame = lastFrame() ?? '';
    expect(frame).toContain('you ▸ hi');
    expect(frame).toContain('ok');
  });

  it('exits on /quit without calling handleInput', async () => {
    const handleInput = vi.fn(() => Promise.resolve({ output: 'ok' }));
    const shell = makeIdleShell({ handleInput });
    const { stdin } = renderApp(shell);
    await tick();
    stdin.write('/quit');
    await tick();
    stdin.write('\r');
    await tick();
    await tick();
    expect(handleInput).not.toHaveBeenCalled();
  });

  it('renders an Error: prefixed line when handleInput rejects', async () => {
    const handleInput = vi.fn(() =>
      promiseTry(() => {
        throw new Error('boom');
      })
    );
    const shell = makeSessionShell({ handleInput });
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    stdin.write('hi');
    await tick();
    stdin.write('\r');
    await tick();
    await tick();
    expect(lastFrame() ?? '').toContain('Error: boom');
  });

  it('handles a synthetic mouse wheel-down via stdin', async () => {
    const shell = makeIdleShell();
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    stdin.write('\u001b[<65;5;5M');
    await tick();
    stdin.write('hi');
    await tick();
    expect(lastFrame() ?? '').toContain('hi');
  });

  it('moves the scrollback viewport when scrolling up from the sticky bottom', async () => {
    const shell = makeLongReplyShell();
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    await seedScrollback(stdin);
    const bottomFrame = lastFrame() ?? '';
    stdin.write('\u001b[<64;5;5M');
    await tick();
    const scrolledFrame = lastFrame() ?? '';
    expect(scrolledFrame).not.toBe(bottomFrame);
  });

  it('moves the scrollback viewport when paging up from the sticky bottom', async () => {
    const shell = makeLongReplyShell();
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    await seedScrollback(stdin);
    const bottomFrame = lastFrame() ?? '';
    stdin.write('\u001b[5~');
    await tick();
    const scrolledFrame = lastFrame() ?? '';
    expect(scrolledFrame).not.toBe(bottomFrame);
  });

  it('copies a dragged selection and flashes the footer status', async () => {
    const shell = makeLongReplyShell();
    const { stdin, lastFrame } = renderApp(shell);
    await tick();
    await seedScrollback(stdin);
    stdin.write('\u001b[<0;6;3M');
    await tick();
    stdin.write('\u001b[<32;20;3M');
    await tick();
    stdin.write('\u001b[<0;20;3m');
    await tick();
    const frame = lastFrame() ?? '';
    expect(frame).toMatch(/Copied \d+ chars?/);
  });

  describe('Ctrl+C', () => {
    it('exits right away when the GM is not thinking', async () => {
      const onForceExit = vi.fn();
      const { stdin, lastFrame } = renderApp(makeIdleShell(), onForceExit);
      await tick();
      stdin.write(CTRL_C);
      await tick();
      // The app has unmounted, so typed text no longer reaches the input box.
      stdin.write('abc');
      await tick();
      expect(lastFrame() ?? '').not.toContain('abc');
      expect(onForceExit).not.toHaveBeenCalled();
    });

    it('asks for a second press while the GM is thinking and force-exits on it', async () => {
      const onForceExit = vi.fn();
      const { shell } = makeThinkingShell();
      const { stdin, lastFrame } = renderApp(shell, onForceExit);
      await tick();
      await submitLine(stdin, 'I listen at the door');
      expect(lastFrame() ?? '').toContain(THINKING_LABEL);
      expect(lastFrame() ?? '').not.toContain(FORCE_EXIT_HINT);

      stdin.write(CTRL_C);
      await tick();
      expect(lastFrame() ?? '').toContain(FORCE_EXIT_HINT);
      expect(onForceExit).not.toHaveBeenCalled();

      stdin.write(CTRL_C);
      await tick();
      expect(onForceExit).toHaveBeenCalledTimes(1);
    });

    it('counts two presses that arrive before a re-render', async () => {
      const onForceExit = vi.fn();
      const { shell } = makeThinkingShell();
      const { stdin } = renderApp(shell, onForceExit);
      await tick();
      await submitLine(stdin, 'I listen at the door');
      stdin.write(CTRL_C);
      stdin.write(CTRL_C);
      await tick();
      expect(onForceExit).toHaveBeenCalledTimes(1);
    });

    it('forgets the first press once the GM answers', async () => {
      const onForceExit = vi.fn();
      const { shell, answer } = makeThinkingShell();
      const { stdin, lastFrame } = renderApp(shell, onForceExit);
      await tick();
      await submitLine(stdin, 'I listen at the door');
      stdin.write(CTRL_C);
      await tick();
      expect(lastFrame() ?? '').toContain(FORCE_EXIT_HINT);

      answer('Water drips somewhere beyond the door.');
      await settle();
      const frame = lastFrame() ?? '';
      expect(frame).toContain('Water drips somewhere beyond the door.');
      expect(frame).not.toContain(FORCE_EXIT_HINT);

      await submitLine(stdin, 'I push the door open');
      stdin.write(CTRL_C);
      await tick();
      expect(lastFrame() ?? '').toContain(FORCE_EXIT_HINT);
      expect(onForceExit).not.toHaveBeenCalled();
    });
  });
});
