import type { AgentRuntime } from '@storywarden/core/ai';
import type {
  AdvancementDerivedStateProviderRegistry,
  OwnedRuntimeCollectionsLookup
} from '@storywarden/characters';
import type { AuditEventEntry } from '@storywarden/audit';
import type { PlayMode } from '@storywarden/campaigns';
import type { AppPaths } from '../api/app-paths.types';
import type { SessionHandle } from '../api/handles.types';
import type { Narration } from '../api/views.types';

export type OpeningKind = 'new_session' | 'resume';

/** What `openLiveSession` returns: the session handle plus what the facade and tests use. */
export type LiveSession = SessionHandle & {
  readonly dataFile: string;
  readonly model: string;
  runOpening(kind: OpeningKind): Promise<Narration>;
  listEvents(limit?: number): AuditEventEntry[];
};

/**
 * What `createLiveSession` returns: a live session in an application context of its own, which
 * `close()` closes; closing twice is safe.
 */
export type StandaloneLiveSession = LiveSession & {
  close(): Promise<void>;
};

/**
 * The campaign's pinned module is loaded from `systemsRoot`, here and in the MCP server process,
 * and the GM's runtime launches the MCP server from `mcpServerEntry`.
 */
export type LiveSessionOptions = AppPaths & {
  campaignId?: string;
  campaignName?: string;
  dataDir?: string;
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
