import { useEffect } from 'react';
import { useInput } from 'ink';
import { parseMouseEvents, type MouseEvent } from '../mouse/parse.js';

export function useMouse(onEvent: (event: MouseEvent) => void): void {
  useInput((input) => {
    if (input.length === 0) return;
    const events = parseMouseEvents(input);
    for (const event of events) {
      onEvent(event);
    }
  });
}

/** Turns on SGR button-drag mouse reporting while mounted, when stdin is a terminal. */
export function useMouseReporting(): void {
  useEffect(() => {
    if (!process.stdin.isTTY) return;
    const out = process.stdout;
    out.write('\u001b[?1002h\u001b[?1006h');
    return () => {
      out.write('\u001b[?1006l\u001b[?1002l');
    };
  }, []);
}
