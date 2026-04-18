import { rollDice } from './dice.js';

type ToolDeps = {
  lookupRule: (query: string) => Promise<unknown>;
  loadScene: () => Promise<unknown>;
  saveScene: (input: unknown) => Promise<unknown>;
  saveCheckpoint: (label: string) => Promise<string>;
  loadCheckpoint: (checkpointId: string) => Promise<unknown>;
};

export function createToolRegistry(deps: ToolDeps) {
  return {
    async execute(
      name: string,
      input: Record<string, unknown>
    ) {
      switch (name) {
        case 'roll_dice':
          return rollDice(String(input.notation), Number(input.seed));
        case 'lookup_rules':
          return deps.lookupRule(String(input.query));
        case 'get_scene_state':
          return deps.loadScene();
        case 'update_scene_state':
          return deps.saveScene(input);
        case 'save_checkpoint':
          return { checkpointId: await deps.saveCheckpoint(String(input.label ?? 'manual')) };
        case 'load_checkpoint':
          return deps.loadCheckpoint(String(input.checkpointId ?? input.id));
        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    }
  };
}
