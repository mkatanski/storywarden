import { Ajv } from 'ajv';
import type { NarrativeDefinitionsDocument } from '../types.js';

export type RelationshipKindDefinition = NarrativeDefinitionsDocument['relationshipKinds'][number];
export type ConsequenceKindDefinition = NarrativeDefinitionsDocument['consequenceKinds'][number];
export type ThreadKindDefinition = NarrativeDefinitionsDocument['threadKinds'][number];
export type DetailSchemaValidator = ReturnType<Ajv['compile']>;

function compileDetailSchemaValidators(definitions: NarrativeDefinitionsDocument | undefined) {
  if (!definitions) {
    return new Map<string, DetailSchemaValidator>();
  }

  const ajv = new Ajv({
    allErrors: true,
    strict: true
  });

  return new Map(
    Object.entries(definitions.detailSchemas).map(
      ([schemaId, schema]) => [schemaId, ajv.compile(schema)] as const
    )
  );
}

/**
 * Looks up the relationship, consequence and thread kinds a system module defines. Without a
 * definitions document every kind is accepted and every lookup returns `null`.
 */
export function createNarrativeKindCatalog(definitions: NarrativeDefinitionsDocument | undefined) {
  const relationshipKinds = new Map(
    (definitions?.relationshipKinds ?? []).map((definition) => [definition.id, definition] as const)
  );
  const consequenceKinds = new Map(
    (definitions?.consequenceKinds ?? []).map((definition) => [definition.id, definition] as const)
  );
  const detailSchemaValidators: ReadonlyMap<string, DetailSchemaValidator> =
    compileDetailSchemaValidators(definitions);
  const threadKinds = new Map(
    (definitions?.threadKinds ?? []).map((definition) => [definition.id, definition] as const)
  );

  function relationshipDefinition(kind: string) {
    if (!definitions) {
      return null;
    }

    const definition = relationshipKinds.get(kind);

    if (!definition) {
      throw new Error(`Unknown relationship kind: ${kind}`);
    }

    return definition;
  }

  function consequenceDefinition(kind: string) {
    if (!definitions) {
      return null;
    }

    const definition = consequenceKinds.get(kind);

    if (!definition) {
      throw new Error(`Unknown consequence kind: ${kind}`);
    }

    return definition;
  }

  function threadDefinition(kind: string) {
    if (!definitions) {
      return null;
    }

    const definition = threadKinds.get(kind);

    if (!definition) {
      throw new Error(`Unknown thread kind: ${kind}`);
    }

    return definition;
  }

  return {
    relationshipDefinition,
    consequenceDefinition,
    threadDefinition,
    detailSchemaValidators
  };
}
