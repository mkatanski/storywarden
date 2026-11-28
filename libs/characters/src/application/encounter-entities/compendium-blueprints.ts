import type { RulesRepository } from '@storywarden/rules';
import type { EncounterBlueprint, EntityBlueprintRef } from '../../domain/encounter-entity.types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Encounter blueprints from the campaign's rules pack: a blueprint ref names a compendium entry,
 * whose name, summary and data become the new entity's name, summary and module state.
 */
export class CompendiumBlueprints {
  constructor(
    private readonly rules: Pick<RulesRepository, 'getCompendiumEntry'>,
    private readonly packId: string
  ) {}

  /** The blueprint of the compendium entry the ref names; throws when the pack has none. */
  resolve(blueprintRef: EntityBlueprintRef): EncounterBlueprint {
    const record = this.rules.getCompendiumEntry({
      packId: this.packId,
      kind: blueprintRef.kind,
      idOrName: blueprintRef.id
    });

    if (!record) {
      throw new Error(`Encounter blueprint not found: ${blueprintRef.kind}:${blueprintRef.id}`);
    }

    return {
      name: record.name,
      summary: [record.summary],
      moduleState: isPlainObject(record.data) ? record.data : {}
    };
  }
}
