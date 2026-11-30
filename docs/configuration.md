# Configuration

The terminal app (the TUI) needs one choice from you: the AI provider its game master runs on, with that provider's API key. Everything else has a default. The MCP server, which Claude Desktop runs, needs no settings at all.

This page lists the settings, why the default models are what they are, what a session costs, where Storywarden keeps its data, and how to run the MCP server from a checkout.

## Where The Settings Come From

The TUI reads its settings from its environment, and from a `.env` file in the folder it starts in when there is one. A variable set in the environment wins over the file. The file is optional, so a TUI started outside the checkout (`node apps/tui/dist/main.js` from another folder) takes its settings from the shell; a `.env` that exists but cannot be read stops it with an error that names the file. `.env.example` lists every variable; copy it to `.env` to start from it.

A value a variable does not take stops the app at startup with an error that names the variable and the values it accepts.

The MCP server reads no `.env` and needs no provider, because it runs no GM: the client's model is the GM. Its settings come from the environment and the arguments its client starts it with (see [The MCP Server](#the-mcp-server)).

## Environment Variables

| Variable                  | Default           | What it does                                                                                    |
| ------------------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| `STORYWARDEN_PROVIDER`    | none (required)   | The AI provider the TUI's GM runs on: `anthropic_api` or `openai_api`                           |
| `ANTHROPIC_API_KEY`       | none              | Your Anthropic API key. Required, and read, only with `anthropic_api`                           |
| `ANTHROPIC_MODEL`         | `claude-opus-5-5` | The Claude model                                                                                |
| `ANTHROPIC_EFFORT`        | `medium`          | How much the Claude model thinks: `low`, `medium`, `high`, `xhigh` or `max`                     |
| `OPENAI_API_KEY`          | none              | Your OpenAI API key. Required, and read, only with `openai_api`                                 |
| `OPENAI_MODEL`            | `gpt-6.2-sol`     | The OpenAI model                                                                                |
| `OPENAI_REASONING_EFFORT` | `medium`          | How much the OpenAI model reasons: `none`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max` |
| `STORYWARDEN_DATA_DIR`    | per-user folder   | The folder that holds the database and the campaign files                                       |

`ANTHROPIC_EFFORT` accepts the levels `@anthropic-ai/sdk` knows, and `OPENAI_REASONING_EFFORT` the levels the OpenAI API knows, but each model supports only some of them: `gpt-6.2-sol` rejects `none`.

## The Provider

`STORYWARDEN_PROVIDER` chooses the AI provider the GM runs on, and has no default:

- `anthropic_api` runs it on the Claude API (the Messages API) and bills your Anthropic API key.
- `openai_api` runs it on the OpenAI API (the Responses API) and bills your OpenAI API key.

Either way the GM's tools run in the app's own process, and the campaign drafts of `/campaign draft` run on the same provider. Without the variable, the TUI stops at startup with a message that names it, its values and the key each needs.

The app never shares or proxies anyone else's access: every player brings their own key. [`billing-and-auth.md`](billing-and-auth.md) describes the two modes and what each one bills, and [`distribution-notes.md`](distribution-notes.md) the rules for distributing Storywarden.

## The Default Models

Game mechanics run in deterministic tools, so a GM turn needs reliable tool use and good prose more than maximum reasoning. Both defaults follow from that.

**`openai_api`: `gpt-6.2-sol` with `medium` reasoning effort.** It was checked on 2026-11-29 against the OpenAI API's model list, which recommends `gpt-6.2-sol` for balanced everyday use: it serves the Responses API with function calling and structured outputs, has a 1.05M-token context, and on that date cost $2 and $10 per million input and output tokens, against $8 and $40 for `gpt-6.2-astra`. Above 272k input tokens a request costs more, so the adapter compacts long sessions before they get there. For richer narrative judgment, set `OPENAI_MODEL=gpt-6.2-astra` (the most capable model, and slower) or raise `OPENAI_REASONING_EFFORT`. Both cost more per turn.

**`anthropic_api`: `claude-opus-5-5` at `medium` effort**, for the same reason: the mechanics run in deterministic tools, and the player waits for every turn. `medium` is Anthropic's recommended starting level for that model; raise `ANTHROPIC_EFFORT` for deeper narrative reasoning at a higher cost per turn. The model always thinks, so effort is the only control over how much. Any model that takes adaptive thinking and an effort level works. [`architecture/ai-adapters.md`](architecture/ai-adapters.md), section 9, describes how the adapter keeps a long session's history inside the context window.

## What A Session Costs

In the TUI, every GM turn is billed to your API key at your provider's prices. Nobody has measured a real session yet, so this section names what drives the cost rather than a number.

The model is called for the GM's turns, the session's opening and its wrap-up, and for each campaign draft of `/campaign draft`. Slash commands such as `/rules`, `/audit` or `/character import` call no model. What makes a session cost more:

- **More turns.** Each line you send is one GM turn.
- **More tool calls in a turn.** A turn is one request to the API, plus one more for every round of tool calls the GM makes; a check, an attack or a rules lookup is a round. Each request sends the GM's instructions, the tool definitions and the conversation so far again.
- **A longer session.** The conversation history grows with every turn, and each request carries it, so a late turn costs more than an early one. The history belongs to the session while it is open: it starts empty when a session opens, also after the TUI restarts. The GM does not lose the story then, because every turn also carries the recap and the recent dialogue from the database.
- **A higher effort, or a larger model.** Reasoning and thinking tokens are billed as output tokens, and a higher effort uses more of them.

What each runtime does about it:

- **`anthropic_api`** ([Claude API pricing](https://platform.claude.com/docs/en/about-claude/pricing)): the default `claude-opus-5-5` always thinks, at the depth `ANTHROPIC_EFFORT` sets. The tools, the GM's instructions and the history so far are cached between requests, and cached input costs a fraction of the normal input price. The API compacts a long session once a request reaches 150,000 input tokens.
- **`openai_api`** ([OpenAI API pricing](https://developers.openai.com/api/docs/pricing)): every request carries the session's history, because the app keeps it itself and sends it with `store: false`. The API compacts it once it passes 200k tokens, which keeps every request below the 272k input tokens above which `gpt-6.2-sol` bills at its long-context rate.

To keep the cost down, lower the effort, or end a long session and start the next one, which starts a fresh history. Your provider's console shows what you used.

Playing in Claude Desktop costs no API money through Storywarden: Claude is the GM there, on your own Claude plan, and long sessions use more of it ([`playing-in-claude-desktop.md`](playing-in-claude-desktop.md)).

## The Data Directory

The TUI and the MCP server keep their data in one data directory per user, so a campaign started in one can be played in the other:

- macOS: `~/Library/Application Support/Storywarden`
- Linux: `$XDG_DATA_HOME/Storywarden`, by default `~/.local/share/Storywarden`
- Windows: `%APPDATA%\Storywarden`

`STORYWARDEN_DATA_DIR` names another folder instead, and a relative path is resolved against the folder the app starts in. `.env.example` sets it to `.storywarden-data`, so a checkout keeps its data in the repository, where the Claude Desktop extension does not look; delete that line from `.env` to keep the TUI's campaigns in the per-user folder, which Claude Desktop uses too. Without that variable, a `.storywarden-data` folder in the working directory is not picked up: point `STORYWARDEN_DATA_DIR` at it, or move its contents into the per-user folder.

The folder holds:

- `storywarden.sqlite`, the database with every campaign's state. While the TUI or the MCP server runs, `storywarden.sqlite-wal` and `storywarden.sqlite-shm` sit next to it; they go away when the last connection closes.
- `campaigns/`, with each campaign's files: its policy versions (`campaigns/<campaign id>/policy/policy.v<N>.yaml`) and the character YAML that `/character export` writes (`campaigns/<campaign id>/characters/<character id>.yaml`).
- `characters/library/`, your own character templates, which `/character import` reads next to the module's: `characters/library/<system id>/<template id>.yaml`.

To back it up, quit the TUI and Claude Desktop, then copy the whole folder.

**A database from an early development version.** Before the first public release the database migrations were squashed into one baseline. A database created before that change cannot be upgraded: the app refuses to open it and names the file. Delete that file, or the whole data directory to drop the campaign files that belonged to it too, and start again. [`architecture/design.md`](architecture/design.md), section 8.3, describes the migrations.

## The MCP Server

The MCP server serves Storywarden's engine to an MCP client, whose model is the GM. Players install it in Claude Desktop as an extension: [`playing-in-claude-desktop.md`](playing-in-claude-desktop.md) is their guide, and [`claude-desktop-extension.md`](claude-desktop-extension.md) describes the extension.

To run the server from a checkout instead, build it and point your client at the bundle. It needs no argument:

```sh
npx nx run @storywarden/mcp-server:build
node apps/mcp-server/dist/main.js        # what the client runs, on stdio
```

In Claude Desktop's `claude_desktop_config.json`, for example:

```json
{
  "mcpServers": {
    "storywarden": {
      "command": "node",
      "args": ["/path/to/storywarden/apps/mcp-server/dist/main.js"]
    }
  }
}
```

The server finds the data directory the same way the TUI does: the folder `STORYWARDEN_DATA_DIR` names in its environment, or else the per-user folder. It reads no `.env`, so a checkout whose `.env` sets `STORYWARDEN_DATA_DIR=.storywarden-data` keeps the TUI's campaigns where the server does not look. To share them, delete that line from `.env`, so both use the per-user folder, or set `STORYWARDEN_DATA_DIR` to the same folder in the `env` of the client's server entry. Use an absolute path there: a relative one resolves against the folder the client starts the server in, which the client chooses.

It finds the system modules in the `systems/` folder of its install, three folders above its bundle (`apps/mcp-server/dist/main.js`). Two arguments override the database and the system modules:

- `--data-file <file>`: the database file to open
- `--systems-root <folder>`: the folder of system modules; a package with another layout, such as the Claude Desktop extension, passes it

Do not play the same campaign in the TUI and an MCP client at the same time: one session played from two processes at once is not supported, and Claude Desktop keeps the server running for as long as it runs. Close one before you resume the campaign in the other.
