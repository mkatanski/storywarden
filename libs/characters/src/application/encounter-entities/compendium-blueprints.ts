import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { RulesRepository } from '@storywarden/rules';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import type { EncounterBlueprint, EntityBlueprintRef } from '../../domain/encounter-entity.types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Encounter blueprints from the rules pack of the campaign's pinned module: a blueprint ref names
 * a compendium entry, whose name, summary and data become the new entity's name, summary and
 * module state.
 */
@Injectable()
export class CompendiumBlueprints {
  constructor(
    private readonly rules: RulesRepository,
    private readonly systems: CharactersSystemSource
  ) {}

  /** The blueprint of the compendium entry the ref names; throws when the pack has none. */
  resolve(campaign: CampaignContext, blueprintRef: EntityBlueprintRef): EncounterBlueprint {
    const system = this.systems.get(campaign.system);
    const record = this.rules.getCompendiumEntry({
      // The id the rules pack built from the module is indexed under.
      packId: `${system.id}@${system.version}`,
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
