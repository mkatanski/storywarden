import type { AgentRuntime } from '@storywarden/core/ai';
import type { CharacterRulesLookups } from '@storywarden/characters';
import type { AuditEventEntry } from '@storywarden/audit';
import type { PlayMode } from '@storywarden/campaigns';
import type { AppPaths } from '../api/app-paths.types';
import type { SessionHandle } from '../api/handles.types';
import type { Narration } from '../api/views.types';

export type OpeningKind = 'new_session' | 'resume';

/** What `LiveSessions.open` returns: the session handle plus what the facade and tests use. */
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
 * The campaign's pinned module is loaded from `systemsRoot`: here through the registry of the
 * application context (the facade's, or the one `createLiveSession` creates on `systemsRoot`), and
 * in the MCP server process, which the GM's runtime launches from `mcpServerEntry`.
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
   * Replaces the character rules lookups that the pinned modules' advancement providers serve, in
   * the application context the session creates; specs pass their own.
   */
  characterRulesLookups?: CharacterRulesLookups;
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
