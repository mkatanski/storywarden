import type { DefinedTool } from './define-tool.js';
import { recordNarrativeInfluenceTool } from './narrative/influence.js';
import { registerNarrativeRefTool } from './narrative/refs.js';
import {
  advanceNarrativeThreadTool,
  listNarrativeStateTool,
  promoteNarrativeStateTool,
  recordNarrativeConsequenceTool,
  resolveNarrativeStateTool,
  upsertRelationshipStateTool
} from './narrative/state.js';

/** The narrative tools, in registration order. Each group lives in `./narrative/`. */
export const narrativeTools: readonly DefinedTool[] = [
  registerNarrativeRefTool,
  upsertRelationshipStateTool,
  recordNarrativeConsequenceTool,
  advanceNarrativeThreadTool,
  promoteNarrativeStateTool,
  resolveNarrativeStateTool,
  listNarrativeStateTool,
  recordNarrativeInfluenceTool
];
