export type MouseButton = 'left' | 'middle' | 'right';

export type MouseEvent =
  | { kind: 'wheel-up'; x: number; y: number }
  | { kind: 'wheel-down'; x: number; y: number }
  | { kind: 'press'; button: MouseButton; x: number; y: number }
  | { kind: 'drag'; button: MouseButton; x: number; y: number }
  | { kind: 'release'; x: number; y: number };

// The ESC before "[<" is optional in the input and not captured, so the pattern starts at "[".
const SGR_PATTERN = /\[<(\d+);(\d+);(\d+)([Mm])/g;

const BUTTON_BY_LOW_BITS: Partial<Record<number, MouseButton>> = {
  0: 'left',
  1: 'middle',
  2: 'right'
};

export function parseMouseEvents(input: string): MouseEvent[] {
  if (input.length === 0) return [];
  const events: MouseEvent[] = [];
  for (const match of input.matchAll(SGR_PATTERN)) {
    const code = Number.parseInt(match[1], 10);
    const x = Number.parseInt(match[2], 10) - 1;
    const y = Number.parseInt(match[3], 10) - 1;
    const isPress = match[4] === 'M';

    if (Number.isNaN(code) || Number.isNaN(x) || Number.isNaN(y)) continue;

    if (code === 64) {
      events.push({ kind: 'wheel-up', x, y });
      continue;
    }
    if (code === 65) {
      events.push({ kind: 'wheel-down', x, y });
      continue;
    }

    const hasMotion = (code & 32) !== 0;
    const button = BUTTON_BY_LOW_BITS[code & 0b11];
    if (!button) continue;

    if (!isPress) {
      events.push({ kind: 'release', x, y });
      continue;
    }
    events.push({ kind: hasMotion ? 'drag' : 'press', button, x, y });
  }
  return events;
}
