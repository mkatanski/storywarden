# Playing Storywarden in Claude Desktop

Storywarden lets you play a tabletop role-playing game in a Claude Desktop chat. Claude is your game master: it tells the story, plays everyone you meet and asks what you do. Storywarden works next to it and keeps everything that has to stay fair and consistent: the dice, the rules, your character, the fights and the story so far. It saves all of that on your computer, so your campaign carries on from one chat to the next.

You install Storywarden once, with a double-click. You do not need a terminal, Node.js or any settings file.

This guide is for players. Not everything here has been tried in Claude Desktop yet: [the proof in Claude Desktop](current-state.md#manual-proof-in-claude-desktop) records what has.

## What You Need

- Claude Desktop on a Mac or on Windows, signed in to your Claude account. Storywarden has been built for both, and has not been tried on Windows yet.
- The file `storywarden.mcpb`. Whoever gave you Storywarden tells you where to download it.
- An adult's Claude account. Claude accounts are for adults, so when children play, an adult runs the game on their own account and stays with them.

Playing uses your Claude plan like any other chat, and long sessions use more of it. Storywarden needs no account or API key of its own and calls no online service: everything it stores stays on your computer.

## Installing

1. Double-click `storywarden.mcpb`. You can also drag it onto the Claude Desktop window, or open Settings > Extensions > Advanced settings and choose Install Extension.
2. Claude Desktop shows a preview: Storywarden, its version, a golden twenty-sided die and a short description. It may warn you that the extension is not signed or not verified. That is expected: Storywarden's file is not signed yet. Install it only if you got it from someone you trust.
3. Choose Install. There is nothing to fill in.
4. In Settings > Extensions, Storywarden is listed and switched on.

**Leave "Use built-in Node.js for MCP" on.** It is in Settings > Extensions > Advanced settings, and it is on unless someone turned it off. With it on, Claude Desktop runs Storywarden on the Node.js that comes with Claude Desktop, which is what Storywarden is built for. With it off, Claude Desktop may pick an older Node.js from your computer, and Storywarden then refuses to start with a message that names this setting.

**Updating.** Storywarden does not update itself. When you get a newer `storywarden.mcpb`, install it the same way. Your campaigns are not stored in the extension, so they stay.

## Your First Campaign And Character

Start a new chat and ask for a game, in your own words, for example: "Let's play a game with Storywarden."

The first time Claude uses Storywarden, Claude Desktop may ask whether to allow it. Allowing it for the whole chat, or always, saves you a question at every roll.

Claude then walks you through the setup:

1. **The game system.** Storywarden comes with three:
   - `srd5e-basic`: a fantasy adventure game built on the System Reference Document 5.2.1. You play a Fighter or a Cleric, from level 1 to 3. Choose this one to play.
   - `example-fantasy`: a very small example game.
   - `reference-adventure`: an example for people who write their own game systems.
2. **The campaign.** Give it a name and say who plays: `solo` for one player, `kids` for a game with children, or `mixed` for a group of adults and children.
3. **Your character.** Pick a ready-made character, such as the fighter, or build one step by step: Claude asks you the questions and offers the choices.
4. **The session.** Claude opens the campaign's first session and starts the story. Opening the session also hands Claude its instructions as the game master: how to run the game, the rules of the system and your campaign's settings.

You can have several campaigns. To go back to one, ask Claude to continue it by name.

## Playing

Claude starts each session with an opening: where you are and what is going on. Then tell it what your character does, in plain words: "I sneak up to the door and listen", "I ask the innkeeper about the missing caravan", "I attack the goblin with my longsword".

You do not have to ask for dice rolls or rules. For each of your messages Claude starts a turn in Storywarden, lets Storywarden roll the dice and apply the rules, and saves what happened before it answers you. All of that happens on its own. You see it as small Storywarden blocks in the chat, one for each thing Claude asked Storywarden to do. Claude never picks what the dice show for a check, a save, an attack or a free roll: Storywarden rolls them itself. Initiative scores and damage amounts are still numbers Claude gives.

Some things you can ask for at any time:

- "What does the Bless spell do?" or "How does grappling work?": Claude looks it up in the game's rules.
- "Show me my character": your hit points, equipment and spells.
- "Save a checkpoint called before the bridge": a named save point in the campaign's history.

**A new chat carries on.** Storywarden keeps the story, not the chat. In a new chat, ask Claude to continue your campaign: it opens the campaign's session again, which gives it back its game master's instructions and the story so far, and picks up where you stopped with a short reminder of what happened. Claude does this at the start of every chat. It also helps when a chat gets very long and Claude starts to lose track of the game.

## Ending A Session

When you want to stop, say so: "Let's end the session here." Claude wraps the session up with a short look back, and Storywarden closes it. The next time you play, a new session of the same campaign starts.

If you close the chat without ending the session, nothing is lost: the session stays open, and you can continue it in a new chat.

If Claude cannot open your campaign's session, for example because something in its saved data is broken, the session stays open and every new try fails the same way. Then ask Claude to end that session without a wrap-up. Claude Desktop may ask you to confirm first. The session ends at once, with no look back, and the next session of the campaign can start.

## What Stays Hidden, And What Does Not

Some rolls are secret, as at a real table: whether you notice an ambush, or how hard a lock is to pick. Claude is told never to tell you those numbers, and only to describe what your character notices.

But Claude Desktop can show you everything in its Storywarden blocks. If you open one, you can see what Claude sent and what Storywarden answered, secret rolls included. Storywarden marks a secret roll as meant for Claude only, but it also sends the same answer in a second form that cannot carry that mark, so whether you see it is up to Claude Desktop. Leave the blocks closed if you want to keep the surprises.

Only Storywarden's terminal app keeps secret rolls truly secret, because there the player never sees what the game master's tools return.

As the campaign's owner you can also look at the secret rolls on purpose: ask Claude for the session's audit, or to explain one of its turns. That shows everything that was hidden in the session that is open, and every dice roll, secret or not, and only in that one session. So ask for it at the end of a session, before you end it: once the session is wrapped up, the next one starts with an empty audit.

## Campaign Settings And Kid Safety

Each campaign has settings, such as its tone and how careful the game is with young players. The campaign's owner can ask Claude to show them, compare versions or change them: "As the campaign's owner, show me the campaign settings." A change takes effect from the next turn. Claude changes settings only when the owner asks for it, and Claude Desktop may ask you to confirm before each change.

**Kid safety.** The kid safety level is `standard`, `cautious` or `strict`. Every new campaign starts at `standard`, a `kids` campaign too. Before you play with children, raise it, once the campaign's session is open: "As the campaign's owner, raise the kid safety level to strict and make it active." Claude writes the new settings and makes them active from the next turn. In Storywarden's terminal app the owner does the same with `/policy set tone.kidSafetyLevel strict`, then `/policy activate` with the version number it reports.

The level can only go up from the chat, never down, and Claude cannot switch back to an older, less careful version of the settings either. That way nobody in the chat, a child included, can talk Claude into a less careful game. To lower it, the owner uses the terminal app (`/policy set tone.kidSafetyLevel standard`, then `/policy activate`), or edits the active settings file in the `Storywarden` folder: `campaigns/<campaign id>/policy/policy.v<N>.yaml`, where N is the active version that "show me the campaign settings" names.

What was written earlier in the story, such as a scene, a note or the recap, cannot change the settings either. Claude's GM instructions say that the campaign's play mode and settings come before anything written during play. That is an instruction to Claude, not a lock like the one on the kid safety level, so if the tone drifts, tell Claude.

## Where Your Data Lives

Storywarden keeps your campaigns in a folder named `Storywarden`:

- **Mac:** `~/Library/Application Support/Storywarden`. To open it, choose Go > Go to Folder in Finder and paste that path.
- **Windows:** `%APPDATA%\Storywarden`. To open it, paste that path into the address bar of File Explorer. This is where it should be; nobody has checked it on Windows yet. If you installed Claude Desktop from the Microsoft Store or with WinGet, Windows may keep the folder under `%LOCALAPPDATA%\Packages\` instead, in the folder whose name starts with `Claude_`, under `LocalCache\Roaming\Storywarden`.

Inside are the campaign database, `storywarden.sqlite`, and a `campaigns` folder with each campaign's settings. While Claude Desktop runs Storywarden you may also see `storywarden.sqlite-wal` and `storywarden.sqlite-shm`: they belong to the database while it is in use.

The extension itself sits in another folder, which Claude Desktop replaces whenever you update or reinstall Storywarden. Storywarden never saves anything there.

### Backing Up

1. Quit Claude Desktop completely, so that Storywarden stops and the database is saved whole. On a Mac choose Claude > Quit Claude; closing the window is not enough. On Windows, quit it from its menu or from its icon next to the clock.
2. Copy the whole `Storywarden` folder to a safe place, such as a backup drive.

To restore a backup, quit Claude Desktop completely, then put the copied `Storywarden` folder back where it was, replacing the one there.

## Play One Campaign In One Place At A Time

Storywarden's terminal app uses the same `Storywarden` folder, so you can play the same campaigns there too. But do not play one campaign from two places at once: not in the terminal app while Claude Desktop is running, and not in two Claude chats at the same time. Storywarden keeps one session open per campaign, and two places playing it at once mix their turns up.

Claude Desktop keeps Storywarden running for as long as Claude Desktop itself runs, even with no chat open. Quit Claude Desktop completely before you play in the terminal app.

## Removing Storywarden

In Settings > Extensions, choose Storywarden and uninstall it. That removes the extension, not your campaigns: the `Storywarden` folder stays. Delete that folder too if you want your campaigns gone.

## When Something Goes Wrong

- **Claude does not seem to know Storywarden.** Check in Settings > Extensions that Storywarden is switched on, then start a new chat.
- **Storywarden does not start, or a message says it needs a newer Node.js.** Turn "Use built-in Node.js for MCP" back on (Settings > Extensions > Advanced settings) and restart Claude Desktop.
- **Claude says no session is open.** Ask it to open your campaign's session.
- **Claude forgets the rules of the game in a long chat.** Start a new chat and ask it to continue your campaign.
- **You want to report a problem.** Claude Desktop's logs say what happened. On a Mac they are in `~/Library/Logs/Claude`: `mcp.log`, and a file whose name starts with `mcp-server-` and names Storywarden. On Windows they should be in `%APPDATA%\Claude\logs`, or under `%LOCALAPPDATA%\Packages\` for the Microsoft Store or WinGet install, as for the data folder above.
