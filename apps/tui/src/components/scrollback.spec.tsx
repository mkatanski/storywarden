import chalk from 'chalk';
import { render } from 'ink-testing-library';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Scrollback } from './scrollback';
import type { Message } from '../hooks/use-messages';
import type { Selection } from '../hooks/use-selection';

/** The scrollback scrolled to its end, wide and tall enough for `messages`. */
function renderMessages(messages: Message[]) {
  return render(
    <Scrollback
      messages={messages}
      pending={null}
      scrollOffset={Number.MAX_SAFE_INTEGER}
      viewportHeight={40}
      viewportWidth={80}
    />
  );
}

describe('Scrollback', () => {
  let previousChalkLevel: typeof chalk.level;
  beforeAll(() => {
    previousChalkLevel = chalk.level;
    chalk.level = 1;
  });
  afterAll(() => {
    chalk.level = previousChalkLevel;
  });

  it('renders both user and gm messages when pending is null', () => {
    const messages: Message[] = [
      { id: '1', role: 'user', text: 'hello there' },
      { id: '2', role: 'gm', text: 'greetings traveler' }
    ];
    const { lastFrame } = render(
      <Scrollback
        messages={messages}
        pending={null}
        scrollOffset={Number.MAX_SAFE_INTEGER}
        viewportHeight={40}
        viewportWidth={80}
      />
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('hello there');
    expect(frame).toContain('greetings traveler');
  });

  it('renders a user message with "you ▸" label', () => {
    const { lastFrame } = renderMessages([{ id: '1', role: 'user', text: 'hi' }]);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('you ▸');
    expect(frame).toContain('hi');
  });

  it('renders a gm message with markdown bold ANSI', () => {
    const { lastFrame } = renderMessages([{ id: '2', role: 'gm', text: '**bold**' }]);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('\u001b[1m');
  });

  it('renders a system message with "sys ▸" label and no markdown transformation', () => {
    const { lastFrame } = renderMessages([{ id: '3', role: 'system', text: 'sys line' }]);
    const frame = lastFrame() ?? '';
    expect(frame).toContain('sys ▸');
    expect(frame).toContain('sys line');
  });

  it('renders the pending spinner label when pending is set', () => {
    const { lastFrame } = render(
      <Scrollback
        messages={[]}
        pending="GM is thinking…"
        scrollOffset={Number.MAX_SAFE_INTEGER}
        viewportHeight={40}
        viewportWidth={80}
      />
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('thinking');
  });

  it('slices the visible window according to scrollOffset', () => {
    const messages: Message[] = Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`,
      role: 'user' as const,
      text: `message ${i}`
    }));
    const { lastFrame } = render(
      <Scrollback
        messages={messages}
        pending={null}
        scrollOffset={0}
        viewportHeight={4}
        viewportWidth={80}
      />
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('message 0');
    expect(frame).not.toContain('message 7');
  });

  it('renders an inverse-video slice over the selected region', () => {
    const messages: Message[] = [{ id: 'm0', role: 'user', text: 'hello world' }];
    const selection: Selection = {
      anchor: { line: 0, col: 6 },
      focus: { line: 0, col: 11 },
      active: false
    };
    const { lastFrame } = render(
      <Scrollback
        messages={messages}
        pending={null}
        scrollOffset={0}
        viewportHeight={5}
        viewportWidth={40}
        selection={selection}
      />
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('\u001b[7mworld\u001b[27m');
  });
});
