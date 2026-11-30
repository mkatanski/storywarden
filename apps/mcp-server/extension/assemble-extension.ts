import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Assembles the MCP server's Claude Desktop extension in `extension/dist/storywarden/`, which the
 * `pack-extension` target then packs with `mcpb pack` into `extension/dist/storywarden.mcpb`. It
 * holds the manifest, the icon, the repository's `LICENSE`, the server bundle that `build` wrote to
 * `dist/` with its migrations, the system modules without their authoring-only `examples/`, and
 * `THIRD_PARTY_NOTICES.md`. Node runs this file as it is, with its types stripped.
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
/** The notices of the npm packages in the server bundle, which `build` wrote next to it. */
const BUNDLE_NOTICES = new URL('THIRD_PARTY_NOTICES.md', SERVER_BUNDLE);
const NOTICES_TITLE = '# Third-party notices';

/**
 * The license of a system module that carries a `LICENSE` of its own, by the first line of that
 * file: the title of the license's legal code.
 */
const MODULE_LICENSES = new Map([
  [
    'Attribution 4.0 International',
    'the Creative Commons Attribution 4.0 International License (CC-BY-4.0)'
  ]
]);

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

/** The module version folders under `systems/` with a `LICENSE` of their own, as `<id>/<version>`. */
function modulesWithOwnLicense(): string[] {
  return readdirSync(SYSTEMS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((system) =>
      readdirSync(new URL(`${system.name}/`, SYSTEMS), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((version) => `${system.name}/${version.name}`)
    )
    .filter((folder) => existsSync(new URL(`${folder}/LICENSE`, SYSTEMS)))
    .sort();
}

/**
 * The notices' section on the system modules: they are under Storywarden's license, except a module
 * that includes material under another license, which carries that license in its version folder
 * (`systems/README.md`, "Licenses"). It names each such module and its license.
 */
function systemModulesSection(): string {
  const licensed = modulesWithOwnLicense().map((folder) => {
    const file = `systems/${folder}/LICENSE`;
    const [title = ''] = readFileSync(new URL(`${folder}/LICENSE`, SYSTEMS), 'utf8').split('\n', 1);
    const license = MODULE_LICENSES.get(title.trim());

    if (license === undefined) {
      throw new Error(
        `${file} starts with "${title.trim()}", a license this script cannot name: add it to MODULE_LICENSES.`
      );
    }

    return `- \`systems/${folder}/\`: ${license}, in \`${file}\``;
  });
  const rule = 'The system modules in `systems/` are under the license in `LICENSE`';

  return licensed.length === 0
    ? `## System modules\n\n${rule}.`
    : [
        '## System modules',
        `${rule}, except the ones below. Each includes material under another license, and ` +
          'carries that license, with any notice it asks for, in its own folder.',
        licensed.join('\n')
      ].join('\n\n');
}

/**
 * `THIRD_PARTY_NOTICES.md`, next to `LICENSE`: what the extension carries under a license other
 * than Storywarden's own. The system modules with a license of their own come first, then the
 * npm packages in the server bundle, whose notices `build` wrote from the modules the bundle
 * includes (`tools/build/third-party-notices.ts`).
 */
function buildNotices(): string {
  const bundleNotices = readFileSync(BUNDLE_NOTICES, 'utf8');

  if (!bundleNotices.startsWith(`${NOTICES_TITLE}\n\n`)) {
    throw new Error(`${fileURLToPath(BUNDLE_NOTICES)} does not start with "${NOTICES_TITLE}".`);
  }

  return [
    NOTICES_TITLE,
    "Storywarden's own code is under the license in `LICENSE`. The extension also carries the " +
      'work of others, each under its own license: system modules, and the npm packages that ' +
      'its server, in `server/`, includes.',
    systemModulesSection(),
    bundleNotices.slice(`${NOTICES_TITLE}\n\n`.length)
  ].join('\n\n');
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
writeFileSync(new URL('THIRD_PARTY_NOTICES.md', EXTENSION), buildNotices());
