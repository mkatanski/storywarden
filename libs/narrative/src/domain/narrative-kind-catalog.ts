import { compileJsonSchema, type JsonSchemaValidator } from '@storywarden/shared/util';
import type { NarrativeDefinitionsDocument } from './narrative.types';
import {
  ConsequenceKind,
  RelationshipKind,
  ThreadKind,
  type ConsequenceKindDefinition,
  type RelationshipKindDefinition,
  type ThreadKindDefinition
} from './narrative-kinds';
import { UnknownNarrativeKindError } from './unknown-narrative-kind.error';

function compileDetailSchemaValidators(definitions: NarrativeDefinitionsDocument | undefined) {
  if (!definitions) {
    return new Map<string, JsonSchemaValidator>();
  }

  return new Map(
    Object.entries(definitions.detailSchemas).map(
      ([schemaId, schema]) => [schemaId, compileJsonSchema(schema)] as const
    )
  );
}

/**
 * The relationship, consequence and thread kinds a system module defines, each with the rules its
 * definition sets. Without a definitions document every kind is accepted and carries no rules;
 * with one, a kind it does not define is unknown. Building the catalog compiles the detail schemas.
 */
export class NarrativeKindCatalog {
  private readonly relationshipKinds: ReadonlyMap<string, RelationshipKindDefinition>;
  private readonly consequenceKinds: ReadonlyMap<string, ConsequenceKindDefinition>;
  private readonly detailSchemaValidators: ReadonlyMap<string, JsonSchemaValidator>;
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

  relationship(kind: string): RelationshipKind {
    return new RelationshipKind(
      kind,
      this.definitionOf('relationship', this.relationshipKinds, kind)
    );
  }

  consequence(kind: string): ConsequenceKind {
    const definition = this.definitionOf('consequence', this.consequenceKinds, kind);

    return new ConsequenceKind(
      kind,
      definition,
      definition ? this.detailSchemaValidators.get(definition.detailSchema) : undefined
    );
  }

  thread(kind: string): ThreadKind {
    return new ThreadKind(kind, this.definitionOf('thread', this.threadKinds, kind));
  }

  private definitionOf<TDefinition>(
    category: 'relationship' | 'consequence' | 'thread',
    kinds: ReadonlyMap<string, TDefinition>,
    kind: string
  ): TDefinition | null {
    if (!this.definitions) {
      return null;
    }

    const definition = kinds.get(kind);

    if (!definition) {
      throw new UnknownNarrativeKindError(category, kind);
    }

    return definition;
  }
}
