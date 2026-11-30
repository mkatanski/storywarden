import { existsSync, readdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unpackExtension } from '@anthropic-ai/mcpb';
import { afterEach, describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { databaseFileIn, resolveDataDir } from '@storywarden/core/config';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';
import {
  BUILT_MCP_SERVER_ENTRY,
  callTool,
  connectMcpClient,
  createTempDir,
  FIGHTER_TEMPLATE_ID,
  releaseStdioResources
} from './support/mcp-stdio';
import { bundledPackages, embeddedPackages } from './support/server-bundle';

/**
 * The Claude Desktop extension that `@storywarden/mcp-server:pack-extension` packs, which the e2e
 * target packs first. Claude Desktop unpacks the `.mcpb` into a folder of its own and starts the
 * server as the manifest says, with `${__dirname}` replaced by that folder, in the folder `/`, on
 * its built-in Node 24. CI runs these specs on Node 24.15.0 too, the floor the manifest names.
 */

afterEach(releaseStdioResources);

const PACKED_EXTENSION = fileURLToPath(
  new URL('../../mcp-server/extension/dist/storywarden.mcpb', import.meta.url)
);
const REPO_LICENSE = new URL('../../../LICENSE', import.meta.url);

const manifestSchema = z.object({
  version: z.string(),
  server: z.object({
    mcp_config: z.object({ command: z.string(), args: z.array(z.string()) })
  })
});
const systemList = z.object({
  systems: z.array(z.object({ id: z.string(), version: z.string() }))
});
const packageManifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  license: z.string()
});

/** The extension's notices of what it carries under another license than Storywarden's own. */
const NOTICES_FILE = 'THIRD_PARTY_NOTICES.md';

function readJson(file: URL | string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Every file under `dir`, as a sorted list of `/`-separated paths relative to it. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .map((file) => file.split(path.sep).join('/'))
    .sort();
}

/** The names of the folders in `dir`, sorted; files such as a Finder `.DS_Store` do not count. */
function foldersIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** The repository's module folders, as `<id>/<version>` relative to its systems root. */
function repositoryModuleFolders(): string[] {
  return foldersIn(REPO_SYSTEMS_ROOT).flatMap((id) =>
    foldersIn(path.join(REPO_SYSTEMS_ROOT, id)).map((version) => `${id}/${version}`)
  );
}

/** The repository's system modules, as `<id>@<version>`. */
function repositoryModules(): string[] {
  return repositoryModuleFolders()
    .map((folder) => folder.replace('/', '@'))
    .sort();
}

/** The repository's module folders with a `LICENSE` of their own, as `<id>/<version>`. */
function modulesWithOwnLicense(): string[] {
  return repositoryModuleFolders().filter((folder) =>
    existsSync(path.join(REPO_SYSTEMS_ROOT, folder, 'LICENSE'))
  );
}

/** The name and version of each package the notices quote, in their order. */
function noticedPackages(notices: string): string[] {
  return Array.from(notices.matchAll(/^### (.+)\n\nLicense: /gm), ([, heading]) => heading);
}

/**
 * The packed extension, unpacked into a temporary folder as Claude Desktop unpacks it. The folder's
 * real path, as Desktop's own folder is: the temporary folder itself may lie behind a symbolic link.
 */
async function unpackedExtension(): Promise<string> {
  const dir = realpathSync(await createTempDir('storywarden-extension-'));

  expect(await unpackExtension({ mcpbPath: PACKED_EXTENSION, outputDir: dir, silent: true })).toBe(
    true
  );

  return dir;
}

/**
 * Starts the unpacked extension's server as Claude Desktop does: the manifest's command and
 * arguments with `${__dirname}` replaced by the extension's folder, the folder `/`, and here a home
 * folder of its own. The command is `node`, which the current Node stands for.
 */
async function startAsClaudeDesktop(extensionDir: string) {
  const manifest = manifestSchema.parse(readJson(path.join(extensionDir, 'manifest.json')));
  const { args } = manifest.server.mcp_config;
  const homeDir = await createTempDir('storywarden-extension-home-');
  const client = await connectMcpClient(
    {
      command: process.execPath,
      args: args.map((arg) => arg.replaceAll('${__dirname}', extensionDir))
    },
    { cwd: '/', env: { HOME: homeDir } }
  );

  return {
    client,
    manifestVersion: manifest.version,
    dataDir: resolveDataDir({}, { platform: process.platform, homeDir })
  };
}

describe('the Claude Desktop extension', () => {
  it('declares a Node server on the Node floor of engines, with no setting to fill in', async () => {
    const manifest = readJson(path.join(await unpackedExtension(), 'manifest.json'));
    const { version, license } = readJson(
      new URL('../../mcp-server/package.json', import.meta.url)
    ) as { version: string; license: string };
    const { engines } = readJson(new URL('../../../package.json', import.meta.url)) as {
      engines: { node: string };
    };

    expect(manifest).toMatchObject({
      manifest_version: '0.3',
      name: 'storywarden',
      version,
      license,
      icon: 'icon.png',
      server: {
        type: 'node',
        entry_point: 'server/main.js',
        mcp_config: {
          command: 'node',
          args: ['${__dirname}/server/main.js', '--systems-root', '${__dirname}/systems']
        }
      },
      compatibility: { platforms: ['darwin', 'win32'], runtimes: { node: engines.node } }
    });
    expect(manifest).not.toHaveProperty('user_config');
  });

  it('carries the server bundle without source maps, the system modules without examples, and a 512x512 icon', async () => {
    const extensionDir = await unpackedExtension();
    const files = filesUnder(extensionDir);
    // The bundle's notices go to the extension's top level, into its own.
    const bundle = filesUnder(path.dirname(BUILT_MCP_SERVER_ENTRY)).filter(
      (file) => !file.endsWith('.map') && file !== NOTICES_FILE
    );

    expect(files.filter((file) => !/^(server|systems)\//.test(file))).toEqual([
      'LICENSE',
      NOTICES_FILE,
      'icon.png',
      'manifest.json'
    ]);
    expect(files.filter((file) => file.startsWith('server/'))).toEqual(
      bundle.map((file) => `server/${file}`)
    );
    expect(existsSync(path.join(REPO_SYSTEMS_ROOT, 'reference-adventure/0.1.0/examples'))).toBe(
      true
    );
    expect(files.filter((file) => file.split('/')[3] === 'examples')).toEqual([]);

    const icon = readFileSync(path.join(extensionDir, 'icon.png'));
    expect(icon.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect([icon.readUInt32BE(16), icon.readUInt32BE(20)]).toEqual([512, 512]);
  });

  it('carries the notices of every npm package in the server bundle and of the modules with a license of their own', async () => {
    const notices = readFileSync(path.join(await unpackedExtension(), NOTICES_FILE), 'utf8');
    const packages = [...bundledPackages(), ...embeddedPackages()].map(({ folder }) =>
      packageManifestSchema.parse(readJson(path.join(folder, 'package.json')))
    );

    // The source maps and the chunks were read: the server's own packages are among them, and the
    // packages of the code rolldown writes into the bundle.
    expect(packages.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        '@modelcontextprotocol/sdk',
        'drizzle-orm',
        'rolldown',
        '@oxc-project/runtime'
      ])
    );
    // One notice per name and version, whichever folders the bundle took the package from.
    expect(noticedPackages(notices).sort()).toEqual(
      [...new Set(packages.map(({ name, version }) => `${name} ${version}`))].sort()
    );
    for (const { name, version, license } of packages) {
      expect(notices).toContain(`### ${name} ${version}\n\nLicense: ${license}\n`);
    }
    for (const folder of modulesWithOwnLicense()) {
      expect(notices).toContain(`\`systems/${folder}/LICENSE\``);
    }
    expect(notices).toContain(
      '- `systems/srd5e-basic/1.0.0/`: the Creative Commons Attribution 4.0 International License ' +
        '(CC-BY-4.0), in `systems/srd5e-basic/1.0.0/LICENSE`'
    );
  });

  it('carries the code license with its Required Notice, and every module with a LICENSE of its own that LICENSE and its README', async () => {
    const extensionDir = await unpackedExtension();
    const license = readFileSync(path.join(extensionDir, 'LICENSE'), 'utf8');

    expect(license).toBe(readFileSync(REPO_LICENSE, 'utf8'));
    expect(license.split('\n')[0]).toBe('# PolyForm Shield License 1.0.0');
    expect(license).toMatch(/^Required Notice: Copyright .+$/m);

    const licensedModules = modulesWithOwnLicense();
    expect(licensedModules).not.toEqual([]);
    for (const folder of licensedModules) {
      for (const file of [`${folder}/LICENSE`, `${folder}/README.md`]) {
        expect(readFileSync(path.join(extensionDir, 'systems', file), 'utf8')).toBe(
          readFileSync(path.join(REPO_SYSTEMS_ROOT, file), 'utf8')
        );
      }
    }
  });

  it('starts as Claude Desktop starts it and plays from the data directory, writing nothing into its folder', async () => {
    const extensionDir = await unpackedExtension();
    const before = filesUnder(extensionDir);
    const { client, manifestVersion, dataDir } = await startAsClaudeDesktop(extensionDir);

    // The server reports the version the manifest declares: both come from its package.json.
    expect(client.getServerVersion()).toMatchObject({
      name: 'storywarden',
      version: manifestVersion
    });
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(['list_systems', 'create_campaign', 'open_session', 'resolve_check'])
    );
    const { systems } = systemList.parse(await callTool(client, 'list_systems', {}));
    expect(systems.map(({ id, version }) => `${id}@${version}`).sort()).toEqual(
      repositoryModules()
    );

    await callTool(client, 'create_campaign', {
      systemId: 'srd5e-basic',
      systemVersion: '1.0.0',
      name: 'Briarwood',
      playMode: 'solo'
    });
    await callTool(client, 'import_character', { templateId: FIGHTER_TEMPLATE_ID });
    await callTool(client, 'open_session', {});
    await client.close();

    expect(existsSync(databaseFileIn(dataDir))).toBe(true);
    expect(filesUnder(extensionDir)).toEqual(before);
  });

  it('starts from an extension folder reached through a symbolic link', async () => {
    const link = path.join(await createTempDir('storywarden-extension-link-'), 'storywarden');
    symlinkSync(await unpackedExtension(), link, 'dir');

    const { client } = await startAsClaudeDesktop(link);

    await expect(callTool(client, 'list_systems', {})).resolves.toMatchObject({
      systems: expect.arrayContaining([expect.objectContaining({ id: 'srd5e-basic' })])
    });
  });
});
