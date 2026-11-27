import { cleanup, render } from 'ink-testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '#apps/tui/app.js';
import { COMMAND_CATALOG } from '#apps/tui/commands/catalog.js';
import type { TuiController } from '#apps/tui/controller/create-controller.js';
import type { Reply } from '#apps/tui/controller/state.js';
import { promiseTry } from '#shared/promise-try.js';
import { FORCE_EXIT_HINT, THINKING_LABEL } from '#apps/tui/text.js';
import { waitForFrame } from '../../support/wait-for-frame.js';

type StubController = Pick<
  TuiController,
  'welcome' | 'getView' | 'getAvailableCommands' | 'submit' | 'dispose'
>;

const WELCOME = 'Welcome to the codex-dm test TUI.';

/** The cursor block the input box draws after the typed text. */
const CURSOR = '\u2588';

const system = (text: string): Reply => ({ role: 'system', text });
const gm = (text: string): Reply => ({ role: 'gm', text });

function makeIdleController(overrides: Partial<StubController> = {}): StubController {
  return {
    welcome: () => system(WELCOME),
    getView: () => ({
      phase: 'idle',
      activeCampaign: undefined,
      activeSession: undefined,
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    }),
    getAvailableCommands: () => COMMAND_CATALOG.idle,
    submit: vi.fn<TuiController['submit']>(() => Promise.resolve([system('ok')])),
    dispose: () => {},
    ...overrides
  };
}

function makeSessionController(overrides: Partial<StubController> = {}): StubController {
  return {
    welcome: () => system(WELCOME),
    getView: () => ({
      phase: 'session',
      activeCampaign: { id: 'c1', name: 'Camp' },
      activeSession: { id: 's1', title: 'Session 1' },
      systemModule: undefined,
      playMode: undefined,
      onboardingStep: undefined
    }),
    getAvailableCommands: () => COMMAND_CATALOG.session,
    submit: vi.fn<TuiController['submit']>(() => Promise.resolve([gm('ok')])),
    dispose: () => {},
    ...overrides
  };
}

type RenderedApp = ReturnType<typeof render>;

/** Renders the app and waits for the welcome message, which an effect adds after mounting. */
async function renderApp(
  controller: StubController,
  onForceExit: () => void = vi.fn()
): Promise<RenderedApp> {
  const app = render(<App controller={controller} onForceExit={onForceExit} />);
  await waitForFrame(app.lastFrame, (frame) => {
    expect(frame).toContain(WELCOME);
  });
  return app;
}

/** Waits until the app has unmounted. Ink then ends its output with a bare newline. */
async function waitForExit(lastFrame: RenderedApp['lastFrame']): Promise<void> {
  await waitForFrame(lastFrame, (frame) => {
    expect(frame).toBe('\n');
  });
}

const LONG_REPLY = Array.from(
  { length: 40 },
  (_, index) => `Line ${index + 1}: cold water laps at the broken pillars of the undercroft.`
).join('\n');

/** A controller whose every reply is long enough to overflow the scrollback viewport. */
function makeLongReplyController(): StubController {
  return makeIdleController({
    submit: vi.fn<TuiController['submit']>(() => Promise.resolve([system(LONG_REPLY)]))
  });
}

const CTRL_C = '\u0003';

/** A left-button drag across the first line of the scrollback, as SGR mouse reports. */
const MOUSE_PRESS = '\u001b[<0;6;3M';
const MOUSE_DRAG = '\u001b[<32;20;3M';
const MOUSE_RELEASE = '\u001b[<0;20;3m';

/** A session controller whose GM keeps thinking until the test calls `answer`. */
function makeThinkingController(): {
  controller: StubController;
  answer: (text: string) => void;
} {
  const pendingReplies: Array<(replies: Reply[]) => void> = [];
  const controller = makeSessionController({
    submit: vi.fn<TuiController['submit']>(
      () =>
        new Promise<Reply[]>((resolve) => {
          pendingReplies.push(resolve);
        })
    )
  });

  return {
    controller,
    answer: (text) => {
      for (const resolve of pendingReplies.splice(0)) {
        resolve([gm(text)]);
      }
    }
  };
}

/** Types `line` into the input box and submits it, waiting until it shows as the player's line. */
async function submitLine({ stdin, lastFrame }: RenderedApp, line: string): Promise<void> {
  stdin.write(line);
  await waitForFrame(lastFrame, (frame) => {
    expect(frame).toContain(`${line}${CURSOR}`);
  });
  stdin.write('\r');
  await waitForFrame(lastFrame, (frame) => {
    expect(frame).toContain(`you ▸ ${line}`);
  });
}

/** Submits a line to a long-reply controller and waits until the reply's last line shows. */
async function seedScrollback(app: RenderedApp): Promise<void> {
  await submitLine(app, 'look around');
  await waitForFrame(app.lastFrame, (frame) => {
    expect(frame).toContain('Line 40:');
  });
}

/** Types `/ca` and waits for the popup with the matching commands. */
async function openCampaignPopup({ stdin, lastFrame }: RenderedApp): Promise<void> {
  stdin.write('/ca');
  await waitForFrame(lastFrame, (frame) => {
    expect(frame).toContain('campaign list');
  });
}

/** Presses Esc and waits until the popup is gone. */
async function dismissPopup({ stdin, lastFrame }: RenderedApp): Promise<void> {
  stdin.write('\u001b');
  // Ink holds a lone Esc back for a moment in case more of an escape sequence follows.
  await waitForFrame(lastFrame, (frame) => {
    // Popup rows render "▸ /<command>" — the message-label "sys ▸" is unrelated.
    expect(frame).not.toMatch(/▸ \/campaign/);
    expect(frame).not.toContain('campaign list');
  });
}

afterEach(cleanup);

describe('App', () => {
  it('renders the welcome message on mount', async () => {
    const { lastFrame } = await renderApp(makeIdleController());
    expect(lastFrame() ?? '').toContain(WELCOME);
  });

  it('shows the slash popup filtered by prefix when input starts with /ca', async () => {
    const { stdin, lastFrame } = await renderApp(makeIdleController());
    stdin.write('/ca');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain('campaign list');
      expect(frame).toContain('campaign create');
      expect(frame).toContain('campaign resume');
    });
  });

  it('completes the first match on Tab keeping the popup visible for the selected command', async () => {
    const app = await renderApp(makeIdleController());
    await openCampaignPopup(app);
    app.stdin.write('\t');
    await waitForFrame(app.lastFrame, (frame) => {
      expect(frame).toContain('/campaign list ');
      expect(frame).toContain('campaign list');
      expect(frame).not.toContain('campaign create');
    });
  });

  it('dismisses the popup on Esc but preserves the input text', async () => {
    const app = await renderApp(makeIdleController());
    await openCampaignPopup(app);
    await dismissPopup(app);
    expect(app.lastFrame() ?? '').toContain('/ca');
  });

  it('keeps the popup hidden after Esc while additional letters are typed under the slash prefix', async () => {
    const app = await renderApp(makeIdleController());
    await openCampaignPopup(app);
    await dismissPopup(app);
    app.stdin.write('r');
    await waitForFrame(app.lastFrame, (frame) => {
      expect(frame).toContain('/car');
      expect(frame).not.toMatch(/▸ \/campaign/);
      expect(frame).not.toContain('campaign list');
    });
  });

  it('re-enables the popup after the slash prefix is removed and typed again', async () => {
    const app = await renderApp(makeIdleController());
    await openCampaignPopup(app);
    await dismissPopup(app);
    // Backspace three times: remove 'a', 'c', '/'. Each key edits the input, so the frame changes
    // before the next key goes out.
    for (let i = 0; i < 3; i++) {
      const before = app.lastFrame();
      app.stdin.write('\u007f');
      await waitForFrame(app.lastFrame, (frame) => {
        expect(frame).not.toBe(before);
      });
    }
    app.stdin.write('/');
    await waitForFrame(app.lastFrame, (frame) => {
      // Popup back: first row (any command) now rendered with the "▸" selector.
      expect(frame).toMatch(/▸ \//);
      expect(frame).toContain('campaign list');
    });
  });

  it('submits plain text and appends each reply with its role', async () => {
    const submit = vi.fn<TuiController['submit']>(() =>
      Promise.resolve([gm('The torch gutters.'), system('Checkpoint saved: torch')])
    );
    const app = await renderApp(makeSessionController({ submit }));
    await submitLine(app, 'hi');
    expect(submit).toHaveBeenCalledWith('hi');
    await waitForFrame(app.lastFrame, (frame) => {
      expect(frame).toContain('GM  ▸ The torch gutters.');
      expect(frame).toContain('sys ▸ Checkpoint saved: torch');
    });
  });

  it('exits on /quit without calling submit', async () => {
    const submit = vi.fn<TuiController['submit']>(() => Promise.resolve([system('ok')]));
    const { stdin, lastFrame } = await renderApp(makeIdleController({ submit }));
    stdin.write('/quit');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain(`/quit${CURSOR}`);
    });
    stdin.write('\r');
    await waitForExit(lastFrame);
    expect(submit).not.toHaveBeenCalled();
  });

  it('renders an Error: prefixed line when submit rejects', async () => {
    const submit = vi.fn<TuiController['submit']>(() =>
      promiseTry(() => {
        throw new Error('boom');
      })
    );
    const app = await renderApp(makeSessionController({ submit }));
    await submitLine(app, 'hi');
    await waitForFrame(app.lastFrame, (frame) => {
      expect(frame).toContain('Error: boom');
    });
  });

  it('handles a synthetic mouse wheel-down via stdin', async () => {
    const { stdin, lastFrame } = await renderApp(makeIdleController());
    stdin.write('\u001b[<65;5;5M');
    stdin.write('hi');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain(`hi${CURSOR}`);
      expect(frame).not.toContain('[<');
    });
  });

  it('moves the scrollback viewport when scrolling up from the sticky bottom', async () => {
    const app = await renderApp(makeLongReplyController());
    await seedScrollback(app);
    const bottomFrame = app.lastFrame();
    app.stdin.write('\u001b[<64;5;5M');
    await waitForFrame(app.lastFrame, (frame) => {
      expect(frame).not.toBe(bottomFrame);
    });
  });

  it('moves the scrollback viewport when paging up from the sticky bottom', async () => {
    const app = await renderApp(makeLongReplyController());
    await seedScrollback(app);
    const bottomFrame = app.lastFrame();
    app.stdin.write('\u001b[5~');
    await waitForFrame(app.lastFrame, (frame) => {
      expect(frame).not.toBe(bottomFrame);
    });
  });

  it('copies a dragged selection and flashes the footer status', async () => {
    const app = await renderApp(makeLongReplyController());
    await seedScrollback(app);
    // Press and drag keep the selection in a ref as they arrive, so the release needs no render
    // in between.
    app.stdin.write(MOUSE_PRESS);
    app.stdin.write(MOUSE_DRAG);
    app.stdin.write(MOUSE_RELEASE);
    await waitForFrame(app.lastFrame, (frame) => {
      expect(frame).toMatch(/Copied \d+ chars?/);
    });
  });

  it('copies a selection when the app renders between press, drag and release', async () => {
    const app = await renderApp(makeLongReplyController());
    await seedScrollback(app);
    for (const event of [MOUSE_PRESS, MOUSE_DRAG]) {
      const framesBefore = app.frames.length;
      app.stdin.write(event);
      // The selection highlight has no styling in test frames, so wait for Ink to draw a frame.
      await waitForFrame(app.lastFrame, () => {
        expect(app.frames.length).toBeGreaterThan(framesBefore);
      });
    }
    app.stdin.write(MOUSE_RELEASE);
    await waitForFrame(app.lastFrame, (frame) => {
      expect(frame).toMatch(/Copied \d+ chars?/);
    });
  });

  describe('Ctrl+C', () => {
    it('exits right away when the GM is not thinking', async () => {
      const onForceExit = vi.fn();
      const { stdin, lastFrame } = await renderApp(makeIdleController(), onForceExit);
      stdin.write(CTRL_C);
      await waitForExit(lastFrame);
      // The app has unmounted, so typed text no longer reaches the input box.
      stdin.write('abc');
      expect(lastFrame() ?? '').not.toContain('abc');
      expect(onForceExit).not.toHaveBeenCalled();
    });

    it('asks for a second press while the GM is thinking and force-exits on it', async () => {
      const onForceExit = vi.fn();
      const { controller } = makeThinkingController();
      const app = await renderApp(controller, onForceExit);
      await submitLine(app, 'I listen at the door');
      await waitForFrame(app.lastFrame, (frame) => {
        expect(frame).toContain(THINKING_LABEL);
        expect(frame).not.toContain(FORCE_EXIT_HINT);
      });

      app.stdin.write(CTRL_C);
      await waitForFrame(app.lastFrame, (frame) => {
        expect(frame).toContain(FORCE_EXIT_HINT);
      });
      expect(onForceExit).not.toHaveBeenCalled();

      app.stdin.write(CTRL_C);
      expect(onForceExit).toHaveBeenCalledTimes(1);
    });

    it('counts two presses that arrive before a re-render', async () => {
      const onForceExit = vi.fn();
      const { controller } = makeThinkingController();
      const app = await renderApp(controller, onForceExit);
      await submitLine(app, 'I listen at the door');
      app.stdin.write(CTRL_C);
      app.stdin.write(CTRL_C);
      expect(onForceExit).toHaveBeenCalledTimes(1);
    });

    it('forgets the first press once the GM answers', async () => {
      const onForceExit = vi.fn();
      const { controller, answer } = makeThinkingController();
      const app = await renderApp(controller, onForceExit);
      await submitLine(app, 'I listen at the door');
      app.stdin.write(CTRL_C);
      await waitForFrame(app.lastFrame, (frame) => {
        expect(frame).toContain(FORCE_EXIT_HINT);
      });

      answer('Water drips somewhere beyond the door.');
      await waitForFrame(app.lastFrame, (frame) => {
        expect(frame).toContain('Water drips somewhere beyond the door.');
        expect(frame).not.toContain(FORCE_EXIT_HINT);
      });

      await submitLine(app, 'I push the door open');
      app.stdin.write(CTRL_C);
      await waitForFrame(app.lastFrame, (frame) => {
        expect(frame).toContain(FORCE_EXIT_HINT);
      });
      expect(onForceExit).not.toHaveBeenCalled();
    });
  });
});
