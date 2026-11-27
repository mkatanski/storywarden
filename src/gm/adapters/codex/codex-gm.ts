import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CodexOptions } from '@openai/codex-sdk';
import type { CodexAiConfig } from '#infra/ai/adapters/codex/config.js';
import { assertSafePathSegment } from '#infra/filesystem/path-segment.js';
import { createCodexClient } from '#infra/ai/adapters/codex/codex-client.js';
import {
  buildGmContract,
  buildGmInstructions,
  buildGmLifecycleInstructions
} from '../../instructions.js';
import type { GmLifecycleContext, GmRunContext, GmRuntime } from '../../types.js';

type GmRuntimeOptions = {
  campaignId: string;
  dataDir: string;
  sessionId: string;
  systemModuleId: string;
  systemModuleVersion: string;
};

type CreateCodexClient = (
  config: CodexAiConfig,
  overrides?: Partial<CodexOptions>
) => {
  startThread: (options?: Record<string, unknown>) => {
    run: (input: string) => Promise<{ finalResponse: string }>;
  };
};

const require = createRequire(import.meta.url);
const MCP_SERVER_PATH = fileURLToPath(
  new URL('../../../entrypoints/mcp-server.ts', import.meta.url)
);
const SYSTEMS_ROOT = fileURLToPath(new URL('../../../../systems', import.meta.url));
const TSX_LOADER_PATH = require.resolve('tsx');

function buildRuntimeSessionDir(options: GmRuntimeOptions) {
  return path.join(
    options.dataDir,
    'runtime',
    assertSafePathSegment(options.campaignId, 'campaignId'),
    assertSafePathSegment(options.sessionId, 'sessionId')
  );
}

function buildCodexWorkspace(options: GmRuntimeOptions) {
  return path.join(buildRuntimeSessionDir(options), 'codex');
}

function buildTurnContextFile(options: GmRuntimeOptions) {
  return path.join(buildRuntimeSessionDir(options), 'turn-context.json');
}

function buildAgentsFile() {
  return `
${buildGmContract()}

This workspace exists only to run a tabletop session.
Prefer the available MCP tools over any local command.
Respond to the player in immersive plain text.
`.trim();
}

function buildGmTurnInput(input: string, context: GmRunContext) {
  const localeSection =
    typeof context.enginePolicy.locale === 'string' && context.enginePolicy.locale.length > 0
      ? `Session locale: ${context.enginePolicy.locale}\n\n`
      : '';

  return `
${buildGmInstructions(context)}

${localeSection}Player input:
${input}

Respond as the GM in plain text.
Keep the response immersive and concise enough for terminal play.
Use MCP tools before stating any durable state change or rule outcome.
`.trim();
}

function buildGmLifecycleInput(input: string, context: GmLifecycleContext) {
  const localeSection =
    typeof context.enginePolicy.locale === 'string' && context.enginePolicy.locale.length > 0
      ? `Session locale: ${context.enginePolicy.locale}\n\n`
      : '';

  return `
${buildGmLifecycleInstructions(context)}

${localeSection}Lifecycle request:
${input}

Respond as the GM in plain text.
Keep the response immersive and concise enough for terminal play.
Use MCP tools before stating any durable state change or rule outcome.
`.trim();
}

function buildMcpServerConfig(options: GmRuntimeOptions) {
  const turnContextFile = buildTurnContextFile(options);

  return {
    developer_instructions: buildGmContract(),
    mcp_servers: {
      codex_dm: {
        command: process.execPath,
        args: [
          '--import',
          TSX_LOADER_PATH,
          MCP_SERVER_PATH,
          '--stdio',
          '--campaign-id',
          options.campaignId,
          '--data-file',
          path.join(options.dataDir, 'codex-dm.sqlite'),
          '--systems-root',
          SYSTEMS_ROOT,
          '--system-id',
          options.systemModuleId,
          '--system-version',
          options.systemModuleVersion,
          '--session-id',
          options.sessionId,
          '--turn-context-file',
          turnContextFile
        ]
      }
    }
  };
}

async function ensureWorkspace(workspaceDir: string) {
  await fs.mkdir(workspaceDir, { recursive: true });
  await fs.writeFile(path.join(workspaceDir, 'AGENTS.md'), `${buildAgentsFile()}\n`, 'utf8');
}

export function createCodexGmRuntime(
  config: CodexAiConfig,
  options: GmRuntimeOptions,
  createClient: CreateCodexClient = createCodexClient
): GmRuntime {
  const workspaceDir = buildCodexWorkspace(options);
  const turnContextFile = buildTurnContextFile(options);
  const client = createClient(config, {
    config: buildMcpServerConfig(options)
  });
  let thread: ReturnType<typeof client.startThread> | null = null;

  return {
    async runTurn(input: string, context: GmRunContext) {
      await ensureWorkspace(workspaceDir);
      await fs.writeFile(
        turnContextFile,
        JSON.stringify(
          context.turnId
            ? {
                turnId: context.turnId,
                policyVersionId: context.policyVersionId
              }
            : {}
        ),
        'utf8'
      );

      thread ??= client.startThread({
        networkAccessEnabled: false,
        sandboxMode: 'read-only',
        skipGitRepoCheck: true,
        workingDirectory: workspaceDir
      });

      const result = await thread.run(buildGmTurnInput(input, context));

      if (typeof result.finalResponse !== 'string' || result.finalResponse.trim() === '') {
        throw new Error('GM run completed without a text response');
      }

      return result.finalResponse;
    },
    async runLifecycle(input: string, context: GmLifecycleContext) {
      await ensureWorkspace(workspaceDir);
      await fs.writeFile(turnContextFile, JSON.stringify({}), 'utf8');

      thread ??= client.startThread({
        networkAccessEnabled: false,
        sandboxMode: 'read-only',
        skipGitRepoCheck: true,
        workingDirectory: workspaceDir
      });

      const result = await thread.run(buildGmLifecycleInput(input, context));

      if (typeof result.finalResponse !== 'string' || result.finalResponse.trim() === '') {
        throw new Error('GM lifecycle run completed without a text response');
      }

      return result.finalResponse;
    }
  };
}
