import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import { mostRestrictiveVisibility, type SessionContext } from '@storywarden/shared/domain';
import type { NarrativeConsequenceRow } from '../../domain/narrative-consequence.types';
import type { NarrativeThreadRow } from '../../domain/narrative-thread.types';
import type { RelationshipStateRow } from '../../domain/relationship-state.types';
import { NarrativeInfluenceService } from '../../application/narrative-influence.service';
import { NarrativeStateService } from '../../application/narrative-state.service';
import { PendingNarrativeInfluenceRepository } from '../../application/ports/pending-narrative-influence.repository';
import { TransactionRunner } from '@storywarden/core/database';
import {
  Tool,
  nonEmptyStringInputSchema,
  stringOrNumberIdInputSchema
} from '@storywarden/core/mcp';
import { narrativeInfluenceExplanationSchema } from './dto/narrative.dto';

type NarrativeStateRow = RelationshipStateRow | NarrativeConsequenceRow | NarrativeThreadRow;

const recordNarrativeInfluenceInput = z
  .object({
    stateIds: z.array(stringOrNumberIdInputSchema).min(1),
    outcomeEventId: z.number().int().optional(),
    summary: nonEmptyStringInputSchema
  })
  .strict();

/**
 * The tool that records how the campaign's narrative state influenced the current turn. It is
 * listed only when the registry is built with a turn context. An influence without an outcome event
 * waits as a pending influence until the turn finalizes it.
 */
@Injectable()
export class NarrativeInfluenceTools {
  constructor(
    private readonly narrativeStateService: NarrativeStateService,
    private readonly pendingNarrativeInfluences: PendingNarrativeInfluenceRepository,
    private readonly narrativeInfluenceService: NarrativeInfluenceService,
    private readonly transaction: TransactionRunner
  ) {}

  @Tool({
    name: 'record_narrative_influence',
    description: 'Record a narrative influence explanation linked to the current turn.',
    input: recordNarrativeInfluenceInput,
    output: narrativeInfluenceExplanationSchema,
    isAvailable: ({ turnContextAvailable }) => turnContextAvailable
  })
  recordNarrativeInfluence(
    { stateIds, outcomeEventId, summary }: z.output<typeof recordNarrativeInfluenceInput>,
    session: SessionContext
  ): Promise<z.output<typeof narrativeInfluenceExplanationSchema>> {
    return promiseTry(() =>
      this.transaction.run(() => {
        const metadata = session.turn;

        if (!metadata) {
          throw new Error('record_narrative_influence requires turn metadata');
        }

        const states = stateIds.map((stateId) => {
          const row = this.findNarrativeStateById(session, stateId);

          if (!row) {
            throw new Error(`Narrative state not found: ${stateId}`);
          }

          return row;
        });
        const visibility = mostRestrictiveVisibility(states.map((state) => state.visibility));
        const explanationRef = randomUUID();

        if (outcomeEventId === undefined) {
          const pendingRecord = this.pendingNarrativeInfluences.enqueue({
            explanationRef,
            turnId: metadata.turnId,
            policyVersionId: metadata.policyVersionId,
            stateIds,
            visibility,
            summary
          });

          return { ...pendingRecord, eventId: null, outcomeEventId: null };
        }

        const explanation = this.narrativeInfluenceService.persist(
          session,
          {
            explanationRef,
            turnId: metadata.turnId,
            policyVersionId: metadata.policyVersionId,
            stateIds,
            visibility,
            decisionKind: 'narrative_influence',
            summary,
            createdAt: new Date().toISOString()
          },
          outcomeEventId,
          metadata
        );

        return { ...explanation, decisionKind: 'narrative_influence' as const };
      })
    );
  }

  private findNarrativeStateById(
    session: SessionContext,
    stateId: string
  ): NarrativeStateRow | null {
    const snapshot = this.narrativeStateService.listNarrativeState(session);

    return (
      snapshot.relationships.find((row) => row.id === stateId) ??
      snapshot.consequences.find((row) => row.id === stateId) ??
      snapshot.threads.find((row) => row.id === stateId) ??
      null
    );
  }
}
