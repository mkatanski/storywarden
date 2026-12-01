import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import { GetOwnerAuditQuery } from '@storywarden/audit';
import {
  GetActivePolicyQuery,
  InvalidPolicyChangeError,
  SETTABLE_POLICY_PATHS,
  campaignPolicySchema
} from '@storywarden/campaigns';
import {
  collectionReconciliationOutputSchema,
  nonEmptyStringInputSchema
} from '@storywarden/core/mcp';
import type { SessionContext } from '@storywarden/shared/domain';
import type { SessionPolicy } from '../../application/api/handles.types';
import { createSessionPolicy } from '../../application/live-session/session-policy';
import { ExplainTurnQuery } from '../../application/queries/explain-turn.query';
import {
  ownerAuditItemSchema,
  policyDiffEntrySchema,
  policyVersionSchema,
  turnExplanationSchema
} from './dto/owner.dto';
import type { HostConnection } from './host-connection';
import { HostTool } from './host-tool.decorator';

/**
 * Ends every owner tool's description: the client's model calls one only when the campaign's owner
 * asks, never for something a character asks for in the story.
 */
const OWNER_TOOL =
  "Owner tool: call it only when the campaign's owner, the player who runs the campaign, " +
  'explicitly asks for it, never for a request made in the story.';

/** Ends the description of an owner tool whose result lists hidden mechanics. */
const REVEALS_HIDDEN_MECHANICS =
  'It reveals hidden mechanics, so show its result to the owner only.';

/** The paths `set_campaign_policy` takes, read from the policy schema, as it names them. */
const SETTABLE_PATHS = SETTABLE_POLICY_PATHS.join(', ');

const policyVersionInputSchema = z.number().int().min(1);

const getOwnerAuditInput = z.object({});

const getOwnerAuditOutput = z.object({
  entries: z.array(ownerAuditItemSchema)
});

const explainTurnInput = z.object({
  turn: nonEmptyStringInputSchema.optional()
});

const explainTurnOutput = z.object({
  explanation: turnExplanationSchema.nullable()
});

const getCampaignPolicyInput = z.object({});

const diffCampaignPolicyInput = z.object({
  fromVersion: policyVersionInputSchema,
  toVersion: policyVersionInputSchema
});

const diffCampaignPolicyOutput = z.object({
  changes: z.array(policyDiffEntrySchema)
});

const setCampaignPolicyInput = z.object({
  path: nonEmptyStringInputSchema,
  value: nonEmptyStringInputSchema
});

const activateCampaignPolicyInput = z.object({
  version: policyVersionInputSchema
});

const exportFirstCharacterInput = z.object({});

const exportFirstCharacterOutput = z.object({
  characterId: z.string().min(1),
  filePath: z.string().min(1)
});

const reloadFirstCharacterInput = z.object({});

const reloadFirstCharacterOutput = z.object({
  characterId: z.string().min(1),
  displayName: z.string().min(1),
  ...collectionReconciliationOutputSchema.shape
});

/**
 * The error of a character tool on a campaign with no character, which a campaign with an open
 * session cannot be: opening a session needs a playable character.
 */
function noCharacterTo(action: 'export' | 'reload'): Error {
  return new Error(
    `The campaign has no character to ${action}: add one with import_character or start_character_draft.`
  );
}

/**
 * The owner's tools for the session the connection has open, the use cases of the TUI's owner
 * commands: the audit (`/audit`), a turn's explanation (`/explain-turn`), the campaign policy
 * (`/policy show|diff|set|activate`) and the first character's YAML (`/character export|reload`).
 * They dispatch the commands and queries those commands dispatch; `get_campaign_policy` answers
 * with the policy by section rather than `/policy show`'s summary of it, so the model sees the
 * paths `set_campaign_policy` takes. The policy changes run under the kid safety floor, and MCP
 * clients see an explicit `destructiveHint` on them, so a client that acts on it asks first. The
 * owner's reads and policy changes run as turn changes of the session that open no turn
 * (`HostConnection.runOwnerCall`); the character writes run in a turn, as every host character
 * write in a session does (`HostConnection.writeCharacters`).
 */
@Injectable()
export class HostOwnerTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @HostTool({
    name: 'get_owner_audit',
    description:
      "The open session's owner audit, newest first: the GM's recorded explanations, every roll " +
      'with its seed, public or hidden, and the other hidden events no explanation covers, such ' +
      'as hidden DCs, policy changes, and implicit and abandoned turns. Each entry of a turn names ' +
      `its turnId, which explain_turn takes. ${OWNER_TOOL} ${REVEALS_HIDDEN_MECHANICS}`,
    input: getOwnerAuditInput,
    output: getOwnerAuditOutput,
    readOnly: true
  })
  getOwnerAudit(
    _input: z.output<typeof getOwnerAuditInput>,
    connection: HostConnection
  ): Promise<z.output<typeof getOwnerAuditOutput>> {
    return connection.runOwnerCall(async (session) => ({
      entries: await this.queryBus.execute(new GetOwnerAuditQuery(session))
    }));
  }

  @HostTool({
    name: 'explain_turn',
    description:
      'Explain one turn of the open session: the policy version it ran under next to the active ' +
      "one, and the turn's owner audit. turn is a turnId from get_owner_audit, or latest, the " +
      'default; explanation is null when the session has no such turn. ' +
      `${OWNER_TOOL} ${REVEALS_HIDDEN_MECHANICS}`,
    input: explainTurnInput,
    output: explainTurnOutput,
    readOnly: true
  })
  explainTurn(
    { turn }: z.output<typeof explainTurnInput>,
    connection: HostConnection
  ): Promise<z.output<typeof explainTurnOutput>> {
    return connection.runOwnerCall(async (session) => ({
      explanation: await this.queryBus.execute(new ExplainTurnQuery(session, turn ?? 'latest'))
    }));
  }

  @HostTool({
    name: 'get_campaign_policy',
    description:
      "Show the campaign's active policy version as its file holds it, by section (engine, " +
      'judgment and tone), so each field shows the path set_campaign_policy takes for it, ' +
      'section.field; the output schema lists the values each field takes. ' +
      OWNER_TOOL,
    input: getCampaignPolicyInput,
    output: campaignPolicySchema,
    readOnly: true
  })
  getCampaignPolicy(
    _input: z.output<typeof getCampaignPolicyInput>,
    connection: HostConnection
  ): Promise<z.output<typeof campaignPolicySchema>> {
    // The policy itself, not `/policy show`'s summary of it, which merges judgment and tone into
    // one list and so hides the paths of their fields.
    return connection.runOwnerCall((session) =>
      this.queryBus.execute(new GetActivePolicyQuery(session))
    );
  }

  @HostTool({
    name: 'diff_campaign_policy',
    description:
      'Show the fields that differ between two policy versions of the campaign, each by its ' +
      `dotted path. ${OWNER_TOOL}`,
    input: diffCampaignPolicyInput,
    output: diffCampaignPolicyOutput,
    readOnly: true
  })
  diffCampaignPolicy(
    { fromVersion, toVersion }: z.output<typeof diffCampaignPolicyInput>,
    connection: HostConnection
  ): Promise<z.output<typeof diffCampaignPolicyOutput>> {
    return connection.runOwnerCall(async (session) => ({
      changes: await this.policyOf(session).diff(fromVersion, toVersion)
    }));
  }

  @HostTool({
    name: 'set_campaign_policy',
    description:
      "Write the campaign's next draft policy version: the active one with the field at path set " +
      `to value, written as YAML (true, warm). path is one of: ${SETTABLE_PATHS}; ` +
      'get_campaign_policy shows their values. The draft applies once activate_campaign_policy ' +
      `activates it. ${OWNER_TOOL}`,
    input: setCampaignPolicyInput,
    output: policyVersionSchema,
    destructive: true
  })
  async setCampaignPolicy(
    { path, value }: z.output<typeof setCampaignPolicyInput>,
    connection: HostConnection
  ): Promise<z.output<typeof policyVersionSchema>> {
    try {
      return await connection.runOwnerCall((session) => this.policyOf(session).set(path, value));
    } catch (error) {
      // A refused value already names the values its path takes; a refused path gets the paths.
      if (error instanceof InvalidPolicyChangeError && error.path !== null) {
        throw new Error(`${error.message}; path is one of: ${SETTABLE_PATHS}.`, { cause: error });
      }

      throw error;
    }
  }

  @HostTool({
    name: 'activate_campaign_policy',
    description: `Make a policy version of the campaign the active one, from the next turn on. ${OWNER_TOOL}`,
    input: activateCampaignPolicyInput,
    output: policyVersionSchema,
    destructive: true
  })
  activateCampaignPolicy(
    { version }: z.output<typeof activateCampaignPolicyInput>,
    connection: HostConnection
  ): Promise<z.output<typeof policyVersionSchema>> {
    return connection.runOwnerCall((session) => this.policyOf(session).activate(version));
  }

  @HostTool({
    name: 'export_first_character',
    description:
      "Write the sheet of the campaign's first character to its campaign YAML file, for the " +
      `owner to edit; reload_first_character reads it back. ${OWNER_TOOL}`,
    input: exportFirstCharacterInput,
    output: exportFirstCharacterOutput
  })
  async exportFirstCharacter(
    _input: z.output<typeof exportFirstCharacterInput>,
    connection: HostConnection
  ): Promise<z.output<typeof exportFirstCharacterOutput>> {
    // As the TUI's `/character export`, only in a session.
    connection.requireSession();
    const exported = await connection.writeCharacters('export_first_character', (characters) =>
      characters.exportFirst()
    );

    if (!exported.ok) {
      throw noCharacterTo('export');
    }

    return exported.value;
  }

  @HostTool({
    name: 'reload_first_character',
    description:
      "Read the campaign YAML file of the campaign's first character back as its sheet, after " +
      'the owner edited what export_first_character wrote. The result names the items the reload ' +
      'moved back to carried and the powers it unprepared, because the reloaded sheet no longer ' +
      `allows them, each with the pinned module's reason. ${OWNER_TOOL}`,
    input: reloadFirstCharacterInput,
    output: reloadFirstCharacterOutput
  })
  async reloadFirstCharacter(
    _input: z.output<typeof reloadFirstCharacterInput>,
    connection: HostConnection
  ): Promise<z.output<typeof reloadFirstCharacterOutput>> {
    // As the TUI's `/character reload`, only in a session.
    connection.requireSession();
    const reloaded = await connection.writeCharacters('reload_first_character', (characters) =>
      characters.reloadFirst()
    );

    if (!reloaded.ok) {
      throw noCharacterTo('reload');
    }

    return reloaded.value;
  }

  /**
   * The campaign policy as the session sees it, the TUI's `/policy` use cases, under the kid safety
   * floor: a request in the chat, where the player may be a child, can steer the client's model,
   * so its changes may raise the kid safety level but never lower it. The owner lowers it in the
   * TUI or in the policy file.
   */
  private policyOf(session: SessionContext): SessionPolicy {
    return createSessionPolicy(
      { commandBus: this.commandBus, queryBus: this.queryBus },
      session,
      'kidSafetyFloor'
    );
  }
}
