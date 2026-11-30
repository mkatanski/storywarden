import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type OutputAsset, rolldown, VERSION as ROLLDOWN_VERSION } from 'rolldown';
import { afterAll, describe, expect, it } from 'vitest';
import {
  collectPackageNotices,
  embeddedPackageOf,
  formatThirdPartyNotices,
  packageRootOf,
  readPackageNotice,
  THIRD_PARTY_NOTICES_FILE,
  thirdPartyNotices,
  type PackageNotice
} from './third-party-notices.ts';

const APACHE_2_0 = readFileSync(new URL('licenses/Apache-2.0.txt', import.meta.url), 'utf8');

/** The version of the Oxc helpers installed for the build, which rolldown's must match. */
const { version: OXC_RUNTIME_VERSION } = JSON.parse(
  readFileSync(
    new URL('../../node_modules/@oxc-project/runtime/package.json', import.meta.url),
    'utf8'
  )
) as { version: string };

/** A workspace in a temporary folder: its own code in `src/` and its packages in `node_modules/`. */
const workspace = realpathSync(mkdtempSync(path.join(tmpdir(), 'storywarden-notices-')));

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

function manifest(name: string, version: string, license?: string): string {
  return JSON.stringify({ name, version, license, type: 'module', main: 'index.js' });
}

function write(files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(workspace, file);

    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}

/** The path of `file` in the workspace. */
function at(file: string): string {
  return path.join(workspace, file);
}

write({
  // `unused` is tree-shaken away. `hollow` keeps a module in the bundle without any of its code,
  // because the module imports `side`, whose code runs on import. `cjs` is CommonJS, which brings
  // in rolldown's runtime.
  'src/main.js': [
    "import { alpha } from 'alpha';",
    "import { beta } from '@scope/beta';",
    "import { cjs } from 'cjs';",
    "import { gamma } from 'gamma';",
    "import { hollow } from 'hollow';",
    "import { unused } from 'unused';",
    'console.log(alpha(), beta(), cjs(), gamma());'
  ].join('\n'),
  'src/own.js': 'console.log("only the workspace\'s own code");',

  'node_modules/alpha/package.json': manifest('alpha', '1.0.0', 'MIT'),
  'node_modules/alpha/index.js': "export function alpha() { return 'alpha'; }",
  'node_modules/alpha/LICENSE': '\r\n\r\nMIT License\r\n\r\nCopyright alpha\r\n\r\n',

  'node_modules/@scope/beta/package.json': manifest('@scope/beta', '2.0.0', 'ISC'),
  'node_modules/@scope/beta/index.js':
    "import { alpha } from 'alpha';\nexport function beta() { return alpha(); }",
  'node_modules/@scope/beta/license.md': 'ISC License\n\nCopyright beta\n',
  'node_modules/@scope/beta/NOTICE': 'Beta includes alpha.\n',
  'node_modules/@scope/beta/CopyrightNotice.txt': 'Copyright beta authors\n',
  'node_modules/@scope/beta/README.md': 'Beta\n',
  'node_modules/@scope/beta/node_modules/alpha/package.json': manifest('alpha', '0.9.0', 'MIT'),
  'node_modules/@scope/beta/node_modules/alpha/index.js':
    "export function alpha() { return 'old alpha'; }",
  'node_modules/@scope/beta/node_modules/alpha/LICENSE': 'MIT License\n\nCopyright old alpha\n',

  'node_modules/gamma/package.json': manifest('gamma', '3.0.0', 'Apache-2.0'),
  'node_modules/gamma/index.js': "export function gamma() { return 'gamma'; }",

  'node_modules/delta/package.json': manifest('delta', '4.0.0', 'Apache-2.0'),
  'node_modules/delta/NOTICE': 'Delta\nCopyright delta\n',
  'node_modules/delta/THIRD-PARTY-LICENSE': 'Delta includes epsilon, under MIT.\n',

  'node_modules/cjs/package.json': JSON.stringify({
    name: 'cjs',
    version: '11.0.0',
    license: 'MIT'
  }),
  'node_modules/cjs/index.js': "exports.cjs = function () { return 'cjs'; };",
  'node_modules/cjs/LICENSE': 'MIT License\n',

  'node_modules/unused/package.json': manifest('unused', '5.0.0', 'MIT'),
  'node_modules/unused/index.js': "export function unused() { return 'unused'; }",
  'node_modules/unused/LICENSE': 'MIT License\n',

  'node_modules/hollow/package.json': manifest('hollow', '9.0.0', 'MIT'),
  'node_modules/hollow/index.js': "import 'side';\nexport function hollow() { return 'hollow'; }",
  'node_modules/hollow/LICENSE': 'MIT License\n',
  'node_modules/side/package.json': manifest('side', '10.0.0', 'MIT'),
  'node_modules/side/index.js': "globalThis.side = 'side';",
  'node_modules/side/LICENSE': 'MIT License\n',

  'node_modules/undeclared/package.json': manifest('undeclared', '6.0.0'),
  'node_modules/custom/package.json': manifest('custom', '7.0.0', 'LicenseRef-Custom'),
  'node_modules/either/package.json': manifest('either', '8.0.0', '(MIT OR Apache-2.0)'),

  'vendor/node_modules/alpha/package.json': manifest('alpha', '1.0.0', 'MIT'),
  'vendor/node_modules/alpha/LICENSE': 'MIT License\n\nCopyright alpha\n'
});

function textOf({ source }: OutputAsset): string {
  return typeof source === 'string' ? source : new TextDecoder().decode(source);
}

/** The name and version of each package in the notices, in the order the notices list them. */
function headings(notices: string): string[] {
  return Array.from(notices.matchAll(/^### (.+)\n\nLicense: /gm), ([, heading]) => heading);
}

describe('packageRootOf', () => {
  it('is the folder of the package under the last node_modules, scoped or not', () => {
    expect(packageRootOf('/w/node_modules/zod/v4/core/index.js')).toBe('/w/node_modules/zod');
    expect(packageRootOf('/w/node_modules/@nestjs/core/injector/module.js')).toBe(
      '/w/node_modules/@nestjs/core'
    );
    expect(packageRootOf('/w/node_modules/@scope/beta/node_modules/alpha/index.js')).toBe(
      '/w/node_modules/@scope/beta/node_modules/alpha'
    );
    expect(packageRootOf('C:\\w\\node_modules\\@nestjs\\core\\index.js')).toBe(
      'C:\\w\\node_modules\\@nestjs\\core'
    );
  });

  it("is undefined for the workspace's own code and for the bundler's virtual modules", () => {
    expect(packageRootOf('/w/libs/core/src/index.ts')).toBeUndefined();
    expect(packageRootOf('/w/apps/mcp-server/package.json')).toBeUndefined();
    expect(packageRootOf('\0rolldown/runtime.js')).toBeUndefined();
    expect(packageRootOf('\0@oxc-project+runtime@0.160.0/helpers/esm/decorate.js')).toBeUndefined();
  });
});

describe('readPackageNotice', () => {
  it('reads the declared license and quotes the license and notice files by name, with plain line ends', () => {
    expect(readPackageNotice(at('node_modules/@scope/beta'))).toEqual({
      name: '@scope/beta',
      version: '2.0.0',
      license: 'ISC',
      files: [
        { name: 'CopyrightNotice.txt', text: 'Copyright beta authors' },
        { name: 'NOTICE', text: 'Beta includes alpha.' },
        { name: 'license.md', text: 'ISC License\n\nCopyright beta' }
      ],
      standardText: null
    });
    expect(readPackageNotice(at('node_modules/alpha')).files).toEqual([
      { name: 'LICENSE', text: 'MIT License\n\nCopyright alpha' }
    ]);
  });

  it("gives the license's standard text when the package ships no license of its own", () => {
    const standardText = APACHE_2_0.replace(/^\n+/, '').trimEnd();

    expect(readPackageNotice(at('node_modules/gamma'))).toMatchObject({
      files: [],
      standardText
    });
    // A notice, or the licenses of what the package includes, is no license of its own.
    expect(readPackageNotice(at('node_modules/delta'))).toMatchObject({
      files: [
        { name: 'NOTICE', text: 'Delta\nCopyright delta' },
        { name: 'THIRD-PARTY-LICENSE', text: 'Delta includes epsilon, under MIT.' }
      ],
      standardText
    });
    expect(standardText).toMatch(/^ +Apache License\n/);
  });

  it('fails for a package that declares no license, or ships none and has no standard text', () => {
    expect(() => readPackageNotice(at('node_modules/undeclared'))).toThrow(
      'undeclared 6.0.0 (' + at('node_modules/undeclared') + ') declares no license'
    );
    expect(() => readPackageNotice(at('node_modules/custom'))).toThrow(
      'holds no standard text of its license, "LicenseRef-Custom"'
    );
    expect(() => readPackageNotice(at('node_modules/either'))).toThrow(
      'holds no standard text of its license, "(MIT OR Apache-2.0)"'
    );
  });
});

describe('embeddedPackageOf', () => {
  it("names the package of rolldown's runtime and of a helper rolldown embeds", () => {
    expect(embeddedPackageOf('\0rolldown/runtime.js')).toEqual({
      name: 'rolldown',
      version: undefined
    });
    expect(embeddedPackageOf('\0@oxc-project+runtime@0.160.0/helpers/esm/decorate.js')).toEqual({
      name: '@oxc-project/runtime',
      version: '0.160.0'
    });
    expect(embeddedPackageOf('\0helpers@1.2.3/esm/helper.js')).toEqual({
      name: 'helpers',
      version: '1.2.3'
    });
  });

  it('fails for a virtual module whose package it cannot tell', () => {
    expect(() => embeddedPackageOf('\0virtual:entry')).toThrow(
      'The bundle includes the virtual module "\\u0000virtual:entry", and the notices cannot tell ' +
        'which package it comes from. Teach embeddedPackageOf'
    );
  });
});

describe('collectPackageNotices', () => {
  const moduleIds = [
    at('node_modules/gamma/index.js'),
    at('node_modules/alpha/index.js'),
    at('node_modules/alpha/lib/other.js'),
    at('node_modules/@scope/beta/index.js'),
    at('node_modules/@scope/beta/node_modules/alpha/index.js'),
    at('vendor/node_modules/alpha/index.js'),
    at('src/main.js'),
    '\0rolldown/runtime.js',
    `\0@oxc-project+runtime@${OXC_RUNTIME_VERSION}/helpers/esm/decorate.js`,
    `\0@oxc-project+runtime@${OXC_RUNTIME_VERSION}/helpers/esm/decorateMetadata.js`
  ];

  it('gives one notice per package name and version, the packages rolldown embeds included, sorted', () => {
    expect(
      collectPackageNotices(moduleIds).map(({ name, version }) => `${name} ${version}`)
    ).toEqual([
      `@oxc-project/runtime ${OXC_RUNTIME_VERSION}`,
      '@scope/beta 2.0.0',
      'alpha 0.9.0',
      'alpha 1.0.0',
      'gamma 3.0.0',
      `rolldown ${ROLLDOWN_VERSION}`
    ]);
  });

  it('quotes the license files of an embedded package as installed for the build', () => {
    const notices = collectPackageNotices([
      `\0@oxc-project+runtime@${OXC_RUNTIME_VERSION}/helpers/esm/decorate.js`
    ]);

    expect(notices.map(({ files }) => files.map(({ name }) => name))).toEqual([
      ['LICENSE', 'LICENSE-esbuild']
    ]);
  });

  it('fails when rolldown embeds a package that is not installed, naming the command that installs it', () => {
    expect(() => collectPackageNotices(['\0@storywarden-spec+absent@1.0.0/helper.js'])).toThrow(
      'The bundle includes code of @storywarden-spec/absent 1.0.0, which rolldown embeds, but it ' +
        'is not installed. Run: npm install --save-dev --save-exact @storywarden-spec/absent@1.0.0'
    );
  });

  it('fails when rolldown embeds another version of a package than the one installed', () => {
    expect(() =>
      collectPackageNotices(['\0@oxc-project+runtime@0.0.1/helpers/esm/decorate.js'])
    ).toThrow(
      `@oxc-project/runtime 0.0.1, which rolldown embeds, but node_modules holds ` +
        `@oxc-project/runtime ${OXC_RUNTIME_VERSION}. Run: npm install --save-dev --save-exact ` +
        '@oxc-project/runtime@0.0.1'
    );
  });

  it('gives the same notices whatever order the modules come in', () => {
    expect(formatThirdPartyNotices(collectPackageNotices([...moduleIds].reverse()))).toBe(
      formatThirdPartyNotices(collectPackageNotices(moduleIds))
    );
  });
});

describe('formatThirdPartyNotices', () => {
  const notices: PackageNotice[] = [
    {
      name: 'alpha',
      version: '1.0.0',
      license: 'MIT',
      files: [{ name: 'LICENSE', text: 'MIT License\n\nCopyright alpha' }],
      standardText: null
    },
    {
      name: 'delta',
      version: '4.0.0',
      license: 'Apache-2.0',
      files: [{ name: 'NOTICE', text: 'Delta\n```js\ndelta();\n```' }],
      standardText: 'Apache License'
    }
  ];

  it('lists the packages, then quotes the texts of each in a fence longer than any backticks in them', () => {
    const text = formatThirdPartyNotices(notices);

    expect(text.startsWith('# Third-party notices\n\n## npm packages\n\n')).toBe(true);
    expect(text).toContain('\n\n- alpha 1.0.0: MIT\n- delta 4.0.0: Apache-2.0\n\n');
    expect(text.slice(text.indexOf('### alpha'))).toBe(
      [
        '### alpha 1.0.0',
        '',
        'License: MIT',
        '',
        '`LICENSE`:',
        '',
        '```text',
        'MIT License',
        '',
        'Copyright alpha',
        '```',
        '',
        '### delta 4.0.0',
        '',
        'License: Apache-2.0',
        '',
        'The package ships no license file. The standard text of Apache-2.0:',
        '',
        '```text',
        'Apache License',
        '```',
        '',
        '`NOTICE`:',
        '',
        '````text',
        'Delta',
        '```js',
        'delta();',
        '```',
        '````',
        ''
      ].join('\n')
    );
  });
});

describe('thirdPartyNotices', () => {
  async function bundle(entry: string): Promise<OutputAsset[]> {
    const build = await rolldown({ input: at(entry), plugins: [thirdPartyNotices()] });

    try {
      const { output } = await build.generate({ format: 'esm' });

      return output.filter((file): file is OutputAsset => file.type === 'asset');
    } finally {
      await build.close();
    }
  }

  it('writes the notices of every package whose code the bundle includes, and of no other', async () => {
    const assets = await bundle('src/main.js');

    expect(assets.map(({ fileName }) => fileName)).toEqual([THIRD_PARTY_NOTICES_FILE]);
    expect(headings(assets.map(textOf).join(''))).toEqual([
      '@scope/beta 2.0.0',
      'alpha 0.9.0',
      'alpha 1.0.0',
      'cjs 11.0.0',
      'gamma 3.0.0',
      `rolldown ${ROLLDOWN_VERSION}`,
      'side 10.0.0'
    ]);
  });

  it('writes no notices for a bundle that includes no package', async () => {
    expect(await bundle('src/own.js')).toEqual([]);
  });
});
