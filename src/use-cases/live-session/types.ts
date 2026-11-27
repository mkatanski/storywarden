import type { AgentRuntime } from '#infra/ai/runtime.js';
import type {
  AdvancementDerivedStateProviderRegistry,
  OwnedRuntimeCollectionsLookup
} from '#domains/actors/index.js';
import type { AuditEventEntry } from '#domains/audit/index.js';
import type { PlayMode } from '#domains/campaign/index.js';
import type { SessionHandle } from '../api/handles.js';
import type { Narration } from '../api/views.js';

export type OpeningKind = 'new_session' | 'resume';

/** What `openLiveSession` returns: the session handle plus what the facade and tests use. */
export type LiveSession = SessionHandle & {
  readonly dataFile: string;
  readonly model: string;
  runOpening(kind: OpeningKind): Promise<Narration>;
  listEvents(limit?: number): AuditEventEntry[];
};

/** What `createLiveSession` returns: a live session on its own app scope, closed by `close()`. */
export type StandaloneLiveSession = LiveSession & {
  close(): void;
};

export type LiveSessionOptions = {
  campaignId?: string;
  campaignName?: string;
  dataDir?: string;
  /**
   * The folder of installed system modules the campaign's pinned module is loaded from, here and
   * in the MCP server process; defaults to the bundled `systems/` folder. Only `createLiveSession`
   * callers set it: `openStorywarden` does not forward it, and lists and loads modules from the
   * bundled folder only.
   */
  systemsRoot?: string;
  generateCharacterSuggestion?: (input: { seedPrompt: string }) => Promise<{
    narrative?: Record<string, unknown>;
    stepPrompt?: string;
    suggestedStepId?: string;
  }>;
  /**
   * The registry the session's module is validated against and its advancement provider is
   * resolved in; defaults to the built-in providers. It applies only in this process: the MCP
   * server process the GM reaches the tools through always uses the built-in registry, so a custom
   * registry here only fits a runtime that takes the tools in process.
   */
  advancementProviders?: AdvancementDerivedStateProviderRegistry;
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
  playMode?: PlayMode;
  /** The runtime the GM and the draft agent run on; defaults to the configured provider. */
  agentRuntime?: AgentRuntime;
  sessionId?: string;
  sessionTitle?: string;
};

export type RuntimeTurnMetadata = { turnId: string; policyVersionId: number };

/** Mutable state shared by the GM turn, the tool event metadata, and the character commands. */
export type LiveSessionState = {
  /** Set while a GM turn runs, so tool events carry that turn's metadata. */
  activeRuntimeTurnMetadata: RuntimeTurnMetadata | null;
};
