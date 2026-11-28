import type { z } from 'zod';
import type { relationshipEdgeSchema, relationshipKindDefinitionSchema } from '@storywarden/rules';
import type { ModuleDiagnosticsSink } from '../../domain/module-diagnostics';

export type RelationshipEdge = z.infer<typeof relationshipEdgeSchema>;

type RelationshipKindDefinition = z.infer<typeof relationshipKindDefinitionSchema>;

/** Where a relationship edge is declared, so its diagnostics point at the right document. */
export type RelationshipScope = {
  sink: ModuleDiagnosticsSink;
  code: string;
  file: string;
  /** Path of the edge inside its document, e.g. `records[0].relationships[1]`. */
  path: string;
  definitionsFile: string;
};

function validateRelationshipQualifiers(
  scope: RelationshipScope,
  relationship: RelationshipEdge,
  relationshipDefinition: RelationshipKindDefinition | undefined
) {
  const { sink, code, file, definitionsFile } = scope;
  const qualifierDefinitions = new Map(
    relationshipDefinition?.qualifierKeys.map((qualifier) => [qualifier.key, qualifier]) ?? []
  );

  relationship.qualifiers.forEach((qualifier, qualifierIndex) => {
    const qualifierDefinition = qualifierDefinitions.get(qualifier.key);

    if (!qualifierDefinition) {
      sink.error({
        code,
        message: `Relationship kind "${relationship.kind}" uses undeclared qualifier key "${qualifier.key}"`,
        file,
        path: `${scope.path}.qualifiers[${qualifierIndex}].key`,
        related: [
          {
            file: definitionsFile,
            message: 'Declared qualifier keys are defined on relationship kinds here'
          }
        ]
      });
      return;
    }

    if (qualifierDefinition.type === qualifier.type) {
      return;
    }

    sink.error({
      code,
      message: `Relationship qualifier "${qualifier.key}" expected type "${qualifierDefinition.type}" but received "${qualifier.type}"`,
      file,
      path: `${scope.path}.qualifiers[${qualifierIndex}].type`,
      related: [
        {
          file: definitionsFile,
          message: 'Qualifier key types are declared here'
        }
      ]
    });
  });
}

/**
 * Checks an edge against its relationship kind definition: allowed source and target kinds,
 * then qualifier keys and types.
 */
export function validateRelationshipAgainstDefinition(
  scope: RelationshipScope,
  relationship: RelationshipEdge,
  relationshipDefinition: RelationshipKindDefinition | undefined,
  sourceKind: string
) {
  const { sink, code, file, definitionsFile } = scope;

  if (relationshipDefinition && !relationshipDefinition.sourceKinds.includes(sourceKind)) {
    sink.error({
      code,
      message: `Relationship kind "${relationship.kind}" does not allow source kind "${sourceKind}"`,
      file,
      path: `${scope.path}.kind`,
      related: [
        {
          file: definitionsFile,
          message: 'Relationship kind sourceKinds are declared here'
        }
      ]
    });
  }

  if (
    relationshipDefinition &&
    !relationshipDefinition.targetKinds.includes(relationship.target.kind)
  ) {
    sink.error({
      code,
      message: `Relationship kind "${relationship.kind}" does not allow target kind "${relationship.target.kind}"`,
      file,
      path: `${scope.path}.target.kind`,
      related: [
        {
          file: definitionsFile,
          message: 'Relationship kind targetKinds are declared here'
        }
      ]
    });
  }

  validateRelationshipQualifiers(scope, relationship, relationshipDefinition);
}
