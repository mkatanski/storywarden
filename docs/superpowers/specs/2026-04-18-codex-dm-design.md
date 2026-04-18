# Codex DM Terminal Design

Date: 2026-04-18
Status: Draft approved in conversation, written for review

## 1. Summary

`codex-dm` is a local terminal application built on the Codex SDK for running AI-driven tabletop sessions and campaigns. The product is designed for solo play first, with support for parent-and-kids play and occasional small-group use. The AI should behave like a strong, immersive dungeon master: narrate vividly, roleplay NPCs consistently, create and run stories, help manage characters, and carry the campaign forward across sessions.

The system should feel like one coherent DM, not a committee of bots. At the same time, it must not quietly corrupt game state. The approved design therefore uses one authoritative GM agent for storytelling and decision-making, backed by deterministic local tools for mechanics, state, rules lookup, and memory persistence.

## 2. Product Goals

### Primary goals

- Deliver a believable, engaging AI DM with strong narration, pacing, and NPC voice.
- Support both live session play and campaign generation in the same local system.
- Persist campaign state and memory outside the model context so sessions can resume reliably.
- Keep mechanics and durable state changes auditable, recoverable, and tool-driven.
- Work fully on a single local machine with local files and a local database.

### User profile

- Primary: solo player
- Secondary: parent + kids play
- Tertiary: occasional friend joining a session

### Quality priorities

- Avoid boring or repetitive DM behavior
- Avoid rules inconsistency and state mistakes

## 3. Non-Goals For V1

- Cloud sync or multi-user remote clients
- Real-time multiplayer networking
- Vector database or semantic retrieval
- Fully system-authored default ruleset
- Multiple active storytelling agents negotiating in parallel

Vector retrieval is explicitly deferred to `v1.1`.

## 4. Core Product Decisions

### Runtime shape

- One authoritative `GM Agent`
- Full autonomous DM behavior during sessions
- System-agnostic engine
- First playable rules source: user-supplied local D&D-compatible packs
- Chat-first terminal UX with slash commands
- Local-only execution and persistence

### Story and mechanics policy

The GM agent is responsible for narration, NPC performance, story pacing, scene framing, and creative campaign generation. It may also use controlled DM-style illusionism for pacing and presentation. However, all durable mechanics and canonical state changes must go through deterministic tools and local persistence. The model does not get to silently mutate source-of-truth state.

### Memory policy

The system uses layered memory:

- ephemeral turn/session context
- durable session recap storage
- structured canon store for promoted facts

Generated material does not become authoritative simply because the model mentioned it. Facts become canonical only through explicit persistence rules.

## 5. Architecture

The system is split into five local parts:

### `gm-runtime`

Owns the Codex SDK session loop, prompt assembly, tool exposure, narration generation, and final DM responses.

### `game-engine`

Owns deterministic mechanics and source-of-truth state transitions. This includes dice, combat state, inventory, clocks, checkpoints, validation, and rules-pack adapters.

### `memory-system`

Owns session recaps, journal search, event logs, canon promotion, and context assembly. In `v1`, this uses structured persistence plus full-text search only.

### `content-studio`

Owns campaign generation workflows, story seeds, NPC creation, location design, quest generation, and prep artifacts saved locally for later play.

### `terminal-shell`

Owns interactive chat, slash commands, rendering, save/load operations, operator controls, and recovery actions.

## 6. Authority Boundaries

The most important architectural rule is the boundary between creative authority and mechanical authority.

### The GM agent may:

- narrate scenes
- play NPCs
- invent draft content
- decide pacing and framing
- decide when to call tools
- select among supported dramatic options exposed by policy

### The GM agent may not:

- directly alter HP, inventory, status, clocks, or canon without tools
- bypass rules-pack lookups when the engine requires one
- silently invent persisted truth

### Deterministic subsystems own:

- state mutation
- rules lookups from local packs
- dice and randomization
- checkpointing and restore
- promotion of durable canon
- validation of malformed or conflicting writes

This keeps one strong DM voice while making state auditable.

## 7. Persistence Model

`v1` should use local SQLite plus local files.

### SQLite is the source of truth for:

- campaigns
- sessions
- scene state
- entities
- character sheets
- quests and threads
- inventory and resources
- clocks and combat state
- canon records
- event log metadata

### Local files are used for:

- user-supplied rules packs
- lore packs
- campaign content bundles
- exported recaps
- generated prep artifacts

### Search strategy in `v1`

- exact/structured retrieval from SQLite
- full-text search for notes, recaps, rules excerpts, and names
- no vector retrieval yet

## 8. Session Context Model

The Codex SDK conversation is treated as disposable soft state. Real memory lives outside it. Each turn, the shell should assemble a bounded `context packet` from local persistence and the immediate play state.

Each turn packet should include:

- system contract and DM behavior rules
- current play mode and safety/tone policy
- active rules excerpts relevant to the present action
- scene packet: location, time, NPCs, threats, open checks, combat state
- party packet: resources, conditions, inventory highlights, sheet summaries
- campaign threads: unresolved hooks, promises, secrets, agendas
- recent dialogue window
- current session recap

This allows long campaigns to continue without over-trusting model memory.

## 9. Turn Loop

The live session loop should work like this:

1. Player enters text or slash command in the terminal.
2. The shell classifies the request and assembles a context packet.
3. The GM agent runs through the Codex SDK with the current packet and tool access.
4. The GM agent calls deterministic tools as needed.
5. The engine validates and persists resulting state mutations.
6. The GM agent returns narration, dialogue, and consequences.
7. The shell writes logs and checkpoints when durable state changed.

The result should feel like a continuous DM performance even though memory is reconstructed from persisted state each turn.

## 10. Tooling Principles

All tools exposed to the GM agent should be narrow, deterministic, and JSON-only. Tools should not attempt to perform narrative interpretation. Each tool should have one concrete responsibility.

### Core `v1` tools

- `roll_dice`
- `lookup_rules`
- `get_scene_state`
- `update_scene_state`
- `get_character_sheet`
- `update_character_sheet`
- `manage_inventory`
- `advance_clock`
- `create_entity`
- `update_entity`
- `search_journal`
- `write_session_note`
- `promote_to_canon`
- `list_open_threads`
- `save_checkpoint`
- `load_checkpoint`

### Controlled discretion

The design should include a narrow policy tool such as `apply_dm_discretion` to support approved illusionism without collapsing determinism. It should be logged and limited to explicit reasons, for example:

- conceal unrevealed difficulty or hidden information
- soften encounter pacing
- choose among equivalent consequences
- defer an irreversible failure once
- preserve kid-safe tone boundaries

This tool is a policy gate, not a blank check.

## 11. Memory Layers

The system should distinguish clearly between temporary context and authoritative truth.

### Ephemeral memory

Short-lived turn and scene context used to keep the DM coherent inside the active session.

### Session memory

Durable notes and recaps produced during or after a session. This layer is used to reconstruct future context and recover continuity.

### Canon memory

Structured records that become authoritative for the campaign. Promotion into canon should be explicit and auditable.

This prevents casual improvisation from automatically becoming permanent lore.

## 12. Campaign Generation

The same system should support campaign and adventure creation, not only live play. `content-studio` should allow the GM agent to generate:

- campaign arcs
- adventures
- quests
- NPCs
- locations
- factions
- rumors
- secrets
- encounter drafts
- kid-friendly variants of tone and stakes

Generated material should be saved locally as reusable artifacts and then promoted into canon selectively.

## 13. UX Model

The interface should be chat-first in the terminal, with slash commands for explicit control and recovery.

Representative commands:

- `/sheet`
- `/party`
- `/rules`
- `/roll`
- `/recap`
- `/promote`
- `/retcon`
- `/undo-turn`
- `/checkpoint`
- `/load`

Natural language remains the main interaction mode during play. Commands provide precise control where ambiguity would be risky.

## 14. Failure Handling And Recovery

The system should be designed for visible failure, not hidden failure.

### Required safeguards

- transactional state writes
- checkpoint before major transitions
- undo/restore support
- provisional rulings when ambiguity exists
- audit log for tool calls and durable writes
- explicit confidence/state layer tagging for generated facts

If a tool fails or a rule is ambiguous, the system should not silently fabricate a durable resolution. It should either ask for clarification, produce a provisional ruling, or continue narration without committing invalid state.

## 15. Safety And Play Modes

Because one major audience is parent-and-kids play, the design should support local mode switches or policy presets that affect content boundaries, descriptive intensity, and tone. These should constrain narration and discretion policy without forking the core runtime architecture.

## 16. Testing Strategy

`v1` should be validated as a game runtime, not only as a chat interface.

### Engine tests

Deterministic unit tests for dice, clocks, inventory, checkpoints, rules-pack loading, and state mutation.

### Tool contract tests

Schema-level validation for every tool request and response, including malformed input rejection and idempotency where applicable.

### Golden session tests

Scripted session transcripts used to verify:

- continuity across long sessions
- recap quality
- stable state after repeated turns
- checkpoint/restore behavior
- controlled use of DM discretion

## 17. V1 Scope

`v1` includes:

- local terminal app
- Codex SDK-based GM runtime
- one authoritative storyteller agent
- deterministic mechanics and persistence layer
- local rules and lore packs
- layered memory without vectors
- campaign generation and live session play
- chat-first UX with slash commands
- checkpoints, audit logging, and undo/recovery

`v1` does not include:

- vector search
- cloud sync
- shared network clients
- multi-agent narrative authority

## 18. V1.1 Direction

`v1.1` may add local semantic retrieval on top of the existing persistence model. If added, vectors should be a retrieval layer only, never the source of truth. Canon should remain in structured local storage.

## 19. Open Implementation Direction

The design intentionally leaves some implementation choices open for the next planning step:

- language/runtime choice for the terminal app
- exact Codex SDK integration pattern
- schema design for campaigns, sessions, and entities
- rules-pack file format and adapter contract
- transcript compaction and recap strategy
- command surface details

These are planning questions, not design blockers.
