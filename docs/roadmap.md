# Roadmap

## Where The Project Is

The platform is complete on `main`: the platform-readiness epics, the 5e
platform and runtime work, and the code architecture (an Nx workspace of NestJS
apps and bounded-context libraries, with CQRS in every context and Drizzle on
SQLite).

The first real 5e system module exists as a focused, SRD-backed slice:

- `systems/srd5e-basic/1.0.0/`: Fighter and Cleric at levels 1-3, a bounded set
  of species and backgrounds, starter equipment, selected spells, starter
  monsters, runtime mechanics definitions and authoring-only proof examples

It is not a complete 5e game. `docs/current-state.md` lists what it covers and
what it leaves out.

## Completed Platform And Runtime Work

- the platform-readiness epics (`docs/history/platform-readiness-epics.md`)
- `Platform capability model`
- `Rules and compendium foundation`
- `Derived values and progression`
- `Inventory, powers, and creatures runtime support`
- `First srd5e-basic module slice`

## Next Major Goal

Prove the `srd5e-basic` slice in live play through the GM runtime, then grow its
content.

## Platform Direction

In parallel with the slice, the platform moves towards two ways to play on one
engine (README, "Status And Direction"). In order:

1. Claude and OpenAI API runtimes for the TUI's GM, the GM turn and the session
   opening and wrap-up as operations an external GM can drive, campaign drafts
   as a brief and a submission, one user-level data directory, and a spike on
   packaging the MCP server as a Claude Desktop extension. These run in
   parallel.
2. Done: the Codex runtime is removed. GM tools run in the TUI process, and the
   turn context file is gone.
3. Done: the MCP server has a host mode, one long-lived server that lists,
   creates and opens campaigns and sessions itself.
4. Done: MCP tools let the client's model play a whole session as GM (the
   opening, turns, wrap-up and campaign drafts, with the GM's instructions in the
   tool results), and expose the owner commands (audit, turn explanations,
   policy, character YAML).
5. Built: the MCP server ships as a one-click Claude Desktop extension
   (`npx nx run @storywarden/mcp-server:pack-extension`), with a player guide,
   `docs/playing-in-claude-desktop.md`. `docs/claude-desktop-extension.md`
   records what the spike found and what this step built. Still open: the
   owner's manual proof in Claude Desktop (`docs/current-state.md`), and a
   public release, once the extension carries the license notices of the
   third-party packages its server bundle includes.

## Immediate Next Steps

### 1. Validate The Slice End To End

Use:

- `npm run module:check -- srd5e-basic@1.0.0`
- the module's authoring-only `examples/` and its proof checklist
- local end-to-end sessions through the live GM runtime
- live-play proof scenarios with sample characters, encounters, rests and spells

### 2. Record The Gaps

Record each gap the live play finds as a focused follow-up, rather than growing
the slice into a broad 5e implementation in one step.

## After The Slice Is Play-Validated

### 1. Content Expansion

- more monsters
- more spells
- more items
- more classes/species/backgrounds
- more edge-case coverage

### 2. Broader 5e Runtime Semantics

- spellbooks and known-spell classes
- attunement, charges, and containers
- full automated condition modifiers
- richer loot/economy handling

### 3. UX And Audit Polish

- improve command ergonomics
- improve audit readability
- improve character and module authoring workflows

### 4. Docs Refresh

- document the 5e module scope as it grows
- document current limits
- document recommended module-authoring patterns learned from real use

The longer product plan, from rich AI-assisted campaign building to text-first
campaign import, is in `docs/srd-and-campaign-phases-and-epics.md`.

## Deferred

Still deferred unless real usage pressure changes the priority:

- vector retrieval
- hybrid/plugin system module execution: loading code that a module ships at
  runtime
- cloud sync or multi-user clients
- multiple simultaneous storyteller agents

## Potential Future Repo Skills

The repo skills in `.claude/skills/` cover the architecture
(`storywarden-architecture`), NestJS (`nestjs`) and Nx (`nx`). Add another only
when a workflow repeats. Candidates:

- add a new system module
- add a deterministic tool end-to-end
- change a policy field across schema, loader, bootstrap, and tests
- change prompt resolution safely
