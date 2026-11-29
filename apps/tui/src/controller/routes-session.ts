import type { SessionHandle, SessionPolicy } from '@storywarden/play';
import type { ParsedCommand } from '../commands/parse-command';
import { presentAudit, presentTurnExplanation } from '../presenters/audit';
import {
  presentCheckpoint,
  presentPolicyActivated,
  presentPolicyDiff,
  presentPolicyDraft,
  presentPolicyShown,
  presentRuleHit
} from '../presenters/session';
import { SESSION_CHARACTER_ACTIONS, SESSION_CHARACTER_USAGE } from './character-actions';
import { answer, gmReply, type RouteResult } from './state';

/** Runs one session slash command with its arguments; returns the system reply. */
type SessionCommand = (session: SessionHandle, args: string[]) => string | Promise<string>;
type PolicyAction = (policy: SessionPolicy, rest: string[]) => string | Promise<string>;

const POLICY_USAGE =
  'Usage: /policy show | /policy diff <from> <to> | /policy set <path> <value> | /policy activate <version>';

/** `/policy diff <from> <to>` */
async function diffPolicy(policy: SessionPolicy, rest: string[]): Promise<string> {
  const [fromRaw, toRaw] = rest;
  const fromVersion = Number(fromRaw);
  const toVersion = Number(toRaw);

  if (!Number.isInteger(fromVersion) || !Number.isInteger(toVersion)) {
    return POLICY_USAGE;
  }

  return presentPolicyDiff(fromVersion, toVersion, await policy.diff(fromVersion, toVersion));
}

/** `/policy set <path> <value>` */
async function setPolicyValue(policy: SessionPolicy, rest: string[]): Promise<string> {
  const [pathExpression, ...valueParts] = rest;
  const rawValue = valueParts.join(' ').trim();

  if (!pathExpression || !rawValue) {
    return POLICY_USAGE;
  }

  return presentPolicyDraft(await policy.set(pathExpression, rawValue));
}

/** `/policy activate <version>` */
async function activatePolicy(policy: SessionPolicy, rest: string[]): Promise<string> {
  const version = Number(rest[0]);

  if (!Number.isInteger(version)) {
    return POLICY_USAGE;
  }

  return presentPolicyActivated((await policy.activate(version)).version);
}

const POLICY_ACTIONS: ReadonlyMap<string, PolicyAction> = new Map<string, PolicyAction>([
  ['show', async (policy) => presentPolicyShown(await policy.show())],
  ['diff', diffPolicy],
  ['set', setPolicyValue],
  ['activate', activatePolicy]
]);

/** `/character <action> ...` with the full set of a live session. */
async function character(session: SessionHandle, args: string[]): Promise<string> {
  const [action, ...rest] = args;
  const runAction = SESSION_CHARACTER_ACTIONS.get(action);

  return runAction ? (await runAction(session.characters, rest)).text : SESSION_CHARACTER_USAGE;
}

/** `/rules <query>` */
async function rules(session: SessionHandle, args: string[]): Promise<string> {
  const query = args.join(' ').trim();

  if (!query) {
    return 'Usage: /rules <query>';
  }

  return presentRuleHit(await session.searchRules(query), query);
}

/** `/checkpoint <label>` */
async function checkpoint(session: SessionHandle, args: string[]): Promise<string> {
  const label = args.join(' ').trim();

  if (!label) {
    return 'Usage: /checkpoint <label>';
  }

  return presentCheckpoint(await session.saveCheckpoint(label));
}

/** `/policy <action> ...` */
function policy(session: SessionHandle, args: string[]): string | Promise<string> {
  const [action, ...rest] = args;
  const runAction = POLICY_ACTIONS.get(action);

  return runAction ? runAction(session.policy, rest) : POLICY_USAGE;
}

/** `/explain-turn [latest|<turn-id>]` */
async function explainTurn(session: SessionHandle, args: string[]): Promise<string> {
  return presentTurnExplanation(await session.explainTurn(args[0] ?? 'latest'));
}

/** `/audit` */
async function audit(session: SessionHandle): Promise<string> {
  return presentAudit(await session.getAudit());
}

const SESSION_COMMANDS: ReadonlyMap<string, SessionCommand> = new Map<string, SessionCommand>([
  ['character', character],
  ['rules', rules],
  ['checkpoint', checkpoint],
  ['policy', policy],
  ['audit', audit],
  ['explain-turn', explainTurn]
]);

/**
 * A live session: its slash commands answer as system replies; plain text and unknown slash
 * commands are player input for a GM turn.
 */
export async function routeSession(
  session: SessionHandle,
  line: string,
  command: ParsedCommand | null
): Promise<RouteResult> {
  const runCommand = command ? SESSION_COMMANDS.get(command.name) : undefined;

  if (!command || !runCommand) {
    return { replies: [gmReply((await session.runGmTurn(line)).text)] };
  }

  return answer(await runCommand(session, command.args));
}
