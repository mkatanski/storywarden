import type { AppConfig } from '#infra/config/types.js';
import type { PlayMode } from '#domains/campaign/index.js';
import type { GmLifecycleContext, GmRunContext, GmRuntime } from '#gm/types.js';
import type { OwnedRuntimeCollectionsLookup, Storage } from '#composition/index.js';
import type { ToolRegistry } from '#tools/registry.js';
import type { SessionHandle } from '../api/handles.js';
import type { Narration } from '../api/views.js';

/** The text answer of the transitional `handleInput`; removed with it. */
export type SessionInputResult = {
  output: string;
  checkpoint?: { id: string; label: string };
};

export type TurnHelpers = {
  registry: ToolRegistry;
};

export type NarrationRunner = (
  input: string,
  context: GmRunContext,
  helpers: TurnHelpers
) => Promise<string>;

export type LifecycleNarrationRunner = (
  input: string,
  context: GmLifecycleContext,
  helpers: TurnHelpers
) => Promise<string>;

export type OpeningKind = 'new_session' | 'resume';

/** What `createLiveSession` returns: the session handle plus what tests and the shell still use. */
export type LiveSession = SessionHandle & {
  readonly dataFile: string;
  readonly model: string;
  runOpening(kind: OpeningKind): Promise<Narration>;
  listEvents(limit?: number): ReturnType<Storage['eventLog']['listRecent']>;
  /** Transitional: routes slash commands to their text adapters, anything else to a GM turn. */
  handleInput(input: string): Promise<SessionInputResult>;
};

export type LiveSessionOptions = {
  campaignId?: string;
  campaignName?: string;
  dataDir?: string;
  generateCharacterSuggestion?: (input: { seedPrompt: string }) => Promise<{
    narrative?: Record<string, unknown>;
    stepPrompt?: string;
    suggestedStepId?: string;
  }>;
  generateDraft?: (input: { theme: string; playMode: PlayMode }) => Promise<{
    slug: string;
    title: string;
    synopsis: string;
  }>;
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
  playMode?: PlayMode;
  createGmRuntime?: (
    config: AppConfig,
    options: {
      campaignId: string;
      dataDir: string;
      sessionId: string;
      systemModuleId: string;
      systemModuleVersion: string;
    }
  ) => GmRuntime;
  runNarration?: NarrationRunner;
  runLifecycleNarration?: LifecycleNarrationRunner;
  sessionId?: string;
  sessionTitle?: string;
};

export type RuntimeTurnMetadata = { turnId: string; policyVersionId: number };

/** Mutable state shared by the GM turn, the tool event metadata, and the character commands. */
export type LiveSessionState = {
  /** Set while a GM turn runs, so tool events carry that turn's metadata. */
  activeRuntimeTurnMetadata: RuntimeTurnMetadata | null;
};

/** Handles one live-session slash command; receives the arguments after the command name. */
export type LiveCommandHandler = (
  args: string[]
) => SessionInputResult | Promise<SessionInputResult>;
