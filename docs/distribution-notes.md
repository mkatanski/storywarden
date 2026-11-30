# Distribution Notes

## Purpose

This document records the intended distribution model for Storywarden and the operational guardrails around authentication and billing.

It is not legal advice. It is the repo's practical policy for how the project should be described and shipped.

## Intended Distribution Shape

Storywarden is intended to be safe to distribute as:

- a private local app
- a source-available local app
- a Claude Desktop extension: one `.mcpb` file that a player installs with a double-click

The supported assumption is:

- every user authenticates with their own account
- every user uses their own entitlement
- the app does not proxy, share, or resell model access

## User-Owned Auth Rule

This project must be described and operated as a bring-your-own-auth application.

That means:

- `anthropic_api` users provide their own `ANTHROPIC_API_KEY`
- `openai_api` users provide their own `OPENAI_API_KEY`

The app has no default provider: each user chooses one (`CODEX_DM_PROVIDER`) and brings its key.

The Claude Desktop extension needs no key at all: it runs no model of its own. The player's Claude is the game master, on the player's own Claude account and plan, and the extension only serves Storywarden's tools to it.

The project itself does not provide AI entitlement.

## What This Project Must Not Do

To stay within the intended model, Storywarden should not:

- proxy requests through the maintainer's personal API key
- market itself as bundled with OpenAI or Anthropic access
- hide from users which provider mode they are using
- silently mix providers in the same runtime

## Safe Distribution Framing

Good framing:

- "Local terminal app"
- "Uses your own OpenAI or Anthropic authentication"
- "Runs on your own OpenAI or Anthropic API key"
- "Usage remains subject to your provider's plan limits and terms"

Bad framing:

- "Includes OpenAI access"
- "Use my API key through this app"
- "Shared model access for all users"
- "Free OpenAI usage included"

## Source-Available Distribution

The code is source-available under the PolyForm Shield License 1.0.0 in the root `LICENSE`: anyone may read, run, change and share it, but not use it to build a product that competes with Storywarden. The SRD-backed module in `systems/` keeps its CC-BY-4.0 license; `systems/README.md` says which module is under which license.

For source-available distribution, the repo should assume:

- users clone the project and run it themselves
- users bring their own credentials
- users are individually responsible for complying with their provider's terms

Publishing the source does not change the non-sharing rule.

## Claude Desktop Extension

`npx nx run @storywarden/mcp-server:pack-extension` packs the MCP server as `apps/mcp-server/extension/dist/storywarden.mcpb`, and CI keeps that file for a week as an artifact of each run that builds it. `docs/claude-desktop-extension.md` describes what it holds; `docs/playing-in-claude-desktop.md` tells players how to install and play it.

- **Where players get it.** The plan is a GitHub release with the `.mcpb` attached. Players download it, double-click it, and install a newer file the same way, because Claude Desktop does not update such an extension itself. The Claude directory no longer takes `.mcpb` submissions.
- **Licenses.** The bundle carries the root `LICENSE` at its top level, with the Required Notice the license asks anyone who passes the software on to pass on, and its manifest's `license` points at that file. The SRD-backed `dnd5e-basic` module carries its own CC-BY-4.0 `LICENSE` and the SRD 5.2.1 attribution inside `systems/`.
- **Before a public release.** The bundle has to carry the license notices of the third-party packages its server bundle includes, under the MIT, ISC, BSD and Apache-2.0 licenses; it does not yet. The trademark goes out of module ids and texts before then too ([SW-128](https://linear.app/indust-software/issue/SW-128)).
- **Signing.** The file is not signed, so Claude Desktop shows it as unsigned. `mcpb sign` can sign it once there is a certificate to sign with.
- **Nothing leaves the player's computer through Storywarden.** The extension calls no online service; its data stays in the player's `Storywarden` folder. The chat itself runs on Claude, as every chat does.

## Hosted Or Multi-User Versions

If the project ever evolves into any of the following:

- hosted SaaS
- remote multi-user application
- server-side proxy for model requests
- organization-managed shared runtime

then this document is no longer sufficient and the auth/billing model must be reviewed again before release.

## Relationship To Other Docs

- `docs/billing-and-auth.md` explains runtime provider modes
- `docs/playing-in-claude-desktop.md` is the player guide for the Claude Desktop extension

## Short Version

You can distribute Storywarden as long as it stays a user-owned-auth app:

- user brings their own OpenAI or Anthropic API key
- project does not share or proxy someone else's entitlement
