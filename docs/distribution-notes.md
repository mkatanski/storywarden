# Distribution Notes

## Purpose

This document records the intended distribution model for Storywarden and the operational guardrails around authentication and billing.

It is not legal advice. It is the repo's practical policy for how the project should be described and shipped.

## Intended Distribution Shape

Storywarden is intended to be safe to distribute as:

- a private local app
- an open-source local app

The supported assumption is:

- every user authenticates with their own account
- every user uses their own entitlement
- the app does not proxy, share, or resell model access

## User-Owned Auth Rule

This project must be described and operated as a bring-your-own-auth application.

That means:

- `codex_subscription` users authenticate with their own ChatGPT / Codex account locally
- `openai_api` users provide their own `OPENAI_API_KEY`
- `anthropic_api` users provide their own `ANTHROPIC_API_KEY`

The project itself does not provide AI entitlement.

## What This Project Must Not Do

To stay within the intended model, Storywarden should not:

- route other users through the maintainer's personal ChatGPT subscription
- proxy requests through the maintainer's personal API key
- market itself as bundled with OpenAI access
- hide from users which provider mode they are using
- silently mix subscription-backed and API-backed usage in the same runtime

## Safe Distribution Framing

Good framing:

- "Local terminal app"
- "Uses your own OpenAI or Anthropic authentication"
- "Supports your own ChatGPT/Codex login, or your own OpenAI or Anthropic API key"
- "Usage remains subject to your provider's plan limits and terms"

Bad framing:

- "Includes OpenAI access"
- "Use my subscription through this app"
- "Shared Codex access for all users"
- "Free OpenAI usage included"

## Open Source Distribution

For open-source distribution, the repo should assume:

- users clone the project and run it themselves
- users bring their own credentials
- users are individually responsible for complying with their provider's terms

Open source does not change the non-sharing rule.

## Hosted Or Multi-User Versions

If the project ever evolves into any of the following:

- hosted SaaS
- remote multi-user application
- server-side proxy for model requests
- organization-managed shared runtime

then this document is no longer sufficient and the auth/billing model must be reviewed again before release.

## Relationship To Other Docs

- `docs/billing-and-auth.md` explains runtime provider modes
- `docs/codex-runtime-notes.md` explains Codex prompt/runtime limitations

## Short Version

You can distribute Storywarden as long as it stays a user-owned-auth app:

- user brings their own ChatGPT/Codex login or API key
- project does not share or proxy someone else's entitlement
