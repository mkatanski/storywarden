import { rollDice } from './dice.js';
import type { CharacterSummary } from '../core/types.js';
import type {
  AttackResolutionRequest,
  CheckResolutionRequest,
  ContestResolutionRequest,
  ResolutionResult,
  SaveResolutionRequest
} from '../resolution/types.js';

type ToolDeps = {
  lookupRule: (query: string) => Promise<unknown>;
  loadScene: () => Promise<unknown>;
  saveScene: (input: unknown) => Promise<unknown>;
  saveCheckpoint: (label: string) => Promise<string>;
  loadCheckpoint: (checkpointId: string) => Promise<unknown>;
  listCharacters: () => Promise<CharacterSummary[]>;
  exportCharacter: (input: { characterId: string }) => Promise<{ filePath: string }>;
  reloadCharacter: (input: { characterId: string }) => Promise<{ ok: true }>;
  resolveCheck: (input: CheckResolutionRequest) => Promise<ResolutionResult>;
  resolveSave: (input: SaveResolutionRequest) => Promise<ResolutionResult>;
  resolveAttack: (input: AttackResolutionRequest) => Promise<ResolutionResult>;
  resolveContest: (input: ContestResolutionRequest) => Promise<ResolutionResult>;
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
        case 'list_characters':
          return deps.listCharacters();
        case 'export_character_yaml':
          return deps.exportCharacter({ characterId: String(input.characterId) });
        case 'reload_character_yaml':
          return deps.reloadCharacter({ characterId: String(input.characterId) });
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
