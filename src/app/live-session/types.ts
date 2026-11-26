import type { CharacterCreationDraft } from '../../characters/creation-types.js';
import type { AppConfig, PlayMode } from '../../core/types.js';
import type { GmLifecycleContext, GmRunContext, GmRuntime } from '../../gm/types.js';
import type { OwnedRuntimeCollectionsLookup } from '../../runtime/index.js';
import type { ToolRegistry } from '../../tools/registry.js';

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
  activeCharacterDraft: CharacterCreationDraft | null;
};

/** Handles one live-session slash command; receives the arguments after the command name. */
export type LiveCommandHandler = (
  args: string[]
) => SessionInputResult | Promise<SessionInputResult>;

/** Handles one transcript slash command; also receives the transcript up to this input. */
export type TranscriptCommandHandler = (args: string[], transcript: string[]) => SessionInputResult;
