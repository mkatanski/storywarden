# Storywarden

Storywarden is an AI game master for tabletop role-playing games that runs on your own computer: a language model tells the story, and deterministic tools handle the dice, the rules and everything the game has to remember.

> [!WARNING]
> Storywarden is in early development. There are no stable releases yet, and a change may break the campaigns you have saved. Nobody has played a live session yet, through either API runtime or in Claude Desktop: the automated tests stand in for the model with scripted clients.

## What It Is And Why

A language model narrates well but makes a poor rules engine: it forgets hit points, bends the dice and loses track of what happened three sessions ago. Storywarden splits the job. One game master voice, on a model of the player's choice, narrates, plays everyone you meet and paces the game. Deterministic tools own the mechanics and the state: dice, checks, resources, combat, time, and the story's characters, relationships, consequences and threads.

Every change goes through a tool, is saved in a local SQLite database with the turn that made it, and can be audited, including the rolls the players were not meant to see. So the game picks up where it stopped, and the campaign's owner can always check what happened and why.

## Features

- **Two ways to play.** In the terminal app, Storywarden runs the game master on the OpenAI API or the Claude API, with your own API key. In Claude Desktop, Claude is the game master and Storywarden is an extension that gives it the tools.
- **Mechanics in code, not in the model.** Checks, saves, attacks and contests, with rolled, hidden, passive and automatic results; resources, effects and recovery; combat, initiative, time, travel and rest. The engine rolls the dice of every check, save, attack, contest and free roll, so the model cannot choose those results.
- **A story that lasts.** Campaigns, characters, scenes, checkpoints, people, places, relationships, consequences and open threads are stored, and each session starts from the recap of the one before.
- **An audit for the owner.** Every roll is recorded with its turn, and the owner's audit shows them all, so a check made again until it passes is plain to see. Hidden rolls stay hidden from the players in the terminal app.
- **Table policy.** Each campaign has a play mode (solo, kids or mixed) and a versioned policy file with its tone and kid safety level.
- **Game systems as data.** Rules, character options, items and monsters come from versioned system modules, and a campaign pins one exact version. Three modules ship, among them a first, narrow fantasy module compatible with fifth edition, built on the SRD 5.2.1.
- **Local data.** One data folder per user can hold every campaign, for the terminal app and Claude Desktop alike. Storywarden runs no online service of its own.

## How It Works

```mermaid
flowchart LR
    player(["Player"])
    tui["Terminal app"]
    gm["Game master:<br/>a model on the OpenAI or Claude API"]
    desktop["Claude Desktop:<br/>Claude is the game master"]
    mcp["MCP server"]
    tools["Deterministic tools:<br/>dice, rules, characters, combat, story"]
    modules["System modules"]
    db[("SQLite")]

    player --> tui --> gm -->|tool calls| tools
    player --> desktop -->|tool calls over MCP| mcp --> tools
    modules --> tools
    tools --> db
```

In the terminal app, Storywarden runs the game master itself and serves it the tools in its own process. In Claude Desktop, Claude calls the same tools through Storywarden's MCP server, which Claude Desktop starts. Both run on one engine and can share one database, so a campaign can move between them; [`docs/architecture/overview.md`](docs/architecture/overview.md) describes how a turn flows.

## Getting Started

You need [Node.js](https://nodejs.org/) in the version that [`.nvmrc`](.nvmrc) names (the apps run on Node 24.15 or newer) and Git. Get the code and install its dependencies:

```sh
git clone https://github.com/mkatanski/storywarden.git
cd storywarden
nvm use        # or install the Node.js version in .nvmrc another way
npm ci
```

### Play In The Terminal

You also need a terminal and an API key: an Anthropic API key for the Claude API, or an OpenAI API key for the OpenAI API. Copy the example settings:

```sh
cp .env.example .env
```

In `.env`, set `STORYWARDEN_PROVIDER` to `anthropic_api` and fill in `ANTHROPIC_API_KEY`, or set it to `openai_api` and fill in `OPENAI_API_KEY`. `.env.example` keeps your campaigns in `.storywarden-data` inside the checkout; delete its `STORYWARDEN_DATA_DIR` line to keep them in your per-user folder, which Claude Desktop uses too. Then build and start the terminal app:

```sh
npm run dev
```

Create your first campaign:

1. Type `/campaign create`, then answer its questions: the system `srd5e-basic@1.0.0`, a name, and the play mode `solo`.
2. Type `/character import ironvale-fighter` to play a ready-made Fighter, or `/character create <prompt>` to build a character step by step.
3. The first session opens, and the game master sets the scene. Type what your character does, in plain words. `/campaign end-session` ends the session, and `/quit` leaves.

Every game master turn is billed to your API key; [`docs/configuration.md`](docs/configuration.md#what-a-session-costs) explains what drives the cost. [`docs/playing-in-the-terminal.md`](docs/playing-in-the-terminal.md) has every command, the keys and the mouse.

### Play In Claude Desktop

You need Claude Desktop on macOS or Windows, signed in to your Claude account; it has not been tried on Windows yet. There is no release with a ready-made extension yet, so build it from the code:

```sh
npx nx run @storywarden/mcp-server:pack-extension
```

Double-click the file it writes, `apps/mcp-server/extension/dist/storywarden.mcpb`, to install it in Claude Desktop; the file is not signed, so Claude Desktop may warn about it. Then start a new chat and ask Claude for a game with Storywarden. It needs no API key: Claude is the game master, on your Claude plan. [`docs/playing-in-claude-desktop.md`](docs/playing-in-claude-desktop.md) is the player guide, and [`docs/configuration.md`](docs/configuration.md#the-mcp-server) shows how to run the server from the checkout in another MCP client.

## Status And Direction

The platform works end to end in the automated tests: both ways to play, the deterministic tools, persistence, versioned system modules, campaign policy, character creation and the owner's audit. Not done yet: live play through the game master, a release of the Claude Desktop extension, and more game content. Vector retrieval, and system modules that ship their own code, are deferred.

The game content is a first, narrow slice. `srd5e-basic@1.0.0`, compatible with fifth edition and built on the SRD 5.2.1, has the Fighter and the Cleric at levels 1 to 3, a bounded set of species and backgrounds, starter equipment, selected spells and starter monsters. It is not a complete game. The two other modules are examples for module authors.

Where it is going is two ways to play on one engine:

- **Claude Desktop** becomes a complete way to play on its own, installed with one click, for players who never open a terminal. It relies on MCP tools alone, so other MCP clients can follow.
- **The terminal app** stays the richer client: Storywarden runs the game master itself, with guided campaign and character creation, narrated openings and wrap-ups, and hidden rolls that stay hidden. In an MCP client the game master is only told not to reveal them, because the client can show the tools' results.
- **One engine.** The terminal app, the MCP server and a web client with its own local server, which may come later, share the same use cases, so nothing is built twice.

[`docs/current-state.md`](docs/current-state.md) lists what works and what does not in detail, and [`docs/roadmap.md`](docs/roadmap.md) what comes next.

## Documentation

Playing and configuring:

- [`docs/playing-in-the-terminal.md`](docs/playing-in-the-terminal.md): the terminal app's guide: a first campaign, the commands, the keys and the mouse
- [`docs/playing-in-claude-desktop.md`](docs/playing-in-claude-desktop.md): the player guide for Claude Desktop
- [`docs/configuration.md`](docs/configuration.md): the settings, the default models, what a session costs, the data directory and the MCP server
- [`docs/billing-and-auth.md`](docs/billing-and-auth.md) and [`docs/distribution-notes.md`](docs/distribution-notes.md): which API key pays for what, and how Storywarden may be distributed

The project:

- [`docs/current-state.md`](docs/current-state.md) and [`docs/roadmap.md`](docs/roadmap.md): what works today, and what comes next
- [`docs/how-it-was-built.md`](docs/how-it-was-built.md): how the project was built with AI coding agents, and the design records in [`docs/history/`](docs/history/)

The code:

- [`docs/architecture/overview.md`](docs/architecture/overview.md): the runtime, the subsystems and how a turn flows
- [`docs/architecture/design.md`](docs/architecture/design.md): the code's design, from the Nx workspace and NestJS modules to CQRS, persistence, the MCP tools and the tests
- [`docs/architecture/invariants.md`](docs/architecture/invariants.md): the rules the code keeps
- [`docs/architecture/ai-adapters.md`](docs/architecture/ai-adapters.md): adding an AI provider
- [`docs/claude-desktop-extension.md`](docs/claude-desktop-extension.md): how the MCP server ships as a Claude Desktop extension
- [`docs/testing.md`](docs/testing.md): the tests and how to run them
- [`systems/README.md`](systems/README.md): the system module format, for module authors

## Contributing

Contributions are welcome. [`CONTRIBUTING.md`](CONTRIBUTING.md) describes the setup, the checks a change must pass and the contribution terms. Report a security vulnerability privately, as [`SECURITY.md`](SECURITY.md) describes.

## License

Storywarden is source-available under the [PolyForm Shield License 1.0.0](LICENSE). It lets anyone read, run, change and share the code, and contribute to it. It forbids using the code to provide a product that competes with Storywarden, even a free one.

The 5e module, [`systems/srd5e-basic/`](systems/srd5e-basic/), is not under that license: it is licensed under the Creative Commons Attribution 4.0 International License ([`LICENSE`](systems/srd5e-basic/1.0.0/LICENSE)), with this attribution:

> This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
