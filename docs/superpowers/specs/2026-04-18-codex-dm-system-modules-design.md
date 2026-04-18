# Codex DM System Modules Design

Date: 2026-04-18
Status: Draft approved in conversation, written for review

## 1. Summary

This spec defines how `codex-dm` should support multiple tabletop game systems without turning the application core into a D&D-specific engine. The approved direction is a `data-first, declarative system module` architecture: the core runtime stays generic, while each game system is described by versioned local assets and prompt files.

Each campaign is permanently bound to one exact system module version. The app may host many campaigns using different systems, but a campaign does not switch systems midstream. Prompt content should also live outside TypeScript so campaigns can change DM voice, locale, and narration style without code changes. This is especially important for cases such as “run this campaign in Polish” or “use a warmer, kid-friendly DM voice for this table.”

The resulting architecture has three separate layers:

- `core runtime`: persistence, validation, prompt resolution, deterministic execution, Codex orchestration
- `system module`: rules, schemas, actions, resources, effects, progression, templates, locale prompt defaults
- `campaign`: pinned system version, locale, prompt override fragments, versioned DM policy, canon and history

## 2. Goals

### Primary goals

- Keep the runtime system-agnostic so D&D is only the first module, not the architecture.
- Store rules and prompts as editable files on disk, not hidden in code.
- Support locale-aware prompt resolution, including Polish, per campaign.
- Separate objective mechanics from DM judgment policy.
- Make hidden mechanics auditable later without exposing them during play.
- Preserve a clear upgrade path to `hybrid` or `full plugin` modules in a later version.

### Non-goals for this spec

- Implementing the first D&D module
- Designing the final D&D data schema in full detail
- Building a registry or installer
- Allowing arbitrary third-party module code to execute in `v1`

## 3. Core Decisions

### Campaign binding

- One campaign is bound to exactly one `systemModuleId`
- One campaign is bound to exactly one `systemModuleVersion`
- A campaign does not switch systems mid-campaign
- Different campaigns may use different systems concurrently

### Module style

- `v1` modules are `YAML + Markdown`
- Modules are declarative, not executable
- Rules data, prompts, schemas, progression, resources, effects, and templates live in files
- Arbitrary module code is not allowed in `v1`

### Prompt ownership

- System modules ship prompt defaults
- Campaigns may override prompt fragments on disk
- Prompt language and DM voice are chosen per campaign, not globally

### Policy ownership

- Formal mechanics belong to the system module
- DM judgment policy belongs to the campaign
- Some policy fields are engine-enforced and some are prompt-guided

## 4. Responsibility Split

### Core runtime owns

- module discovery and loading
- strict module validation
- SQLite persistence
- deterministic execution and state mutation
- prompt fragment resolution
- campaign policy resolution
- audit/event logging
- hidden/public visibility rules
- Codex SDK session orchestration

### System module owns

- character sheet schema
- resource types
- effects and conditions
- action definitions
- declarative roll formulas
- progression rules
- NPC and encounter templates
- prompt defaults by locale
- content defaults and authored rules text

### Campaign owns

- pinned module id and version
- selected locale
- prompt override fragments on disk
- versioned `policy.yaml`
- canon, sessions, and persistent table state

## 5. Module Discovery And Versioning

`v1` should load modules from local folders only, but the on-disk structure should already be compatible with future import and registry flows.

Recommended layout:

- `systems/<system-id>/<version>/...`

Examples:

- `systems/dnd5e-srd/1.0.0/`
- `systems/cairn/0.9.0/`
- `systems/homebrew-forest-tales/0.1.0/`

Each module must have a stable identity and an exact version. Campaigns pin exact versions rather than floating to the latest installed module.

Campaign upgrades, if supported later, are explicit migrations. They are not automatic patch drift.

## 6. Module File Layout

Recommended module layout:

- `module.yaml`
- `schema/character.yaml`
- `schema/resources.yaml`
- `schema/effects.yaml`
- `actions/*.yaml`
- `rules/*.yaml`
- `progression/*.yaml`
- `templates/*.yaml`
- `prompts/<locale>/*.md`
- `assets/...`

Example:

```text
systems/dnd5e-srd/1.0.0/
  module.yaml
  schema/
    character.yaml
    resources.yaml
    effects.yaml
  actions/
    attack_melee_weapon.yaml
    cast_spell.yaml
    short_rest.yaml
  rules/
    ability_checks.yaml
    combat.yaml
    travel.yaml
  progression/
    classes.yaml
    xp.yaml
  templates/
    goblin_scout.yaml
    roadside_ambush.yaml
  prompts/
    en/
      gm_contract.md
      gm_narration.md
      rules_rulings.md
      npc_voice.md
    pl/
      gm_contract.md
      gm_narration.md
      rules_rulings.md
      npc_voice.md
```

The loader should reject partial or malformed modules. There is no best-effort fallback beyond the approved prompt locale resolution rules.

## 7. `module.yaml` Contract

Each module should include a top-level metadata file:

- `id`
- `version`
- `displayName`
- `engineVersion`
- `defaultLocale`
- `supportedLocales`
- `schema`
- `actions`
- `rules`
- `progression`
- `templates`
- `prompts`
- reserved `extensions`

Example:

```yaml
id: dnd5e-srd
version: 1.0.0
displayName: D&D 5e SRD
engineVersion: 1
defaultLocale: en
supportedLocales:
  - en
  - pl
schema:
  character: schema/character.yaml
  resources: schema/resources.yaml
  effects: schema/effects.yaml
actions:
  - actions/attack_melee_weapon.yaml
  - actions/cast_spell.yaml
rules:
  - rules/ability_checks.yaml
  - rules/combat.yaml
progression:
  - progression/classes.yaml
templates:
  - templates/goblin_scout.yaml
prompts:
  root: prompts
extensions:
  mode: declarative
```

The `extensions` block is reserved for future compatibility. In `v1`, the only accepted mode is `declarative`. Future versions may add:

- `hybrid`
- `plugin`

But `v1` should reject them explicitly rather than pretending to support them.

## 8. Shared App Schema Versus Module Schema

Character data should not be fully universal, but it should have a small shared shell so the app can support common workflows across systems.

### Shared envelope

- `id`
- `campaignId`
- `name`
- `kind`
- `notes`
- `tags`

### Module-owned body

The actual sheet payload belongs to the system module and is validated against the module’s schema. This allows one system to have D&D-style ability scores and spell slots while another system uses stress tracks, bonds, scars, or something else entirely.

The same principle should apply to resources, effects, and progression state.

## 9. Declarative Mechanics Model

The system module should define mechanics using constrained declarative data, not scripts.

The engine should understand only a small generic vocabulary:

- `entities`
- `resources`
- `effects`
- `checks`
- `actions`
- `progression`
- `derived fields`

### Examples of what modules may declare

- allowed action kinds
- costs paid to perform an action
- roll formulas
- target selection rules
- success and failure branches
- state mutations
- derived fields such as AC or spell DC
- effect duration and expiry rules

### Examples of what modules may not do in `v1`

- execute custom code
- open network connections
- spawn external processes
- directly register new runtime tools

## 10. Formula DSL

Because modules are data-only in `v1`, formulas and action behavior need a constrained DSL.

The DSL should support:

- arithmetic expressions
- dice notation
- field references
- simple conditions
- named helpers exposed by the core engine

Examples:

- `1d20 + abilities.dex.mod + proficiency_bonus`
- `weapon.damage + abilities.str.mod`
- `resources.spell_slots.1.current > 0`
- `proficiency_if(skill.stealth)`

The DSL should not support arbitrary loops, imports, or user-defined functions in `v1`.

This keeps modules deterministic, safe, and portable.

## 11. Action Model

Actions should be data-defined and validate against a common core shape.

Example action:

```yaml
id: attack_melee_weapon
kind: action
requires:
  - equipped.weapon.melee == true
costs:
  - type: action
roll:
  type: attack
  formula: "1d20 + abilities.str.mod + proficiency_if_proficient"
visibility: gm_hidden
on_hit:
  - apply_damage:
      formula: "weapon.damage + abilities.str.mod"
on_miss:
  - log:
      text: "The attack misses."
```

The engine interprets this structure, validates the mutation, logs the action, and records visibility metadata.

## 12. Prompt Model

Prompts should be external file fragments rather than hardcoded strings in TypeScript. A module owns defaults. A campaign may override any fragment locally.

Recommended fragments:

- `gm_contract.md`
- `gm_narration.md`
- `gm_safety.md`
- `rules_rulings.md`
- `npc_voice.md`

These fragments may exist per locale:

- `prompts/en/gm_narration.md`
- `prompts/pl/gm_narration.md`

### Prompt resolution order

For a requested locale and fragment, the runtime should resolve in this order:

1. `campaign/prompts/<locale>/<fragment>.md`
2. `system/prompts/<locale>/<fragment>.md`
3. `system/prompts/<default-locale>/<fragment>.md`

This allows a D&D module to ship English and Polish defaults while a single campaign overrides only `npc_voice.md` or `gm_narration.md`.

## 13. Campaign Policy Model

Each campaign should have a versioned `policy.yaml` file that defines how this table wants the GM to behave.

This file is distinct from:

- the system module
- prompt fragment files
- SQLite session state

It belongs to the campaign because it describes table preferences, not the game system.

### Engine-enforced policy fields

Examples:

- `locale`
- `show_dcs`
- `roll_visibility`
- `allow_hidden_rolls`
- `rest_variant`
- `crit_rule`
- `initiative_visibility`

### Prompt-guided policy fields

Examples:

- `dm_style`
- `fail_forward`
- `information_generosity`
- `combat_lethality`
- `investigation_weight`
- `npc_warmth`
- `kid_safety_level`

### Policy mutability

- policy is editable after campaign creation
- each change creates a new version
- changes apply from the next turn onward
- each change is logged as a policy-change event

## 14. Hidden Mechanics And Audit

The runtime should treat hidden mechanics as explicit state, not just a prompt convention.

### Visibility levels

- `public`
- `gm_hidden`
- `owner_audit`
- `reveal_later`

These should apply to:

- DCs
- rolls
- action outcomes
- checks
- hidden information gates

### Play behavior

During normal play, hidden values remain hidden if policy requires it.

### Audit behavior

The campaign owner should be able to inspect hidden mechanics later using explicit commands such as:

- `/audit`
- `/explain-turn`

This preserves dramatic secrecy during play without turning the runtime into an uninspectable black box.

## 15. DM Judgment Policy

The description provided during design discussion exposed an important distinction:

- some DM behavior is formal mechanics
- some DM behavior is judgment style

This architecture should preserve that distinction.

### Formal mechanics belong in modules

Examples:

- passive scores
- advantage/disadvantage
- spell slots and rests
- critical hit rules
- travel pace
- action resolution

### Judgment policy belongs in campaigns

Examples:

- when to roll versus auto-resolve
- whether to hide DCs
- how strongly to fail forward
- how generous to be with information
- how investigation-heavy the table style should feel
- how warm or stern the NPC portrayal should be

This split makes behavior more repeatable without forcing every table preference into hard mechanics.

## 16. Runtime Resolution Order

Each turn should resolve the following:

1. load the pinned system module version
2. load the active campaign policy version
3. resolve prompt fragments from campaign override to module locale fallback
4. build the live context packet
5. run Codex with:
   - invariant core contract
   - resolved prompt fragments
   - current policy summary
   - live context packet
6. execute deterministic actions through the engine
7. persist events with visibility metadata
8. allow later owner audit

This preserves a coherent GM voice while keeping rules and table policy separate.

## 17. Validation Rules

The loader should fail early and loudly if:

- required files are missing
- versions are malformed
- prompt locales are inconsistent with metadata
- schemas are invalid
- actions reference unknown fields or helpers
- formulas use unsupported DSL constructs
- the module declares an unsupported extension mode

There should be no silent coercion of malformed module data.

## 18. Future Compatibility

The architecture should deliberately leave room for:

- module registries and imports
- signed or trusted module bundles
- hybrid resolver extensions
- full plugin modules
- richer prompt profile management

However, none of that should weaken the `v1` guarantees:

- local file-based modules
- no arbitrary module code
- strict validation
- explicit campaign version pinning

## 19. Recommended Next Implementation Slice

The next implementation slice should not start with “D&D rules” directly. It should start with the contracts this spec defines:

1. module loader and validator
2. campaign `systemModuleId@version` pinning
3. external prompt fragment resolver
4. campaign `policy.yaml` loading and versioning
5. visibility metadata and owner-audit event model

Once those exist, the first D&D module can be implemented on top of stable boundaries instead of reshaping the core app around D&D assumptions.
