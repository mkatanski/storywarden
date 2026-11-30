import { Injectable } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import * as z from 'zod';
import type { SessionContext } from '@storywarden/shared/domain';
import {
  packScopedRefInputSchema,
  packScopedRefOutputSchema,
  runtimeSubjectRefInputSchema,
  runtimeSubjectRefOutputSchema,
  Tool
} from '@storywarden/core/mcp';
import { PreparePowerCommand } from '../../application/commands/prepare-power.command';
import { UnpreparePowerCommand } from '../../application/commands/unprepare-power.command';
import { GetPowerStateQuery } from '../../application/queries/get-power-state.query';

const grantedPowerStateSchema = z.object({
  owner: runtimeSubjectRefOutputSchema,
  powerRef: packScopedRefOutputSchema,
  source: z.string().min(1)
});

const preparedPowerStateSchema = z.object({
  owner: runtimeSubjectRefOutputSchema,
  powerRef: packScopedRefOutputSchema,
  preparedAt: z.string().min(1)
});

const powerInputSchema = z.object({
  owner: runtimeSubjectRefInputSchema,
  powerRef: packScopedRefInputSchema
});

const listPowerStateInput = z.object({
  owner: runtimeSubjectRefInputSchema
});

const listPowerStateOutput = z.object({
  granted: z.array(grantedPowerStateSchema),
  prepared: z.array(preparedPowerStateSchema),
  preparationRules: z.array(z.string()),
  preparationRulesUnavailable: z.string().min(1).optional()
});

const unpreparePowerOutput = z.object({
  ok: z.literal(true)
});

/**
 * The tools for the granted and prepared powers of a character in the campaign, whose owner must
 * be in the campaign's character scope. Each mutation is a command that logs it and refreshes the
 * character's projection.
 */
@Injectable()
export class PowerTools {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus
  ) {}

  @Tool({
    name: 'list_power_state',
    description:
      "List granted and prepared power state for one runtime subject, and the pinned module's rules for preparing powers (preparationRules): which powers the character may prepare, and how many. When the rules cannot be read from the character's sheet, preparationRulesUnavailable says why.",
    input: listPowerStateInput,
    output: listPowerStateOutput,
    readOnly: true
  })
  listPowerState(
    { owner }: z.output<typeof listPowerStateInput>,
    session: SessionContext
  ): Promise<z.output<typeof listPowerStateOutput>> {
    return this.queryBus.execute(new GetPowerStateQuery(session, owner));
  }

  @Tool({
    name: 'prepare_power',
    description:
      "Persist prepared runtime power state for one runtime subject. The pinned module's rules may refuse a preparation, such as one over the character's limit; list_power_state states them, and a refusal names the rule it breaks.",
    input: powerInputSchema,
    output: preparedPowerStateSchema
  })
  preparePower(
    { owner, powerRef }: z.output<typeof powerInputSchema>,
    session: SessionContext
  ): Promise<z.output<typeof preparedPowerStateSchema>> {
    return this.commandBus.execute(new PreparePowerCommand(session, { owner, powerRef }));
  }

  @Tool({
    name: 'unprepare_power',
    description: 'Remove prepared runtime power state for one runtime subject.',
    input: powerInputSchema,
    output: unpreparePowerOutput
  })
  async unpreparePower(
    { owner, powerRef }: z.output<typeof powerInputSchema>,
    session: SessionContext
  ): Promise<z.output<typeof unpreparePowerOutput>> {
    await this.commandBus.execute(new UnpreparePowerCommand(session, { owner, powerRef }));
    return { ok: true as const };
  }
}
