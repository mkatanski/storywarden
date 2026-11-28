import type { SystemModulePin } from '@storywarden/shared/domain';
import { compileJsonSchema, type JsonSchemaValidator } from '@storywarden/shared/util';
import type { NarrativeDefinitionsDocument } from '../../domain/narrative.types';
import type { NarrativeSystemSource } from '../ports/narrative-system-source.port';

export type RelationshipKindDefinition = NarrativeDefinitionsDocument['relationshipKinds'][number];
export type ConsequenceKindDefinition = NarrativeDefinitionsDocument['consequenceKinds'][number];
export type ThreadKindDefinition = NarrativeDefinitionsDocument['threadKinds'][number];
export type DetailSchemaValidator = JsonSchemaValidator;

function compileDetailSchemaValidators(definitions: NarrativeDefinitionsDocument | undefined) {
  if (!definitions) {
    return new Map<string, DetailSchemaValidator>();
  }

  return new Map(
    Object.entries(definitions.detailSchemas).map(
      ([schemaId, schema]) => [schemaId, compileJsonSchema(schema)] as const
    )
  );
}

/**
 * Looks up the relationship, consequence and thread kinds a system module defines. Without a
 * definitions document every kind is accepted and every lookup returns `null`.
 */
export class NarrativeKindCatalog {
  private readonly relationshipKinds: ReadonlyMap<string, RelationshipKindDefinition>;
  private readonly consequenceKinds: ReadonlyMap<string, ConsequenceKindDefinition>;
  private readonly detailSchemaValidators: ReadonlyMap<string, DetailSchemaValidator>;
  private readonly threadKinds: ReadonlyMap<string, ThreadKindDefinition>;

  constructor(private readonly definitions: NarrativeDefinitionsDocument | undefined) {
    this.relationshipKinds = new Map(
      (definitions?.relationshipKinds ?? []).map(
        (definition) => [definition.id, definition] as const
      )
    );
    this.consequenceKinds = new Map(
      (definitions?.consequenceKinds ?? []).map(
        (definition) => [definition.id, definition] as const
      )
    );
    this.detailSchemaValidators = compileDetailSchemaValidators(definitions);
    this.threadKinds = new Map(
      (definitions?.threadKinds ?? []).map((definition) => [definition.id, definition] as const)
    );
  }

  relationshipDefinition(kind: string): RelationshipKindDefinition | null {
    if (!this.definitions) {
      return null;
    }

    const definition = this.relationshipKinds.get(kind);

    if (!definition) {
      throw new Error(`Unknown relationship kind: ${kind}`);
    }

    return definition;
  }

  consequenceDefinition(kind: string): ConsequenceKindDefinition | null {
    if (!this.definitions) {
      return null;
    }

    const definition = this.consequenceKinds.get(kind);

    if (!definition) {
      throw new Error(`Unknown consequence kind: ${kind}`);
    }

    return definition;
  }

  threadDefinition(kind: string): ThreadKindDefinition | null {
    if (!this.definitions) {
      return null;
    }

    const definition = this.threadKinds.get(kind);

    if (!definition) {
      throw new Error(`Unknown thread kind: ${kind}`);
    }

    return definition;
  }

  /** The compiled validator of a detail schema, or `undefined` if the document has none by that id. */
  detailSchemaValidator(schemaId: string): DetailSchemaValidator | undefined {
    return this.detailSchemaValidators.get(schemaId);
  }
}

/**
 * The kind catalog of each pinned module, built on its first use and kept, as game-systems keeps
 * the module itself: compiling the detail schemas once per pin, not once per call. A build that
 * throws keeps nothing.
 */
export class NarrativeKindCatalogs {
  private readonly catalogs = new Map<string, NarrativeKindCatalog>();

  constructor(private readonly systems: NarrativeSystemSource) {}

  get(pin: SystemModulePin): NarrativeKindCatalog {
    const key = `${pin.systemModuleId}@${pin.systemModuleVersion}`;
    const cached = this.catalogs.get(key);

    if (cached) {
      return cached;
    }

    const catalog = new NarrativeKindCatalog(this.systems.get(pin).narrative?.definitions);

    this.catalogs.set(key, catalog);
    return catalog;
  }
}
