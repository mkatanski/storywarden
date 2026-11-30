import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Assembles the MCP server's Claude Desktop extension in `extension/dist/storywarden/`, which the
 * `pack-extension` target then packs with `mcpb pack` into `extension/dist/storywarden.mcpb`. It
 * holds the manifest, the icon, the repository's `LICENSE`, the server bundle that `build` wrote to
 * `dist/` with its migrations, and the system modules without their authoring-only `examples/`.
 * Node runs this file as it is, with its types stripped.
 *
 * Claude Desktop unpacks the extension into a folder of its own and replaces that folder on every
 * update, so the server writes nothing there: it opens the database in the player's data
 * directory, which it finds by itself. `docs/claude-desktop-extension.md` explains each choice.
 */

const APP_ROOT = new URL('../', import.meta.url);
const WORKSPACE_ROOT = new URL('../../../', import.meta.url);
const SERVER_BUNDLE = new URL('dist/', APP_ROOT);
const SYSTEMS = new URL('systems/', WORKSPACE_ROOT);
const LICENSE = new URL('LICENSE', WORKSPACE_ROOT);
const OUTPUT = new URL('dist/', import.meta.url);
const EXTENSION = new URL('storywarden/', OUTPUT);

const PLAYER_GUIDE =
  'https://github.com/mkatanski/storywarden/blob/main/docs/playing-in-claude-desktop.md';

function readPackageJson(folder: URL): unknown {
  return JSON.parse(readFileSync(new URL('package.json', folder), 'utf8'));
}

/**
 * The manifest, in MCPB manifest version 0.3, which `mcpb pack` validates. The extension's version
 * is the MCP server's, and the Node it asks for is the floor of `engines`: Claude Desktop's own
 * Node, 24.22 today, satisfies it, so Desktop keeps running the server on that Node. The server
 * needs no setting from the player, so there is no `user_config` and installing takes one click.
 * `${__dirname}` is the folder Desktop unpacked the extension into. The `license` is the server's,
 * `SEE LICENSE IN LICENSE`: the PolyForm Shield License 1.0.0 has no SPDX id, and the extension
 * carries `LICENSE` at its top level, as the license asks of anyone who passes the software on.
 */
function buildManifest() {
  const { version, license } = readPackageJson(APP_ROOT) as { version: string; license: string };
  const { engines } = readPackageJson(WORKSPACE_ROOT) as { engines: { node: string } };

  return {
    manifest_version: '0.3',
    name: 'storywarden',
    display_name: 'Storywarden',
    version,
    description:
      'Play tabletop role-playing games in your chat: Claude is the game master, and Storywarden ' +
      'keeps the dice, the rules, your characters and the story on your computer.',
    long_description: [
      'Storywarden turns Claude into the game master of a tabletop role-playing campaign. Claude ' +
        'narrates, plays the world and asks what you do; Storywarden rolls the dice, applies the ' +
        'rules and keeps the characters, the scene and the story so far. Everything is saved in a ' +
        'Storywarden folder on your computer, so a campaign carries on from one chat to the next.',
      'Ask Claude to start a game with Storywarden: it helps you create a campaign and a ' +
        'character, opens a session and plays. Tell it when you want to stop, and it wraps the ' +
        'session up.',
      `Storywarden calls no online service of its own. The player guide: ${PLAYER_GUIDE}`
    ].join('\n\n'),
    author: { name: 'Storywarden' },
    repository: { type: 'git', url: 'https://github.com/mkatanski/storywarden' },
    license,
    documentation: PLAYER_GUIDE,
    icon: 'icon.png',
    server: {
      type: 'node',
      entry_point: 'server/main.js',
      mcp_config: {
        command: 'node',
        // The server finds the system modules from its bundle only in the repository's layout
        // (`apps/mcp-server/dist/`), so the extension names its own folder of them.
        args: ['${__dirname}/server/main.js', '--systems-root', '${__dirname}/systems']
      }
    },
    keywords: ['tabletop', 'role-playing', 'rpg', 'game master', 'dice'],
    compatibility: {
      platforms: ['darwin', 'win32'],
      runtimes: { node: engines.node }
    }
  };
}

/**
 * The server bundle into `server/`: `main.js`, the chunks it imports and the migrations next to
 * them, where the database code looks for them. Source maps stay out: they double the size.
 */
function copyServer(): void {
  const server = new URL('server/', EXTENSION);

  mkdirSync(server, { recursive: true });
  for (const file of readdirSync(SERVER_BUNDLE).filter((name) => name.endsWith('.js'))) {
    cpSync(new URL(file, SERVER_BUNDLE), new URL(file, server));
  }
  cpSync(new URL('migrations/', SERVER_BUNDLE), new URL('migrations/', server), {
    recursive: true
  });
}

/** Whether `source` is a module's authoring-only folder, `systems/<id>/<version>/examples`. */
function isModuleExamples(source: string): boolean {
  const segments = path.relative(fileURLToPath(SYSTEMS), source).split(path.sep);

  return segments.length === 3 && segments[2] === 'examples';
}

rmSync(OUTPUT, { recursive: true, force: true });
copyServer();
cpSync(SYSTEMS, new URL('systems/', EXTENSION), {
  recursive: true,
  filter: (source) => !isModuleExamples(source)
});
cpSync(new URL('icon.png', import.meta.url), new URL('icon.png', EXTENSION));
cpSync(LICENSE, new URL('LICENSE', EXTENSION));
writeFileSync(new URL('manifest.json', EXTENSION), `${JSON.stringify(buildManifest(), null, 2)}\n`);
