import { randomUUID } from 'node:crypto';
import * as z from 'zod';
import { promiseTry } from '@storywarden/shared/util';
import { mostRestrictiveVisibility } from '@storywarden/shared/domain';
import type { EventMetadata } from '@storywarden/audit';
import type { NarrativeConsequenceRow } from '../../infrastructure/persistence/sqlite-narrative-consequence.repository';
import type { NarrativeInfluenceService } from '../../application/narrative-influence.service';
import type { NarrativeStateService } from '../../application/narrative-state.service';
import type { NarrativeThreadRow } from '../../infrastructure/persistence/sqlite-narrative-thread.repository';
import type { PendingNarrativeInfluenceRepository } from '../../infrastructure/persistence/sqlite-pending-narrative-influence.repository';
import type { RelationshipStateRow } from '../../infrastructure/persistence/sqlite-relationship-state.repository';
import type { TransactionRunner } from '@storywarden/core/database';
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
 * What the narrative influence tool uses: whether the session has a turn context, the turn
 * metadata, the campaign's narrative state it cites, and where it records the influence.
 */
export type NarrativeInfluenceToolsDeps = {
  /** Whether a turn context is configured; gates `record_narrative_influence`. */
  turnContextAvailable: boolean;
  transaction: TransactionRunner;
  getEventMetadata: () => Required<EventMetadata> | undefined;
  narrativeStateService: Pick<NarrativeStateService, 'listNarrativeState'>;
  pendingNarrativeInfluences: Pick<PendingNarrativeInfluenceRepository, 'enqueue'>;
  narrativeInfluenceService: Pick<NarrativeInfluenceService, 'persist'>;
};

/**
 * The tool that records how narrative state influenced the current turn. It is listed only when
 * the session has a turn context. An influence without an outcome event waits as a pending
 * influence until the turn finalizes it.
 */
export class NarrativeInfluenceTools {
  constructor(private readonly deps: NarrativeInfluenceToolsDeps) {}

  @Tool({
    name: 'record_narrative_influence',
    description: 'Record a narrative influence explanation linked to the current turn.',
    input: recordNarrativeInfluenceInput,
    output: narrativeInfluenceExplanationSchema,
    isAvailable: (tools: NarrativeInfluenceTools) => tools.deps.turnContextAvailable
  })
  recordNarrativeInfluence({
    stateIds,
    outcomeEventId,
    summary
  }: z.output<typeof recordNarrativeInfluenceInput>): Promise<
    z.output<typeof narrativeInfluenceExplanationSchema>
  > {
    return promiseTry(() =>
      this.deps.transaction.run(() => {
        const metadata = this.deps.getEventMetadata();

        if (!metadata) {
          throw new Error('record_narrative_influence requires turn metadata');
        }

        const states = stateIds.map((stateId) => {
          const row = this.findNarrativeStateById(stateId);

          if (!row) {
            throw new Error(`Narrative state not found: ${stateId}`);
          }

          return row;
        });
        const visibility = mostRestrictiveVisibility(states.map((state) => state.visibility));
        const explanationRef = randomUUID();

        if (outcomeEventId === undefined) {
          const pendingRecord = this.deps.pendingNarrativeInfluences.enqueue({
            explanationRef,
            turnId: metadata.turnId,
            policyVersionId: metadata.policyVersionId,
            stateIds,
            visibility,
            summary
          });

          return { ...pendingRecord, eventId: null, outcomeEventId: null };
        }

        const explanation = this.deps.narrativeInfluenceService.persist(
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

  private findNarrativeStateById(stateId: string): NarrativeStateRow | null {
    const snapshot = this.deps.narrativeStateService.listNarrativeState();

    return (
      snapshot.relationships.find((row) => row.id === stateId) ??
      snapshot.consequences.find((row) => row.id === stateId) ??
      snapshot.threads.find((row) => row.id === stateId) ??
      null
    );
  }
}
