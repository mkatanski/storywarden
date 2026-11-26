import { z } from 'zod';
import type { CadenceCommand, CadenceMutationResult, CadenceSnapshot } from '../cadence/types.js';
import type {
  AttackResolutionRequest,
  CheckResolutionRequest,
  ContestResolutionRequest,
  ResolutionResult,
  SaveResolutionRequest
} from '../resolution/types.js';
import type { ToolRegistry } from '../tools/registry.js';

const narrativeStateIdRawSchema = z.union([z.string().trim().min(1), z.number(), z.bigint()]);

type ToolDeps = {
  getCadenceState?: () => Promise<CadenceSnapshot>;
  executeCadence?: (input: CadenceCommand) => Promise<CadenceMutationResult>;
  resolveCheck: (input: CheckResolutionRequest) => Promise<ResolutionResult>;
  resolveSave: (input: SaveResolutionRequest) => Promise<ResolutionResult>;
  resolveAttack: (input: AttackResolutionRequest) => Promise<ResolutionResult>;
  resolveContest: (input: ContestResolutionRequest) => Promise<ResolutionResult>;
};

function normalizeRequiredIdValue(value: unknown, label: string) {
  const result = narrativeStateIdRawSchema.safeParse(value);

  if (!result.success) {
    throw new Error(`${label} must be a non-empty string`);
  }

  return String(result.data).trim();
}

/**
 * Converts a primitive tool input to a string the way `String()` does. Objects and other
 * non-primitives are rejected instead of becoming "[object Object]".
 */
function toolValueToString(value: unknown, label: string) {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value);
  }

  throw new Error(`${label} must be a string`);
}

function normalizeStartRestSubjects(input: unknown) {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error('start_rest subjects must be a non-empty array of character subjects');
  }

  return input.map((subject, index) => {
    if (!subject || typeof subject !== 'object' || Array.isArray(subject)) {
      throw new Error(`start_rest subjects[${index}] must be a character subject object`);
    }

    const record = subject as Record<string, unknown>;

    if (String(record.kind) !== 'character') {
      throw new Error(`start_rest subjects[${index}] must be a character subject`);
    }

    return {
      kind: 'character' as const,
      id: normalizeRequiredIdValue(record.id, `start_rest subjects[${index}].id`)
    };
  });
}

export function createLegacyToolRegistry(deps: ToolDeps) {
  return {
    async execute(name: string, input: Record<string, unknown>) {
      switch (name) {
        case 'get_cadence_state':
          if (!deps.getCadenceState) {
            throw new Error('Cadence tool not configured: get_cadence_state');
          }

          return deps.getCadenceState();
        case 'start_combat':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: start_combat');
          }

          return deps.executeCadence({
            kind: 'start_combat',
            encounterId: input.encounterId
              ? toolValueToString(input.encounterId, 'encounterId')
              : undefined,
            counterKey: String(input.counterKey),
            combatants: Array.isArray(input.combatants)
              ? input.combatants.map((combatant) => {
                  const combatantRecord = combatant as Record<string, unknown>;
                  const subjectRecord = combatantRecord.subject as Record<string, unknown>;

                  return {
                    combatantId: String(combatantRecord.combatantId),
                    displayName: String(combatantRecord.displayName),
                    subject: {
                      kind: String(subjectRecord.kind) as 'character' | 'encounter_entity',
                      id: String(subjectRecord.id)
                    },
                    ...(typeof combatantRecord.sideKey === 'string'
                      ? { sideKey: combatantRecord.sideKey }
                      : {})
                  };
                })
              : [],
            initiativeOrder: Array.isArray(input.initiativeOrder)
              ? input.initiativeOrder.map((entry) => ({
                  combatantId: String((entry as Record<string, unknown>).combatantId),
                  rank: Number((entry as Record<string, unknown>).rank),
                  ...(typeof (entry as Record<string, unknown>).score === 'number'
                    ? { score: Number((entry as Record<string, unknown>).score) }
                    : {}),
                  ...(typeof (entry as Record<string, unknown>).tieBreaker === 'number'
                    ? { tieBreaker: Number((entry as Record<string, unknown>).tieBreaker) }
                    : {})
                }))
              : [],
            activeCombatantId: String(input.activeCombatantId)
          });
        case 'end_combat':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: end_combat');
          }

          return deps.executeCadence({
            kind: 'end_combat',
            encounterId: String(input.encounterId)
          });
        case 'add_combatant':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: add_combatant');
          }

          return deps.executeCadence({
            kind: 'add_combatant',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            displayName: String(input.displayName),
            subject: {
              kind: String((input.subject as Record<string, unknown>).kind) as
                'character' | 'encounter_entity',
              id: String((input.subject as Record<string, unknown>).id)
            },
            ...(typeof input.sideKey === 'string' ? { sideKey: input.sideKey } : {})
          });
        case 'remove_combatant':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: remove_combatant');
          }

          return deps.executeCadence({
            kind: 'remove_combatant',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId)
          });
        case 'set_initiative_order':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: set_initiative_order');
          }

          return deps.executeCadence({
            kind: 'set_initiative_order',
            encounterId: String(input.encounterId),
            order: Array.isArray(input.order)
              ? input.order.map((entry) => ({
                  combatantId: String((entry as Record<string, unknown>).combatantId),
                  rank: Number((entry as Record<string, unknown>).rank),
                  ...(typeof (entry as Record<string, unknown>).score === 'number'
                    ? { score: Number((entry as Record<string, unknown>).score) }
                    : {}),
                  ...(typeof (entry as Record<string, unknown>).tieBreaker === 'number'
                    ? { tieBreaker: Number((entry as Record<string, unknown>).tieBreaker) }
                    : {})
                }))
              : []
          });
        case 'advance_round':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: advance_round');
          }

          return deps.executeCadence({
            kind: 'advance_round',
            encounterId: String(input.encounterId),
            counterKey: String(input.counterKey),
            amount: Number(input.amount)
          });
        case 'start_combat_turn':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: start_combat_turn');
          }

          return deps.executeCadence({
            kind: 'start_combat_turn',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            turnNumber: Number(input.turnNumber)
          });
        case 'end_combat_turn':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: end_combat_turn');
          }

          return deps.executeCadence({
            kind: 'end_combat_turn',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            turnNumber: Number(input.turnNumber)
          });
        case 'consume_action_slot':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: consume_action_slot');
          }

          return deps.executeCadence({
            kind: 'consume_action_slot',
            encounterId: String(input.encounterId),
            combatantId: String(input.combatantId),
            slotKey: String(input.slotKey)
          });
        case 'advance_time':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: advance_time');
          }

          return deps.executeCadence({
            kind: 'advance_time',
            unit: String(input.unit),
            amount: Number(input.amount)
          });
        case 'set_travel_pace':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: set_travel_pace');
          }

          return deps.executeCadence({
            kind: 'set_travel_pace',
            travelStateId: input.travelStateId
              ? toolValueToString(input.travelStateId, 'travelStateId')
              : undefined,
            paceId: String(input.paceId)
          });
        case 'start_rest':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: start_rest');
          }

          return deps.executeCadence({
            kind: 'start_rest',
            restStateId: input.restStateId
              ? toolValueToString(input.restStateId, 'restStateId')
              : undefined,
            restKindId: String(input.restKindId),
            subjects: normalizeStartRestSubjects(input.subjects)
          });
        case 'complete_rest':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: complete_rest');
          }

          return deps.executeCadence({
            kind: 'complete_rest',
            restStateId: String(input.restStateId),
            elapsed: {
              unit: String((input.elapsed as Record<string, unknown>).unit),
              amount: Number((input.elapsed as Record<string, unknown>).amount)
            },
            interrupted: Boolean(input.interrupted)
          });
        case 'interrupt_rest':
          if (!deps.executeCadence) {
            throw new Error('Cadence tool not configured: interrupt_rest');
          }

          return deps.executeCadence({
            kind: 'interrupt_rest',
            restStateId: String(input.restStateId)
          });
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
