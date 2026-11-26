import type {
  AttackResolutionRequest,
  CheckResolutionRequest,
  ContestResolutionRequest,
  ResolutionResult,
  SaveResolutionRequest
} from '../resolution/types.js';
import type { ToolRegistry } from '../tools/registry.js';

type ToolDeps = {
  resolveCheck: (input: CheckResolutionRequest) => Promise<ResolutionResult>;
  resolveSave: (input: SaveResolutionRequest) => Promise<ResolutionResult>;
  resolveAttack: (input: AttackResolutionRequest) => Promise<ResolutionResult>;
  resolveContest: (input: ContestResolutionRequest) => Promise<ResolutionResult>;
};

export function createLegacyToolRegistry(deps: ToolDeps) {
  return {
    async execute(name: string, input: Record<string, unknown>) {
      switch (name) {
        case 'resolve_check':
          return deps.resolveCheck(input as CheckResolutionRequest);
        case 'resolve_save':
          return deps.resolveSave(input as SaveResolutionRequest);
        case 'resolve_attack':
          return deps.resolveAttack(input as AttackResolutionRequest);
        case 'resolve_contest':
          return deps.resolveContest(input as ContestResolutionRequest);
        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    }
  };
}

function isToolInputObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Temporary bridge while tools migrate into `src/tools/`: tools in the new registry run there,
 * every other name falls through to the legacy `switch`.
 */
export function bridgeToolRegistries(
  next: ToolRegistry,
  legacy: { execute(name: string, input: Record<string, unknown>): Promise<unknown> }
): ToolRegistry {
  const migratedNames = new Set(next.tools.map((tool) => tool.name));

  return {
    tools: next.tools,
    async execute(name, input) {
      if (migratedNames.has(name)) {
        return next.execute(name, input);
      }

      if (!isToolInputObject(input)) {
        throw new Error(`Invalid arguments for tool ${name}: expected an object`);
      }

      return legacy.execute(name, input);
    }
  };
}
