import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OutputBundle, Plugin } from 'rolldown';
import { z } from 'zod';

/** The file `thirdPartyNotices()` writes next to a bundle that includes npm packages. */
export const THIRD_PARTY_NOTICES_FILE = 'THIRD_PARTY_NOTICES.md';

/**
 * The standard text of each license that a bundled package declares without shipping a license
 * file, as `<SPDX id>.txt`, copied word for word from the license's steward.
 */
const STANDARD_TEXTS = new URL('licenses/', import.meta.url);

/** The path of a module under the last `node_modules`, up to its package's folder. */
const PACKAGE_ROOT = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/;
/**
 * The files of a package the notices quote: any whose name names a license, `COPYING` or a notice,
 * such as `LICENSE.txt`, `THIRD-PARTY-LICENSE`, `NOTICE` or `CopyrightNotice.txt`. Apache-2.0 asks
 * anyone who passes a package on to keep its notices.
 */
const QUOTED_FILE = /licen[cs]e|copying|notice/i;
/** The package's own license, among the quoted files: `LICENSE`, `LICENCE` or `COPYING` first. */
const LICENSE_FILE = /^(?:licen[cs]e|copying)/i;
/** The prefix of a virtual module's id: code that rolldown writes into the bundle itself. */
const VIRTUAL = '\0';
/** Rolldown's own runtime, which it writes into a bundle that needs it: `\0rolldown/runtime.js`. */
const ROLLDOWN_MODULE = `${VIRTUAL}rolldown/`;
/**
 * A helper that rolldown writes into the bundle from a package it embeds, after the `\0`: the
 * package and its version, with `+` for the scope's `/`, as in
 * `\0@oxc-project+runtime@0.160.0/helpers/esm/decorate.js`.
 */
const EMBEDDED_HELPER = /^((?:@[^+/]+\+)?[^@/]+)@([^/]+)\//;
/** A single SPDX license id, the only value that may name a file in `licenses/`. */
const SPDX_ID = /^[A-Za-z0-9.+-]+$/;

const packageManifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  license: z.string().optional()
});

/** A file of a package that holds its license or a notice, by its name in the package's folder. */
export type LicenseFile = { name: string; text: string };

/**
 * A package whose code rolldown writes into the bundle itself, by its name, and by the version the
 * module's id names, if any.
 */
export type EmbeddedPackage = { name: string; version: string | undefined };

/** What the notices say about one package. */
export type PackageNotice = {
  name: string;
  version: string;
  /** The license that the package's `package.json` declares: an SPDX expression. */
  license: string;
  /** The license and notice files the package ships, sorted by name. */
  files: LicenseFile[];
  /** The standard text of `license` when the package ships no license file, otherwise `null`. */
  standardText: string | null;
};

/**
 * The folder of the npm package a bundled module comes from: the module's path up to the package's
 * folder under the last `node_modules`, so a package nested in another's `node_modules` counts as
 * its own. `undefined` for the workspace's own code, which rolldown reaches by its real path outside
 * `node_modules`, and for a virtual module, whose id starts with `\0` (`embeddedPackageOf`).
 */
export function packageRootOf(moduleId: string): string | undefined {
  return moduleId.startsWith(VIRTUAL) ? undefined : PACKAGE_ROOT.exec(moduleId)?.[1];
}

/**
 * The package a virtual module comes from: code that rolldown writes into the bundle itself rather
 * than reads from a file. Rolldown's runtime is rolldown's own; the decorator helpers come from
 * `@oxc-project/runtime`, which rolldown embeds. A virtual module of any other kind fails the
 * build, since the notices could not name its package.
 */
export function embeddedPackageOf(moduleId: string): EmbeddedPackage {
  if (moduleId.startsWith(ROLLDOWN_MODULE)) {
    return { name: 'rolldown', version: undefined };
  }

  const helper = moduleId.startsWith(VIRTUAL) ? EMBEDDED_HELPER.exec(moduleId.slice(1)) : null;

  if (helper === null) {
    throw new Error(
      `The bundle includes the virtual module ${JSON.stringify(moduleId)}, and the notices cannot ` +
        'tell which package it comes from. Teach embeddedPackageOf in ' +
        'tools/build/third-party-notices.ts to name its package.'
    );
  }

  return { name: helper[1].replace('+', '/'), version: helper[2] };
}

/** A text as the notices quote it: `\n` line ends, no blank lines before it, no space after it. */
function normalized(text: string): string {
  return text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^(?:[ \t]*\n)+/, '')
    .trimEnd();
}

function readText(file: string | URL): string {
  return normalized(readFileSync(file, 'utf8'));
}

/** The standard text of `license`, for a package that ships no license file. */
function standardTextOf(license: string, label: string): string {
  const file = SPDX_ID.test(license) ? new URL(`${license}.txt`, STANDARD_TEXTS) : undefined;

  if (file === undefined || !existsSync(file)) {
    throw new Error(
      `${label} ships no license file, and tools/build/licenses/ holds no standard text of its ` +
        `license, "${license}". Add the license's standard text there as <SPDX id>.txt.`
    );
  }

  return readText(file);
}

function readManifest(root: string) {
  return packageManifestSchema.parse(
    JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  );
}

/**
 * The notice of the package in `root`: its name, version and declared license from its
 * `package.json`, and the license and notice files in its folder. A package that ships no license
 * file gets the standard text of its license; one that declares no license, or whose license has
 * no standard text in `licenses/`, fails the build, so no package goes out without its notice.
 */
export function readPackageNotice(root: string): PackageNotice {
  const { name, version, license } = readManifest(root);
  const label = `${name} ${version} (${root})`;

  if (license === undefined) {
    throw new Error(`${label} declares no license in its package.json.`);
  }

  const names = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((file) => QUOTED_FILE.test(file))
    .sort();

  return {
    name,
    version,
    license,
    files: names.map((file) => ({ name: file, text: readText(path.join(root, file)) })),
    standardText: names.some((file) => LICENSE_FILE.test(file))
      ? null
      : standardTextOf(license, label)
  };
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The folder of `name` as installed for the build: the first `node_modules/<name>` above this
 * file, as Node finds a package.
 */
function installedPackageRoot(name: string): string | undefined {
  for (let dir = path.dirname(fileURLToPath(import.meta.url)); ; dir = path.dirname(dir)) {
    const root = path.join(dir, 'node_modules', name);

    if (existsSync(path.join(root, 'package.json'))) {
      return root;
    }
    if (path.dirname(dir) === dir) {
      return undefined;
    }
  }
}

/**
 * The installed folder of the package a virtual module comes from, which must be the version the
 * module's id names, so the notices quote the license files of the code the bundle includes. Its
 * error names the command that installs that version.
 */
function embeddedPackageRoot(moduleId: string): string {
  const { name, version } = embeddedPackageOf(moduleId);
  const root = installedPackageRoot(name);
  const installed = root === undefined ? undefined : readManifest(root).version;

  if (root === undefined || (version !== undefined && installed !== version)) {
    const label = version === undefined ? name : `${name} ${version}`;
    const found =
      installed === undefined ? 'it is not installed' : `node_modules holds ${name} ${installed}`;

    throw new Error(
      `The bundle includes code of ${label}, which rolldown embeds, but ${found}. Run: ` +
        `npm install --save-dev --save-exact ${version === undefined ? name : `${name}@${version}`}`
    );
  }

  return root;
}

/**
 * The notice of every npm package that the modules come from, the packages rolldown embeds
 * included, one per name and version, sorted by name, then by version as text.
 */
export function collectPackageNotices(moduleIds: Iterable<string>): PackageNotice[] {
  const roots = new Set<string>();

  for (const id of moduleIds) {
    const root = id.startsWith(VIRTUAL) ? embeddedPackageRoot(id) : packageRootOf(id);

    if (root !== undefined) {
      roots.add(root);
    }
  }

  // The same name and version in two folders is the same package: keep the first folder's.
  const notices = new Map<string, PackageNotice>();

  for (const root of [...roots].sort(compareText)) {
    const notice = readPackageNotice(root);
    const key = `${notice.name}@${notice.version}`;

    if (!notices.has(key)) {
      notices.set(key, notice);
    }
  }

  return [...notices.values()].sort(
    (a, b) => compareText(a.name, b.name) || compareText(a.version, b.version)
  );
}

/** `text` in a fenced block whose fence is longer than any run of backticks inside it. */
function fenced(text: string): string {
  const longestRun = Math.max(0, ...Array.from(text.matchAll(/`+/g), ([run]) => run.length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));

  return `${fence}text\n${text}\n${fence}`;
}

function packageSection(notice: PackageNotice): string[] {
  return [
    `### ${notice.name} ${notice.version}`,
    `License: ${notice.license}`,
    ...(notice.standardText === null
      ? []
      : [
          `The package ships no license file. The standard text of ${notice.license}:`,
          fenced(notice.standardText)
        ]),
    ...notice.files.flatMap((file) => [`\`${file.name}\`:`, fenced(file.text)])
  ];
}

/**
 * `THIRD_PARTY_NOTICES.md`: a list of the packages, then a section for each with its license's
 * texts. The same packages always give the same file, so a rebuild changes it only when the
 * bundle's packages change.
 */
export function formatThirdPartyNotices(packages: readonly PackageNotice[]): string {
  const blocks = [
    '# Third-party notices',
    '## npm packages',
    'The bundle includes code from the npm packages below, the code that rolldown writes into it ' +
      'included. Each one is under its own license: its section names the license that its ' +
      '`package.json` declares and quotes the license and notice files the package ships, or the ' +
      'standard text of its license when it ships no license file.',
    packages.map((notice) => `- ${notice.name} ${notice.version}: ${notice.license}`).join('\n'),
    ...packages.flatMap(packageSection)
  ];

  return `${blocks.join('\n\n')}\n`;
}

/** The modules whose code the chunks include: tree shaking can leave a module with none. */
function* renderedModuleIds(bundle: OutputBundle): Generator<string> {
  for (const output of Object.values(bundle)) {
    if (output.type === 'chunk') {
      for (const [id, module] of Object.entries(output.modules)) {
        if (module.renderedLength > 0) {
          yield id;
        }
      }
    }
  }
}

/**
 * Writes `THIRD_PARTY_NOTICES.md` next to the bundle, from the modules the bundle really includes:
 * every npm package whose code is in a chunk, with its version, its license and the license's text,
 * so a new dependency cannot go out without its notice. Rolldown's runtime and the helpers it embeds
 * count too, with the license files of their packages as installed. A bundle without any package's
 * code gets no file.
 */
export function thirdPartyNotices(): Plugin {
  return {
    name: 'storywarden:third-party-notices',
    generateBundle(_options, bundle) {
      const packages = collectPackageNotices(renderedModuleIds(bundle));

      if (packages.length > 0) {
        this.emitFile({
          type: 'asset',
          fileName: THIRD_PARTY_NOTICES_FILE,
          source: formatThirdPartyNotices(packages)
        });
      }
    }
  };
}
