import * as z from 'zod';
import { playModeSchema } from '@storywarden/campaigns';

/** A campaign as the host tools show it: its id, name, pinned system module and play mode. */
export const campaignInfoSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  systemModuleId: z.string().min(1),
  systemModuleVersion: z.string().min(1),
  playMode: playModeSchema
});

/** The session a connection has open. */
export const sessionInfoSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1)
});

/**
 * Where a character draft stands: the step it waits at, with its prompt and the options an answer
 * names by id (none at a step that takes a freeform value), or no step once complete.
 */
export const characterDraftSchema = z.object({
  draftId: z.string().min(1),
  currentStepId: z.string().nullable(),
  nextPrompt: z.string().nullable(),
  options: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) }))
});
