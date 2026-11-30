import type { AgentRuntime } from '@storywarden/core/ai';
import type { CharacterRulesLookups } from '@storywarden/characters';
import type { AuditEventEntry } from '@storywarden/audit';
import type { PlayMode } from '@storywarden/campaigns';
import type { AppPaths } from '../api/app-paths.types';
import type { SessionHandle } from '../api/handles.types';
import type { Narration } from '../api/views.types';
import type { OpeningKind } from '../../domain/lifecycle-step';

export type { OpeningKind };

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
 * What `createLiveSession` takes: the app's paths, which configure the application context it
 * creates (its registry loads the campaign's pinned module from `systemsRoot`), and the session to
 * open.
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
  /**
   * The play mode of a campaign the session creates; an existing campaign plays in its own, which
   * the GM and the draft agent read.
   */
  playMode?: PlayMode;
  /**
   * The runtime the GM and the draft agent run on, in the application context the session creates;
   * specs pass a scripted one, and without it every run rejects (`UnconfiguredAgentRuntime`).
   */
  agentRuntime?: AgentRuntime;
  sessionId?: string;
  sessionTitle?: string;
};
