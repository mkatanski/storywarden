import { useReducer } from 'react';
import type { SelectionAnchor } from '../mouse/extract-selection.js';

export type { SelectionAnchor } from '../mouse/extract-selection.js';

export type Selection = {
  anchor: SelectionAnchor;
  focus: SelectionAnchor;
  active: boolean;
};

export type SelectionState = {
  selection: Selection | null;
  copiedCharCount: number | null;
};

export type SelectionAction =
  | { type: 'press'; line: number; col: number }
  | { type: 'drag'; line: number; col: number }
  | { type: 'release' }
  | { type: 'copied'; count: number }
  | { type: 'clear' };

export function selectionReducer(state: SelectionState, action: SelectionAction): SelectionState {
  switch (action.type) {
    case 'press':
      return {
        ...state,
        selection: {
          anchor: { line: action.line, col: action.col },
          focus: { line: action.line, col: action.col },
          active: true
        }
      };
    case 'drag': {
      if (!state.selection) return state;
      return {
        ...state,
        selection: {
          ...state.selection,
          focus: { line: action.line, col: action.col },
          active: true
        }
      };
    }
    case 'release': {
      if (!state.selection) return state;
      return {
        ...state,
        selection: { ...state.selection, active: false }
      };
    }
    case 'copied':
      return { selection: null, copiedCharCount: action.count };
    case 'clear':
      return { selection: null, copiedCharCount: null };
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

export function useSelection() {
  return useReducer(selectionReducer, {
    selection: null,
    copiedCharCount: null
  });
}
