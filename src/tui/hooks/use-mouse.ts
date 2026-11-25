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
