import { useState } from 'react';
import { cleanup, render } from 'ink-testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputBox } from '#apps/tui/components/input-box.js';
import { waitForFrame } from '../../support/wait-for-frame.js';

type HarnessProps = {
  onSubmit?: (value: string) => void;
  onChange?: (value: string) => void;
  initial?: string;
  suppressSubmit?: boolean;
};

function Harness({ onSubmit, onChange, initial = '', suppressSubmit }: HarnessProps) {
  const [value, setValue] = useState(initial);
  return (
    <InputBox
      value={value}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
      onSubmit={onSubmit ?? (() => {})}
      suppressSubmit={suppressSubmit}
    />
  );
}

/** The cursor block the input box draws at the cursor position. */
const CURSOR = '\u2588';

const LEFT = '\u001b[D';
const UP = '\u001b[A';
const DOWN = '\u001b[B';

/** Renders the harness and waits for its first frame, which shows the cursor. */
async function renderHarness(props: HarnessProps = {}) {
  const box = render(<Harness {...props} />);
  await waitForFrame(box.lastFrame, (frame) => {
    expect(frame).toContain(CURSOR);
  });
  return box;
}

/** Strips the cursor block so a test can match the text around it. */
function withoutCursor(frame: string): string {
  return frame.replaceAll(CURSOR, '');
}

afterEach(cleanup);

describe('InputBox', () => {
  it('renders typed characters in the buffer', async () => {
    const { stdin, lastFrame } = await renderHarness();
    stdin.write('hello');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain('hello');
    });
  });

  it('inserts a newline when Alt+Enter is pressed', async () => {
    const { stdin, lastFrame } = await renderHarness();
    stdin.write('hello');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain('hello');
    });
    stdin.write('\u001b\r');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain('hello');
      // Expect at least two content rows: "hello" row and an empty row (+ 2 border rows)
      expect(frame.split('\n').length).toBeGreaterThanOrEqual(4);
    });
  });

  it('submits the joined buffer on plain Enter without calling onChange', async () => {
    const onSubmit = vi.fn();
    const onChange = vi.fn();
    const { stdin, lastFrame } = await renderHarness({ onSubmit, onChange });
    stdin.write('hello');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain('hello');
    });
    stdin.write('\u001b\r');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame.split('\n').length).toBeGreaterThanOrEqual(4);
    });
    onChange.mockClear();
    // Ink hands a key to the input box while `write` runs, so the call is already made.
    stdin.write('\r');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('hello\n');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('clears the buffer on Ctrl+U', async () => {
    const { stdin, lastFrame } = await renderHarness();
    stdin.write('hello');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain('hello');
    });
    stdin.write('\u0015');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).not.toContain('hello');
    });
  });

  it('accepts paste bursts with embedded newlines', async () => {
    const { stdin, lastFrame } = await renderHarness();
    stdin.write('line one\nline two');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain('line one');
      expect(frame).toContain('line two');
    });
  });

  it('deletes the last character on Backspace', async () => {
    const { stdin, lastFrame } = await renderHarness();
    stdin.write('abc');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain('abc');
    });
    stdin.write('\u007f');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain('ab');
      expect(frame).not.toMatch(/abc/);
    });
  });

  it('preserves the preferred column across consecutive vertical moves', async () => {
    const { stdin, lastFrame } = await renderHarness({
      initial: 'longlongline\nshort\nanotherlongline'
    });
    // Cursor begins at the end of the whole value. Each key must render before the
    // next one goes out, because the key handler reads the cursor of the last render.
    // Move to col 10 of the first line: Up twice lands at its end (col 12), and two
    // Left presses step back and clear the preferred column the Up presses set.
    const steps: Array<[key: string, line: string]> = [
      [UP, `short${CURSOR}`],
      [UP, `longlongline${CURSOR}`],
      [LEFT, `longlonglin${CURSOR}e`],
      [LEFT, `longlongli${CURSOR}ne`]
    ];
    for (const [key, line] of steps) {
      stdin.write(key);
      await waitForFrame(lastFrame, (frame) => {
        expect(frame).toContain(line);
      });
    }
    // First Down: target row is "short" (len 5) — cursor lands at end (col 5),
    // but preferredCol should remain 10.
    stdin.write(DOWN);
    // On "short" the cursor block should be at the end of the line.
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain(`short${CURSOR}`);
    });
    // Second Down: target row is "anotherlongline" (len 15) — cursor should
    // land at col 10, not at col 5.
    stdin.write(DOWN);
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain(`anotherlon${CURSOR}gline`);
    });
  });

  it('skips submit and does not insert a newline when suppressSubmit is true', async () => {
    const onSubmit = vi.fn();
    const onChange = vi.fn();
    const { stdin } = await renderHarness({
      onSubmit,
      onChange,
      suppressSubmit: true,
      initial: 'hello'
    });
    // Ink hands a key to the input box while `write` runs, so a submit or an edit would already
    // have been made.
    stdin.write('\r');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('drops SGR mouse fragments from the input buffer', async () => {
    const onChange = vi.fn();
    const { stdin } = await renderHarness({ onChange });
    // Ink hands a key to the input box while `write` runs, so an edit would already have been made.
    stdin.write('[<0;10;5M');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('strips SGR mouse fragment and keeps trailing printable chars', async () => {
    const { stdin, lastFrame } = await renderHarness();
    stdin.write('[<0;1;1Ma');
    await waitForFrame(lastFrame, (frame) => {
      expect(withoutCursor(frame)).toContain('a');
      expect(frame).not.toMatch(/\[</);
    });
  });

  it('inserts characters at the cursor when moved with left arrow', async () => {
    const { stdin, lastFrame } = await renderHarness();
    stdin.write('abc');
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain(`abc${CURSOR}`);
    });
    stdin.write(LEFT);
    await waitForFrame(lastFrame, (frame) => {
      expect(frame).toContain(`ab${CURSOR}c`);
    });
    stdin.write('X');
    // The visible frame includes the cursor block inserted at the cursor;
    // strip it before asserting the logical buffer "abXc".
    await waitForFrame(lastFrame, (frame) => {
      expect(withoutCursor(frame)).toContain('abXc');
    });
  });
});
