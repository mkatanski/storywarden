# Playing Storywarden in the Terminal

Storywarden's terminal app (the TUI) runs the game master itself: a model on the OpenAI API or the Claude API, with your own API key, tells the story, and Storywarden's tools keep the dice, the rules, your character, the fights and the story so far. It is the richer of the two ways to play. The other one, Claude Desktop, has its own guide: [`playing-in-claude-desktop.md`](playing-in-claude-desktop.md).

This guide covers installing and starting the TUI, a first campaign, the commands, and the keys and mouse. [`configuration.md`](configuration.md) covers the settings, the data directory and what a session costs.

Nobody has played a live session through either API runtime yet. The automated tests drive the GM with scripted model clients, so expect rough edges in real play.

## What You Need

- Node.js 24.15 or newer. `nvm use` picks the version in `.nvmrc`, Node 26, which development uses.
- Git, and npm, which comes with Node.js.
- An API key: an Anthropic API key, which runs the GM on the Claude API, or an OpenAI API key, which runs it on the OpenAI API. Every GM turn is billed to that key. Storywarden never shares or proxies anyone else's access.
- A real terminal. The TUI takes over the terminal and stops at once without one, with `Storywarden TUI requires a TTY.`

## Install And Start

```sh
git clone https://github.com/mkatanski/storywarden.git
cd storywarden
nvm use
npm ci
cp .env.example .env
```

Open `.env` and set the provider and the key it needs, for example:

```sh
STORYWARDEN_PROVIDER=anthropic_api
ANTHROPIC_API_KEY=sk-ant-...
```

or `STORYWARDEN_PROVIDER=openai_api` with `OPENAI_API_KEY`. The provider has no default: without it the TUI stops at startup with a message that names the variable, its values and the key each needs.

Then start the TUI:

```sh
npm run dev
```

`npm run dev` builds the TUI bundle (`apps/tui/dist/main.js`), then runs it with `node`.

`.env.example` sets `STORYWARDEN_DATA_DIR=.storywarden-data`, so a checkout keeps its campaigns in that folder of the repository. Remove the line to keep them in your per-user data folder, which Claude Desktop uses too ([`configuration.md`](configuration.md#the-data-directory)).

## Your First Campaign

The TUI starts with no campaign. It shows the first commands to type.

1. Type `/campaign create`.
2. Choose the game system by typing its id and version: `srd5e-basic@1.0.0`, a fantasy game built on the System Reference Document 5.2.1, where you play a Fighter or a Cleric of level 1 to 3. `/systems` lists the installed systems.
3. Give the campaign a name.
4. Choose the play mode: `solo` for one player, `kids` for a game with children, `mixed` for adults and children together.
5. Add the first character. Import a ready-made one with `/character import ironvale-fighter` or `/character import briarbridge-cleric`, or build one step by step: `/character create <prompt>` starts a draft, and `/character choose <option-id>` answers each step with one of the options it lists.

Once the campaign has a playable character, its first session opens and the GM narrates the opening. Then type what your character does, in plain words: "I sneak up to the door and listen." Each line you send is one GM turn: the GM asks Storywarden's tools to roll the dice and apply the rules, Storywarden saves what happened, and the GM answers with the narration. Lines that start with `/` are commands.

Before you play with children, raise the campaign's kid safety level. Every new campaign starts at `standard`, a `kids` campaign too. `/policy set tone.kidSafetyLevel strict` writes the next version of the campaign policy and reports its number, such as `v2`; `/policy activate 2` makes it active from the next turn.

## Sessions

- `/campaign end-session` ends the session: the GM wraps it up with a short look back, and Storywarden closes it. The next time you resume the campaign, its next session opens.
- A session that fails to open stays open, and the next `/campaign resume` tries it again. If it keeps failing, `/campaign end-session <campaign-id>` ends it at once, without a wrap-up, and the session's audit records that it ended so; the next `/campaign resume` opens the campaign's next session. While you add a campaign's first character, `/campaign end-session` without an id does the same for that campaign.
- `/quit` leaves the TUI and keeps the session open. `/campaign list` shows your campaigns and their ids, and `/campaign resume <campaign-id>` opens the campaign's open session again, or its next one.
- When a session opens again, the GM gets the recap and the recent dialogue from the database, not the whole conversation: Storywarden keeps the story, not the chat.
- Play one campaign in one place at a time. The TUI and Claude Desktop can use the same data directory, but one session played from two processes at once is not supported. Claude Desktop keeps Storywarden running for as long as it runs, so quit Claude Desktop before you resume one of its campaigns here.

## Commands

Type `/` to see the commands you can use at that moment.

- `/systems` lists installed system modules
- `/campaign` shows campaign subcommands
- `/campaign list` shows saved campaigns
- `/campaign create` starts guided campaign onboarding and requires at least one playable character
- `/campaign resume <campaign-id>` reconnects to the latest open session or opens a new one
- `/campaign status` shows the active campaign and session
- `/campaign end-session` runs GM-guided wrap-up and closes the active session
- `/campaign end-session <campaign-id>` ends a campaign's open session without a wrap-up, for a session that keeps failing to open
- `/campaign draft <theme>` drafts a local campaign seed during a session and promotes it to canon
- `/character list` shows campaign character summaries
- `/character import <template-id>` copies a bundled system template or user library template into the campaign
- `/character create <prompt>` starts a prompt-assisted character draft
- `/character choose <option-id>` applies the next draft choice
- `/character export` writes the first campaign character to YAML
- `/character reload` reloads the exported YAML back into runtime state, and lists the items it moved back to carried and the prepared spells it unprepared because the reloaded sheet no longer allows them
- `/rules <query>` searches the local rules pack
- `/checkpoint <label>` saves a checkpoint snapshot to the local SQLite store
- `/policy show` displays the active campaign policy
- `/policy diff <from> <to>` shows field-level differences between policy versions
- `/policy set <path> <value>` writes the next draft policy version
- `/policy activate <version>` activates a policy version for the next turn
- `/audit` shows the rolls and hidden mechanics of the current session: the structured explanations, and every roll and hidden event no explanation covers, each with the id of its turn, which `/explain-turn` takes
- `/explain-turn <turn-id|latest>` explains one recorded turn with its captured policy version, its rolls and its hidden mechanics
- `/quit` leaves the TUI; the session stays open

## Keys, Mouse And Scrolling

The TUI takes over the terminal with an alternate screen buffer and handles the mouse itself:

- The mouse wheel scrolls the chat. Inside tmux, set `set -g mouse on` for wheel events to reach the TUI.
- Click and drag highlights text across messages; when you release the button, the selection is copied to your clipboard through OSC 52.
- While the TUI runs, your terminal's own click-and-drag selection and `Cmd+F` search are suspended.
- `PgUp` and `PgDn` scroll by half a screen, `Ctrl+Home` jumps to the oldest message and `Ctrl+End` to the latest.
- Enter sends the line. `Shift+Enter` or `Alt+Enter` inserts a newline.
- While the command list is open, the arrow keys move through it, `Tab` completes the selected command, Enter runs it and `Esc` closes the list.
- `Ctrl+C` exits. While the GM is thinking, the first `Ctrl+C` only shows a hint, because a running GM turn cannot be cancelled; a second `Ctrl+C` before the GM answers exits at once, without waiting for it.

## Hidden Rolls And The Audit

Some rolls are secret, as at a real table: whether you notice an ambush, or how hard a lock is. In the TUI they stay secret: the GM sees what its tools return, and you see only its narration.

Storywarden rolls the dice of every check, save, attack and free roll itself, so the GM never picks those results, and it records every roll with its turn. Initiative scores and damage amounts are still numbers the GM gives. As the campaign's owner you can look at them on purpose: `/audit` lists every roll of the open session, secret or not, with the seed it was rolled from, and its other hidden mechanics, each with the id of its turn, and `/explain-turn <turn-id>` (or `/explain-turn latest`) explains one turn, with the policy version it ran under.

## Where Your Data Lives

The TUI keeps your campaigns in the data directory: the folder `STORYWARDEN_DATA_DIR` names, or else a `Storywarden` folder in your operating system's data folder. [`configuration.md`](configuration.md#the-data-directory) says where that is and what it holds. To back it up, quit the TUI and copy the whole folder.
