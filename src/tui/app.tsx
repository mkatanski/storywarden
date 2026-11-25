import { useEffect, useRef, useState } from 'react';
import { Box, useApp, useInput } from 'ink';
import { Header } from './components/header.js';
import { Scrollback } from './components/scrollback.js';
import { SuggestionPopup, filterCommands } from './components/suggestion-popup.js';
import { InputBox } from './components/input-box.js';
import { Footer } from './components/footer.js';
import { useMessages } from './hooks/use-messages.js';
import { useMouse } from './hooks/use-mouse.js';
import { useSelection, type Selection } from './hooks/use-selection.js';
import { useSubmit } from './hooks/use-submit.js';
import { extractSelection } from './mouse/extract-selection.js';
import { buildOsc52 } from './mouse/osc52.js';
import { THINKING_LABEL } from './text.js';
import { buildDebugChatSamples } from './debug-samples.js';
import type { CliShell } from '../app/shell.js';
import { terminalSize } from './terminal-size.js';

type Props = {
  shell: Pick<
    CliShell,
    'getWelcomeMessage' | 'getState' | 'getAvailableCommands' | 'handleInput' | 'dispose'
  >;
};

const STICKY_BOTTOM = -1;
const LABEL_WIDTH = 6;

export function App({ shell }: Props) {
  const { exit } = useApp();
  const [messages, dispatch] = useMessages();
  const { submit, pending } = useSubmit(shell, dispatch);
  const [input, setInput] = useState('');
  const [popupIndex, setPopupIndex] = useState(0);
  const [popupDismissed, setPopupDismissed] = useState(false);
  const [scrollOffset, setScrollOffset] = useState<number>(STICKY_BOTTOM);
  const [selectionState, selectionDispatch] = useSelection();
  const scrollbackLinesRef = useRef<{
    lines: string[];
    firstVisibleBufferLine: number;
  }>({
    lines: [],
    firstVisibleBufferLine: 0
  });
  const selectionSnapshotRef = useRef<Selection | null>(selectionState.selection);
  useEffect(() => {
    selectionSnapshotRef.current = selectionState.selection;
  }, [selectionState.selection]);

  useEffect(() => {
    if (!process.stdin.isTTY) return;
    const out = process.stdout;
    out.write('\u001b[?1002h\u001b[?1006h');
    return () => {
      out.write('\u001b[?1006l\u001b[?1002l');
    };
  }, []);

  useEffect(() => {
    dispatch({
      type: 'append',
      message: {
        id: crypto.randomUUID(),
        role: 'system',
        text: shell.getWelcomeMessage()
      }
    });
  }, [dispatch, shell]);

  const state = shell.getState();
  const allCommands = shell.getAvailableCommands();
  const slashActive = input.trimStart().startsWith('/') && !input.includes('\n');
  const filter = slashActive ? input.trimStart().slice(1) : '';
  const popupMatches = slashActive ? filterCommands(allCommands, filter) : [];

  useEffect(() => {
    if (!slashActive) setPopupDismissed(false);
  }, [slashActive]);

  const showPopup = slashActive && !popupDismissed && popupMatches.length > 0;

  const totalRows = terminalSize().rows ?? 24;
  const totalCols = terminalSize().columns ?? 80;
  const HEADER_ROWS = 2;
  const FOOTER_ROWS = 1;
  const inputContentRows = Math.min(8, Math.max(1, input.split('\n').length));
  const INPUT_ROWS = inputContentRows + 2;
  const popupRows = showPopup ? Math.min(8, popupMatches.length) + 2 : 0;
  const viewportHeight = Math.max(
    3,
    totalRows - HEADER_ROWS - FOOTER_ROWS - INPUT_ROWS - popupRows
  );

  const Y_TOP = HEADER_ROWS;
  const Y_BOTTOM = Y_TOP + viewportHeight;

  function getMaxScrollOffset(): number {
    return Math.max(0, scrollbackLinesRef.current.lines.length - viewportHeight);
  }

  function scrollUp(step: number): void {
    setScrollOffset((cur) => {
      const maxOffset = getMaxScrollOffset();
      if (maxOffset === 0) return STICKY_BOTTOM;
      const base = cur === STICKY_BOTTOM ? maxOffset : Math.min(cur, maxOffset);
      return Math.max(0, base - step);
    });
  }

  function scrollDown(step: number): void {
    setScrollOffset((cur) => {
      if (cur === STICKY_BOTTOM) return STICKY_BOTTOM;
      const maxOffset = getMaxScrollOffset();
      const next = cur + step;
      return next >= maxOffset ? STICKY_BOTTOM : next;
    });
  }

  function toBufferCoord(x: number, y: number): { line: number; col: number } | null {
    if (y < Y_TOP || y >= Y_BOTTOM) return null;
    const terminalRow = y - Y_TOP;
    const bufferLine = scrollbackLinesRef.current.firstVisibleBufferLine + terminalRow;
    const col = Math.max(0, x - LABEL_WIDTH);
    return { line: bufferLine, col };
  }

  useMouse((event) => {
    if (event.kind === 'wheel-up') {
      scrollUp(Math.max(1, Math.floor(viewportHeight / 4)));
      return;
    }
    if (event.kind === 'wheel-down') {
      scrollDown(Math.max(1, Math.floor(viewportHeight / 4)));
      return;
    }
    if (event.kind === 'press' && event.button === 'left') {
      const coord = toBufferCoord(event.x, event.y);
      if (coord) {
        selectionSnapshotRef.current = {
          anchor: { line: coord.line, col: coord.col },
          focus: { line: coord.line, col: coord.col },
          active: true
        };
        selectionDispatch({ type: 'press', line: coord.line, col: coord.col });
      }
      return;
    }
    if (event.kind === 'drag' && event.button === 'left') {
      const current = selectionSnapshotRef.current;
      if (!current) return;
      const coord = toBufferCoord(event.x, event.y);
      if (coord) {
        selectionSnapshotRef.current = {
          ...current,
          focus: { line: coord.line, col: coord.col },
          active: true
        };
        selectionDispatch({ type: 'drag', line: coord.line, col: coord.col });
      }
      return;
    }
    if (event.kind === 'release') {
      const current = selectionSnapshotRef.current;
      if (current && current.active) {
        const text = extractSelection(
          scrollbackLinesRef.current.lines,
          current.anchor,
          current.focus
        );
        if (text.length > 0) {
          process.stdout.write(buildOsc52(text));
          selectionDispatch({ type: 'copied', count: text.length });
          selectionSnapshotRef.current = null;
        } else {
          selectionDispatch({ type: 'clear' });
          selectionSnapshotRef.current = null;
        }
      }
      return;
    }
  });

  useEffect(() => {
    if (selectionState.copiedCharCount === null) return;
    const id = setTimeout(() => {
      selectionDispatch({ type: 'clear' });
    }, 1500);
    return () => {
      clearTimeout(id);
    };
  }, [selectionState.copiedCharCount]);

  useEffect(() => {
    selectionDispatch({ type: 'clear' });
  }, [messages.length]);

  useEffect(() => {
    if (showPopup) {
      selectionDispatch({ type: 'clear' });
      selectionSnapshotRef.current = null;
    }
  }, [showPopup]);

  useEffect(() => {
    selectionDispatch({ type: 'clear' });
    selectionSnapshotRef.current = null;
  }, [totalRows, totalCols]);

  const effectiveOffset = scrollOffset === STICKY_BOTTOM ? Number.MAX_SAFE_INTEGER : scrollOffset;

  useInput((_, key) => {
    if (showPopup) return;
    if (key.pageUp) {
      selectionDispatch({ type: 'clear' });
      scrollUp(Math.max(1, Math.floor(viewportHeight / 2)));
      return;
    }
    if (key.pageDown) {
      selectionDispatch({ type: 'clear' });
      scrollDown(Math.max(1, Math.floor(viewportHeight / 2)));
      return;
    }
    if (key.ctrl && (key.home || key.upArrow)) {
      selectionDispatch({ type: 'clear' });
      setScrollOffset(0);
      return;
    }
    if (key.ctrl && (key.end || key.downArrow)) {
      selectionDispatch({ type: 'clear' });
      setScrollOffset(STICKY_BOTTOM);
      return;
    }
  });

  useInput(
    (_, key) => {
      if (!showPopup) return;
      if (key.upArrow) {
        setPopupIndex((i) => (i - 1 + popupMatches.length) % popupMatches.length);
        return;
      }
      if (key.downArrow) {
        setPopupIndex((i) => (i + 1) % popupMatches.length);
        return;
      }
      if (key.tab) {
        const picked = popupMatches.at(popupIndex) ?? popupMatches.at(0);
        if (picked) {
          setInput(`/${picked.name} `);
          setPopupIndex(0);
          setPopupDismissed(false);
        }
        return;
      }
      if (key.return && !key.shift && !key.meta) {
        const picked = popupMatches.at(popupIndex) ?? popupMatches.at(0);
        if (picked) {
          setPopupIndex(0);
          setPopupDismissed(false);
          void handleSubmit(`/${picked.name}`);
        }
        return;
      }
      if (key.escape) {
        setPopupDismissed(true);
        setPopupIndex(0);
        return;
      }
    },
    { isActive: showPopup }
  );

  const handleSubmit = async (text: string) => {
    selectionDispatch({ type: 'clear' });
    const line = text.trim();
    if (line === '') return;
    if (line === '/quit') {
      selectionDispatch({ type: 'clear' });
      selectionSnapshotRef.current = null;
      setInput('');
      exit();
      return;
    }
    if (line === '/debug-chat') {
      setInput('');
      setPopupDismissed(false);
      setScrollOffset(STICKY_BOTTOM);
      for (const message of buildDebugChatSamples()) {
        dispatch({ type: 'append', message });
      }
      return;
    }
    setInput('');
    setPopupDismissed(false);
    setScrollOffset(STICKY_BOTTOM);
    await submit(line);
  };

  return (
    <Box flexDirection="column" height={totalRows}>
      <Header state={state} />
      <Box flexGrow={1} flexDirection="column" overflow="hidden">
        <Scrollback
          messages={messages}
          pending={pending ? THINKING_LABEL : null}
          scrollOffset={effectiveOffset}
          viewportHeight={viewportHeight}
          viewportWidth={totalCols}
          selection={selectionState.selection}
          onLinesComputed={(lines, firstVisibleBufferLine) => {
            scrollbackLinesRef.current = { lines, firstVisibleBufferLine };
          }}
        />
      </Box>
      {showPopup && (
        <SuggestionPopup commands={allCommands} filter={filter} selectedIndex={popupIndex} />
      )}
      <InputBox
        value={input}
        onChange={setInput}
        onSubmit={(text) => {
          void handleSubmit(text);
        }}
        disabled={pending}
        suppressSubmit={showPopup}
      />
      <Footer
        pending={pending}
        status={
          selectionState.copiedCharCount !== null
            ? `Copied ${selectionState.copiedCharCount} char${
                selectionState.copiedCharCount === 1 ? '' : 's'
              }`
            : null
        }
      />
    </Box>
  );
}
