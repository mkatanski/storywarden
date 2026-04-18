# Codex Runtime Notes

## Purpose

This document clarifies what `codex-dm` gets from the Codex SDK runtime and what it does not.

It exists to prevent future sessions from overstating prompt control in `codex_subscription` mode.

## Important Distinction

`codex_subscription` does not mean "a clean, neutral, general-purpose model wrapper."

It means:

- the app is using the Codex SDK
- the SDK is running the Codex agent
- the app overlays that agent with strong tabletop-specific instructions and tool constraints

## What Is True Today

The current GM runtime does all of the following:

- injects a GM contract that explicitly says the model is not acting as a coding assistant
- injects per-turn GM instructions, policy summary, prompt fragments, and the current context packet
- writes a runtime `AGENTS.md` file into the Codex workspace
- disables network access
- uses a read-only sandbox
- tells Codex to use the local MCP tools instead of shell/file exploration

Relevant files:

- `src/gm/instructions.ts`
- `src/gm/codex-gm.ts`

This is enough to make the runtime behave much more like a GM than a coding assistant in practice.

## What Is Not Guaranteed

The current runtime does **not** prove that the underlying Codex agent has no residual coding bias.

OpenAI's Codex SDK is documented as embedding the same Codex agent used by Codex clients, and OpenAI has described that agent as including a tuned prompt, tool definitions, and agent loop for coding workflows.

So the safe claim is:

- `codex_subscription` = constrained Codex agent

Not:

- `codex_subscription` = fully clean non-coding base prompt

## Practical Conclusion

For `codex-dm` today:

- Codex can be strongly steered into GM behavior
- Codex can be prevented from acting like a normal repo-editing assistant during play
- Codex should still be treated as a coding-oriented agent runtime under the hood

If a future milestone requires a truly clean storyteller runtime with minimal coding-agent bias, that should be implemented as a separate provider path rather than assumed from the existing Codex SDK path.

## Recommended Language

When describing the current system, prefer:

- "subscription-backed Codex runtime with GM-specific constraints"

Avoid saying:

- "clean raw model"
- "fully replaced system prompt"
- "no coding prompt remains"

## Related Docs

- `docs/billing-and-auth.md`
- `docs/architecture/invariants.md`
- `docs/current-state.md`
