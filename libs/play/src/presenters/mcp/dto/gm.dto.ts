import * as z from 'zod';
import { nonEmptyStringInputSchema } from '@storywarden/core/mcp';

/**
 * The state of the session a GM narrates from (`ContextPacket`): the rules sections that match,
 * the scene, the combat and time state (`cadence`), the narrative state, the party, the recap, the
 * recent dialogue and the policy. The engine builds it, so it is declared loosely: its schema
 * would add kilobytes to every `tools/list` reply and check nothing a model sends.
 */
export const contextPacketSchema = z.record(z.string(), z.unknown());

/**
 * The brief of the session's opening or wrap-up: what to narrate, the instructions to narrate it
 * under (the standing instructions with the module's prompt for the step), the state of the
 * session, and the locale when the policy names one.
 */
export const lifecycleBriefSchema = z.object({
  request: z.string().min(1),
  instructions: z.string().min(1),
  contextPacket: contextPacketSchema,
  locale: z.string().nullable()
});

/** The GM's narration of a step, which the engine logs as the GM's response. */
export const narrationInputSchema = z.object({
  narration: nonEmptyStringInputSchema
});

/** Why the GM could not narrate a step of the session's opening or wrap-up. */
export const failStepInputSchema = z.object({
  reason: nonEmptyStringInputSchema
});
