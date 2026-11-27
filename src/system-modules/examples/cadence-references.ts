import type { CadenceCommand } from '#domains/cadence/index.js';
import { assertKnownSubjectRef, type ExampleReferenceContext } from './reference-context.js';
import type { ExampleOfKind } from './types.js';

type CadenceCommandKind = CadenceCommand['kind'];
type CadenceCommandOfKind<K extends CadenceCommandKind> = Extract<CadenceCommand, { kind: K }>;
type CadenceReferenceCheck<K extends CadenceCommandKind> = (
  context: ExampleReferenceContext,
  command: CadenceCommandOfKind<K>
) => void;

function checkStartCombatReferences(
  context: ExampleReferenceContext,
  command: CadenceCommandOfKind<'start_combat'>
) {
  const { knownIds, addReferenceIssue } = context;

  if (knownIds.counterIds && !knownIds.counterIds.has(command.counterKey)) {
    addReferenceIssue(
      `Unknown cadence counter id "${command.counterKey}"`,
      'request.command.counterKey'
    );
  }

  const combatantIds = new Set(command.combatants.map((combatant) => combatant.combatantId));

  command.combatants.forEach((combatant, index) => {
    assertKnownSubjectRef(
      context,
      combatant.subject,
      'Unknown cadence combatant subject',
      `request.command.combatants[${index}].subject`
    );
  });

  if (!combatantIds.has(command.activeCombatantId)) {
    addReferenceIssue(
      `Cadence activeCombatantId "${command.activeCombatantId}" is not declared in command.combatants`,
      'request.command.activeCombatantId'
    );
  }

  command.initiativeOrder.forEach((entry, index) => {
    if (!combatantIds.has(entry.combatantId)) {
      addReferenceIssue(
        `Cadence initiativeOrder references unknown combatant id "${entry.combatantId}"`,
        `request.command.initiativeOrder[${index}].combatantId`
      );
    }
  });
}

function checkStartRestReferences(
  context: ExampleReferenceContext,
  command: CadenceCommandOfKind<'start_rest'>
) {
  const { knownIds, addReferenceIssue } = context;

  if (knownIds.restKindIds && !knownIds.restKindIds.has(command.restKindId)) {
    addReferenceIssue(`Unknown rest kind id "${command.restKindId}"`, 'request.command.restKindId');
  }

  command.subjects.forEach((subject, index) => {
    assertKnownSubjectRef(
      context,
      subject,
      'Unknown cadence rest subject',
      `request.command.subjects[${index}]`
    );
  });
}

/** Cadence commands that reference module ids or example characters; other commands have nothing to check. */
const cadenceReferenceChecks: { [K in CadenceCommandKind]?: CadenceReferenceCheck<K> } = {
  start_combat: checkStartCombatReferences,
  add_combatant: (context, command) => {
    assertKnownSubjectRef(
      context,
      command.subject,
      'Unknown cadence combatant subject',
      'request.command.subject'
    );
  },
  advance_round: ({ knownIds, addReferenceIssue }, command) => {
    if (knownIds.counterIds && !knownIds.counterIds.has(command.counterKey)) {
      addReferenceIssue(
        `Unknown cadence counter id "${command.counterKey}"`,
        'request.command.counterKey'
      );
    }
  },
  consume_action_slot: ({ knownIds, addReferenceIssue }, command) => {
    if (knownIds.actionSlotIds && !knownIds.actionSlotIds.has(command.slotKey)) {
      addReferenceIssue(`Unknown action slot id "${command.slotKey}"`, 'request.command.slotKey');
    }
  },
  set_travel_pace: ({ knownIds, addReferenceIssue }, command) => {
    if (knownIds.travelPaceIds && !knownIds.travelPaceIds.has(command.paceId)) {
      addReferenceIssue(`Unknown travel pace id "${command.paceId}"`, 'request.command.paceId');
    }
  },
  start_rest: checkStartRestReferences
};

function checkCadenceCommandReferences<K extends CadenceCommandKind>(
  context: ExampleReferenceContext,
  kind: K,
  command: CadenceCommandOfKind<K>
) {
  cadenceReferenceChecks[kind]?.(context, command);
}

export function checkCadenceReferences(
  context: ExampleReferenceContext,
  example: ExampleOfKind<'cadence'>
) {
  const command = example.request.command;

  checkCadenceCommandReferences(context, command.kind, command);
}
