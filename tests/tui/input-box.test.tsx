import React, {useState} from 'react';
import {render} from 'ink-testing-library';
import {describe, expect, it, vi} from 'vitest';
import {InputBox} from '../../src/tui/components/input-box.js';

type HarnessProps = {
  onSubmit?: (value: string) => void;
  initial?: string;
  suppressSubmit?: boolean;
};

function Harness({onSubmit, initial = '', suppressSubmit}: HarnessProps) {
  const [value, setValue] = useState(initial);
  return (
    <InputBox
      value={value}
      onChange={setValue}
      onSubmit={onSubmit ?? (() => {})}
      suppressSubmit={suppressSubmit}
    />
  );
}

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('InputBox', () => {
  it('renders typed characters in the buffer', async () => {
    const {stdin, lastFrame} = render(<Harness />);
    await tick();
    stdin.write('hello');
    await tick();
    expect(lastFrame() ?? '').toContain('hello');
  });

  it('inserts a newline when Alt+Enter is pressed', async () => {
    const {stdin, lastFrame} = render(<Harness />);
    await tick();
    stdin.write('hello');
    await tick();
    stdin.write('\u001b\r');
    await tick();
    const frame = lastFrame() ?? '';
    expect(frame).toContain('hello');
    // Expect at least two content rows: "hello" row and an empty row (+ 2 border rows)
    expect(frame.split('\n').length).toBeGreaterThanOrEqual(4);
  });

  it('submits the joined buffer on plain Enter without calling onChange', async () => {
    const onSubmit = vi.fn();
    const {stdin} = render(<Harness onSubmit={onSubmit} />);
    await tick();
    stdin.write('hello');
    await tick();
    stdin.write('\u001b\r');
    await tick();
    stdin.write('\r');
    await tick();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('hello\n');
  });

  it('clears the buffer on Ctrl+U', async () => {
    const {stdin, lastFrame} = render(<Harness />);
    await tick();
    stdin.write('hello');
    await tick();
    expect(lastFrame() ?? '').toContain('hello');
    stdin.write('\u0015');
    await tick();
    expect(lastFrame() ?? '').not.toContain('hello');
  });

  it('accepts paste bursts with embedded newlines', async () => {
    const {stdin, lastFrame} = render(<Harness />);
    await tick();
    stdin.write('line one\nline two');
    await tick();
    const frame = lastFrame() ?? '';
    expect(frame).toContain('line one');
    expect(frame).toContain('line two');
  });

  it('deletes the last character on Backspace', async () => {
    const {stdin, lastFrame} = render(<Harness />);
    await tick();
    stdin.write('abc');
    await tick();
    stdin.write('\u007f');
    await tick();
    const frame = lastFrame() ?? '';
    expect(frame).toContain('ab');
    expect(frame).not.toMatch(/abc/);
  });

  it(
    'preserves the preferred column across consecutive vertical moves',
    async () => {
    const {stdin, lastFrame} = render(
      <Harness initial={'longlongline\nshort\nanotherlongline'} />
    );
    await tick();
    // Cursor begins at end of the whole value (offset 34); move left 24 times
    // to land at col 10 of the first line. Each write must be awaited so the
    // component re-renders with the updated cursor before the next left fires
    // (useInput closes over the current cursor value).
    for (let i = 0; i < 24; i++) {
      stdin.write('\u001b[D');
      await tick();
    }
    // First Down: target row is "short" (len 5) — cursor lands at end (col 5),
    // but preferredCol should remain 10.
    stdin.write('\u001b[B');
    await tick();
    const midFrame = lastFrame() ?? '';
    // On "short" the cursor block should be at the end of the line.
    expect(midFrame).toContain('short\u2588');
    // Second Down: target row is "anotherlongline" (len 15) — cursor should
    // land at col 10, not at col 5.
    stdin.write('\u001b[B');
    await tick();
    const finalFrame = lastFrame() ?? '';
    expect(finalFrame).toContain('anotherlon\u2588gline');
    },
    20000
  );

  it('skips submit and does not insert a newline when suppressSubmit is true', async () => {
    const onSubmit = vi.fn();
    const {stdin, lastFrame} = render(
      <Harness onSubmit={onSubmit} suppressSubmit initial="hello" />
    );
    await tick();
    stdin.write('\r');
    await tick();
    expect(onSubmit).not.toHaveBeenCalled();
    const frame = lastFrame() ?? '';
    // Still single content line — no newline was inserted.
    expect(frame).toContain('hello');
    expect(frame.split('\n').length).toBeLessThan(4);
  });

  it('drops SGR mouse fragments from the input buffer', async () => {
    const {stdin, lastFrame} = render(<Harness />);
    await tick();
    stdin.write('[<0;10;5M');
    await tick();
    const frame = lastFrame() ?? '';
    expect(frame).not.toMatch(/\[</);
  });

  it('strips SGR mouse fragment and keeps trailing printable chars', async () => {
    const {stdin, lastFrame} = render(<Harness />);
    await tick();
    stdin.write('[<0;1;1Ma');
    await tick();
    const frame = (lastFrame() ?? '').replace(/\u2588/g, '');
    expect(frame).toContain('a');
    expect(frame).not.toMatch(/\[</);
  });

  it(
    'inserts characters at the cursor when moved with left arrow',
    async () => {
      const {stdin, lastFrame} = render(<Harness />);
      await tick();
      stdin.write('abc');
      await tick();
      stdin.write('\u001b[D');
      await tick();
      stdin.write('X');
      await tick();
      // The visible frame includes a cursor block (█) inserted at the cursor;
      // strip it before asserting the logical buffer "abXc".
      const frame = (lastFrame() ?? '').replace(/\u2588/g, '');
      expect(frame).toContain('abXc');
    },
    10000
  );
});
