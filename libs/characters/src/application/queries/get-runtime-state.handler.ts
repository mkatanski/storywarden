import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { promiseTry } from '@storywarden/shared/util';
import type { RuntimeStateReadModel } from '../../domain/read-models/runtime-state.read-model';
import { CharacterScope } from '../characters/character-scope';
import { RuntimeSubjectEffectRepository } from '../ports/runtime-subject-effect.repository';
import { RuntimeSubjectResourceRepository } from '../ports/runtime-subject-resource.repository';
import { assertScopedSubject } from '../runtime-subjects';
import { GetRuntimeStateQuery } from './get-runtime-state.query';

/**
 * Reads the subject's resources and active effects as stored, once the subject is in the
 * campaign's scope.
 */
@QueryHandler(GetRuntimeStateQuery)
export class GetRuntimeStateHandler implements IQueryHandler<GetRuntimeStateQuery> {
  constructor(
    private readonly scope: CharacterScope,
    private readonly resources: RuntimeSubjectResourceRepository,
    private readonly effects: RuntimeSubjectEffectRepository
  ) {}

  // The reads are synchronous: `promiseTry` turns their throw into the rejection the bus returns.
  execute({ session, subject }: GetRuntimeStateQuery): Promise<RuntimeStateReadModel> {
    return promiseTry(() => {
      const scopedSubject = assertScopedSubject(this.scope, session, subject);

      return {
        subject: scopedSubject,
        resources: this.resources.listBySubject(scopedSubject).map((resource) => ({
          subject: resource.subject,
          resourceId: resource.resourceId,
          currentValue: resource.currentValue,
          maxValue: resource.maxValue,
          visibility: resource.visibility
        })),
        effects: this.effects.listActiveBySubject(scopedSubject).map((effect) => ({
          id: effect.id,
          subject: effect.subject,
          effectId: effect.effectId,
          status: effect.status,
          visibility: effect.visibility,
          durationJson: effect.durationJson,
          stateJson: effect.stateJson,
          ...(effect.exclusiveSlotKey ? { exclusiveSlotKey: effect.exclusiveSlotKey } : {})
        }))
      };
    });
  }
}
