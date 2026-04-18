import { z } from 'zod';

export const playModeSchema = z.enum(['solo', 'kids', 'mixed']);
export const appProviderSchema = z.enum(['codex_subscription', 'openai_api']);
export const modelReasoningEffortSchema = z.enum([
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh'
]);

export const appConfigSchema = z.object({
  provider: appProviderSchema,
  openAiApiKey: z.string().min(1).optional(),
  model: z.string().min(1),
  modelReasoningEffort: modelReasoningEffortSchema,
  dataDir: z.string().min(1)
});

export type PlayMode = z.infer<typeof playModeSchema>;
export type AppProvider = z.infer<typeof appProviderSchema>;
export type AppConfig = z.infer<typeof appConfigSchema>;
export type ModelReasoningEffort = z.infer<typeof modelReasoningEffortSchema>;

export type SceneState = {
  locationId: string;
  title: string;
  summary: string;
  activeNpcIds: string[];
  openThreads: string[];
  round: number;
};

export type CharacterSummary = {
  id: string;
  kind: string;
  displayName: string;
  summary: string[];
  sourceLibraryId?: string;
};
