import React from 'react';
import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';
import { Text } from 'ink';
import { useMouse } from '../../src/tui/hooks/use-mouse.js';

function Harness({ onEvent }: { onEvent: ReturnType<typeof vi.fn> }) {
  useMouse(onEvent);
  return <Text>ready</Text>;
}

const tick = () => new Promise((r) => setImmediate(r));

describe('useMouse', () => {
  it('dispatches parsed events from Ink input bursts', async () => {
    const onEvent = vi.fn();
    const { stdin } = render(<Harness onEvent={onEvent} />);
    await tick();
    stdin.write('[<64;10;5M');
    await tick();
    expect(onEvent).toHaveBeenCalledWith({ kind: 'wheel-up', x: 9, y: 4 });
  });

  it('ignores non-mouse input', async () => {
    const onEvent = vi.fn();
    const { stdin } = render(<Harness onEvent={onEvent} />);
    await tick();
    stdin.write('hello');
    await tick();
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('dispatches press → drag → release in order', async () => {
    const onEvent = vi.fn();
    const { stdin } = render(<Harness onEvent={onEvent} />);
    await tick();
    stdin.write('[<0;5;5M');
    await tick();
    stdin.write('[<32;6;5M');
    await tick();
    stdin.write('[<0;6;5m');
    await tick();
    const kinds = onEvent.mock.calls.map((c) => c[0].kind);
    expect(kinds).toEqual(['press', 'drag', 'release']);
  });
});
