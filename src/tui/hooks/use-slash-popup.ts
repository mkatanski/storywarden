import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { useInput } from 'ink';
import type { CommandSuggestion } from '../../app/command-catalog.js';
import { filterCommands } from '../components/suggestion-popup.js';

export type SlashPopup = {
  filter: string;
  popupMatches: CommandSuggestion[];
  showPopup: boolean;
  popupIndex: number;
  setPopupIndex: Dispatch<SetStateAction<number>>;
  setPopupDismissed: Dispatch<SetStateAction<boolean>>;
};

/**
 * The slash-command suggestion popup: open while a single-line input starts with `/` and matches a
 * command, until Esc dismisses it for the rest of that slash prefix.
 */
export function useSlashPopup(input: string, commands: CommandSuggestion[]): SlashPopup {
  const [popupIndex, setPopupIndex] = useState(0);
  const [popupDismissed, setPopupDismissed] = useState(false);
  const slashActive = input.trimStart().startsWith('/') && !input.includes('\n');
  const filter = slashActive ? input.trimStart().slice(1) : '';
  const popupMatches = slashActive ? filterCommands(commands, filter) : [];

  useEffect(() => {
    if (!slashActive) setPopupDismissed(false);
  }, [slashActive]);

  const showPopup = slashActive && !popupDismissed && popupMatches.length > 0;

  return { filter, popupMatches, showPopup, popupIndex, setPopupIndex, setPopupDismissed };
}

type PopupKeyActions = {
  setInput: (value: string) => void;
  handleSubmit: (text: string) => Promise<void>;
};

/**
 * Arrow keys move through the popup, Tab completes the selected command into the input, Enter
 * submits it, and Esc dismisses the popup.
 */
export function usePopupKeys(
  { popupMatches, showPopup, popupIndex, setPopupIndex, setPopupDismissed }: SlashPopup,
  { setInput, handleSubmit }: PopupKeyActions
): void {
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
}
