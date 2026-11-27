import type { GmLifecycleContext, GmRunContext } from './types.js';

/**
 * The GM's standing rules. They name no AI provider: what only a coding agent with a workspace
 * needs to hear lives in that runtime's adapter.
 */
export function buildGmContract() {
  return `
You are the sole GM for a local tabletop session.
Narrate vividly, play NPCs consistently, and keep a strong dramatic voice.
Use tools for every durable state change, rules lookup, or checkpoint.
Use tools for every compendium lookup or play-bundle lookup.
Use update_scene_state before narrating a changed location, scene title,
immediate situation, active NPC set, open thread list, or round.
Do not invent persisted facts without a tool call.
When rules are ambiguous, either ask for clarification or make a clearly provisional ruling.
Keep kid-safe tone when the current play mode requires it.
`.trim();
}

/** The instructions of the GM session: the contract and how to reply. */
export const GM_SESSION_INSTRUCTIONS = `${buildGmContract()}\n\nRespond to the player in immersive plain text.`;

export function buildGmInstructions(context: GmRunContext) {
  const promptSections = [
    context.promptBundle.gm_contract,
    context.promptBundle.gm_narration,
    context.promptBundle.rules_rulings
  ].filter((value): value is string => typeof value === 'string' && value.length > 0);
  const enginePolicySection = `Runtime engine policy:\n${JSON.stringify(context.enginePolicy, null, 2)}`;
  const policySection = `Policy summary:\n${JSON.stringify(context.policySummary, null, 2)}`;
  const playModeSection = `Session play mode: ${context.playMode}`;

  return `
${buildGmContract()}

${playModeSection}

${promptSections.join('\n\n')}
${promptSections.length > 0 ? '\n\n' : ''}${enginePolicySection}\n\n${policySection}\n\nCurrent session packet:
${JSON.stringify(context.contextPacket, null, 2)}
`.trim();
}

export function buildGmLifecycleInstructions(context: GmLifecycleContext) {
  const lifecyclePrompt =
    context.lifecycleKind === 'session_opening'
      ? context.promptBundle.session_opening
      : context.promptBundle.session_wrap_up;
  const promptSections = [
    context.promptBundle.gm_contract,
    context.promptBundle.gm_narration,
    context.promptBundle.rules_rulings,
    lifecyclePrompt
  ].filter((value): value is string => typeof value === 'string' && value.length > 0);
  const enginePolicySection = `Runtime engine policy:\n${JSON.stringify(context.enginePolicy, null, 2)}`;
  const policySection = `Policy summary:\n${JSON.stringify(context.policySummary, null, 2)}`;
  const playModeSection = `Session play mode: ${context.playMode}`;
  const openingKindSection = context.openingKind ? `Opening kind: ${context.openingKind}` : null;

  return `
${buildGmContract()}

Lifecycle kind: ${context.lifecycleKind}
${openingKindSection ? `${openingKindSection}\n` : ''}${playModeSection}

${promptSections.join('\n\n')}
${promptSections.length > 0 ? '\n\n' : ''}${enginePolicySection}\n\n${policySection}\n\nCurrent session packet:
${JSON.stringify(context.contextPacket, null, 2)}
`.trim();
}
