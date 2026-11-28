import { assertSafePathSegment } from '@storywarden/core/filesystem';
import { assertContainedSegments } from '@storywarden/game-systems';
import type { McpServerProcessOptions } from './application/tool-server/launch';
import {
  PersistentToolRegistries,
  type PersistentToolRegistryOptions,
  type SessionTools
} from './application/tool-server/persistent-tool-registry';
import { createPlayApplication } from './play-application.entry';

/**
 * The tools of one session on the database at `dataFile`, in an application context that the
 * returned `close()` closes. When a check or the startup step fails, the context is closed before
 * the error is rethrown. The context reads no environment: the database file comes from the
 * options, and nothing here runs an agent.
 */
export async function createPersistentToolRegistry(
  options: PersistentToolRegistryOptions
): Promise<SessionTools> {
  assertContainedSegments(options.systemsRoot, options.systemId, options.systemVersion);
  // The campaign's files live in a folder named after its id; refuse an id that could not name one
  // before anything opens.
  assertSafePathSegment(options.campaignId, 'campaignId');

  const app = await createPlayApplication({
    env: {},
    dataFile: options.dataFile,
    systemsRoot: options.systemsRoot,
    characterRulesLookups: options.characterRulesLookups
  });

  try {
    return {
      registry: app.get(PersistentToolRegistries).open(options),
      close: () => app.close()
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}

/**
 * The tools the MCP server process serves for one session: the persistent registry over the
 * campaign's data file, with the rules lookups of the module the campaign is pinned to. The
 * process closes the returned tools when it stops serving them.
 */
export function openSessionToolRegistry(options: McpServerProcessOptions): Promise<SessionTools> {
  return createPersistentToolRegistry(options);
}
