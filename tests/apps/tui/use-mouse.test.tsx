import { cleanup, render } from 'ink-testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Text } from 'ink';
import { useMouse } from '#apps/tui/hooks/use-mouse.js';
import type { MouseEvent } from '#apps/tui/mouse/parse.js';
import { waitForFrame } from '../../support/wait-for-frame.js';

type MouseEventHandler = (event: MouseEvent) => void;

function Harness({ onEvent }: { onEvent: MouseEventHandler }) {
  useMouse(onEvent);
  return <Text>ready</Text>;
}

/** Renders the harness and waits until it is drawn and listens for input. */
async function renderHarness(onEvent: MouseEventHandler) {
  const harness = render(<Harness onEvent={onEvent} />);
  await waitForFrame(harness.lastFrame, (frame) => {
    expect(frame).toContain('ready');
  });
  return harness;
}

afterEach(cleanup);

// Ink hands input to `useMouse` while `write` runs, so each event is dispatched when `write`
// returns.
describe('useMouse', () => {
  it('dispatches parsed events from Ink input bursts', async () => {
    const onEvent = vi.fn<MouseEventHandler>();
    const { stdin } = await renderHarness(onEvent);
    stdin.write('[<64;10;5M');
    expect(onEvent).toHaveBeenCalledWith({ kind: 'wheel-up', x: 9, y: 4 });
  });

  it('ignores non-mouse input', async () => {
    const onEvent = vi.fn<MouseEventHandler>();
    const { stdin } = await renderHarness(onEvent);
    stdin.write('hello');
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('dispatches press → drag → release in order', async () => {
    const onEvent = vi.fn<MouseEventHandler>();
    const { stdin } = await renderHarness(onEvent);
    stdin.write('[<0;5;5M');
    stdin.write('[<32;6;5M');
    stdin.write('[<0;6;5m');
    const kinds = onEvent.mock.calls.map((c) => c[0].kind);
    expect(kinds).toEqual(['press', 'drag', 'release']);
  });
});
