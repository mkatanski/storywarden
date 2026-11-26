import type { z } from 'zod';
import type { compendiumRecordSchema } from '../../rules/types.js';
import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import type { CompendiumIndex } from './compendium-index.js';
import {
  validateRelationshipAgainstDefinition,
  type RelationshipEdge,
  type RelationshipScope
} from './relationship-checks.js';

type CompendiumRecord = z.infer<typeof compendiumRecordSchema>;

export type CompendiumIntegrityContext = {
  sink: ModuleDiagnosticsSink;
  index: CompendiumIndex;
  ruleIds: Set<string>;
  definitionsFile: string;
  sourcesFile: string;
  recipeFile: string;
};

/** The file a record was declared in and its index inside that file. */
export type CompendiumRecordLocation = {
  file: string;
  recordIndex: number;
};

type RecordScope = {
  context: CompendiumIntegrityContext;
  record: CompendiumRecord;
  location: CompendiumRecordLocation;
};

function validateRecordKind({ context, record, location }: RecordScope) {
  if (context.index.declaredKinds.has(record.kind)) {
    return;
  }

  context.sink.error({
    code: 'module_compendium_invalid',
    message: `Record "${record.kind}:${record.id}" uses undeclared kind "${record.kind}"`,
    file: location.file,
    path: `records[${location.recordIndex}].kind`,
    related: [
      {
        file: context.definitionsFile,
        message: 'Declared compendium kinds are defined here'
      }
    ]
  });
}

function validateRecordFacets({ context, record, location }: RecordScope) {
  const kindDefinition = context.index.kindDefinitions.get(record.kind);
  const allowedFacetKeys = new Set(kindDefinition?.filterableFacetKeys ?? []);

  record.facets.forEach((facet, facetIndex) => {
    if (!kindDefinition || allowedFacetKeys.has(facet.key)) {
      return;
    }

    context.sink.error({
      code: 'module_compendium_invalid',
      message: `Record "${record.kind}:${record.id}" uses undeclared facet key "${facet.key}" for kind "${record.kind}"`,
      file: location.file,
      path: `records[${location.recordIndex}].facets[${facetIndex}].key`,
      related: [
        {
          file: context.definitionsFile,
          message: 'Allowed facet keys are declared on compendium kinds here'
        }
      ]
    });
  });
}

function validateRecordLinkedRules({ context, record, location }: RecordScope) {
  record.linkedRules.forEach((linkedRule, linkedRuleIndex) => {
    if (linkedRule.kind === 'rules_section' && context.ruleIds.has(linkedRule.id)) {
      return;
    }

    context.sink.error({
      code: 'module_compendium_invalid',
      message: `Record "${record.kind}:${record.id}" references unknown linked rule "${linkedRule.id}"`,
      file: location.file,
      path: `records[${location.recordIndex}].linkedRules[${linkedRuleIndex}]`,
      related: [
        {
          file: context.definitionsFile,
          message: 'Rules must stay scoped to this module pack'
        }
      ]
    });
  });
}

function validateRecordSources({ context, record, location }: RecordScope) {
  record.source.forEach((sourceAttribution, sourceIndex) => {
    if (context.index.knownSourceIds.has(sourceAttribution.sourceId)) {
      return;
    }

    context.sink.error({
      code: 'module_compendium_invalid',
      message: `Record "${record.kind}:${record.id}" references unknown source id "${sourceAttribution.sourceId}"`,
      file: location.file,
      path: `records[${location.recordIndex}].source[${sourceIndex}].sourceId`,
      related: [
        {
          file: context.sourcesFile,
          message: 'Compendium sources are declared here'
        }
      ]
    });
  });
}

/** Checks that a relationship kind is declared and allowed for the record's own kind. */
function validateRecordRelationshipKind(
  { context, record }: RecordScope,
  relationship: RelationshipEdge,
  relationshipScope: RelationshipScope
) {
  const { file, path } = relationshipScope;
  const kindDefinition = context.index.kindDefinitions.get(record.kind);

  if (!context.index.declaredRelationshipKinds.has(relationship.kind)) {
    context.sink.error({
      code: 'module_compendium_invalid',
      message: `Record "${record.kind}:${record.id}" uses undeclared relationship kind "${relationship.kind}"`,
      file,
      path: `${path}.kind`,
      related: [
        {
          file: context.definitionsFile,
          message: 'Relationship kinds are declared here'
        }
      ]
    });
  }

  if (kindDefinition && !kindDefinition.relationshipKinds.includes(relationship.kind)) {
    context.sink.error({
      code: 'module_compendium_invalid',
      message: `Record "${record.kind}:${record.id}" uses relationship kind "${relationship.kind}" not allowed for source kind "${record.kind}"`,
      file,
      path: `${path}.kind`,
      related: [
        {
          file: context.definitionsFile,
          message: 'Per-kind allowed relationship kinds are declared here'
        }
      ]
    });
  }
}

/** Checks that a relationship target resolves to a rule or record inside this module pack. */
function validateRecordRelationshipTarget(
  { context, record }: RecordScope,
  relationship: RelationshipEdge,
  relationshipScope: RelationshipScope
) {
  const { file, path } = relationshipScope;

  if (relationship.target.kind === 'rules_section') {
    if (!context.ruleIds.has(relationship.target.id)) {
      context.sink.error({
        code: 'module_compendium_invalid',
        message: `Record "${record.kind}:${record.id}" references unknown rules section target "${relationship.target.id}"`,
        file,
        path: `${path}.target`,
        related: [
          {
            file: context.definitionsFile,
            message: 'Rules relationships must resolve inside this module'
          }
        ]
      });
    }

    return;
  }

  if (!context.index.declaredKinds.has(relationship.target.kind)) {
    context.sink.error({
      code: 'module_compendium_invalid',
      message: `Record "${record.kind}:${record.id}" references undeclared target kind "${relationship.target.kind}"`,
      file,
      path: `${path}.target.kind`,
      related: [
        {
          file: context.definitionsFile,
          message: 'Declared compendium kinds are defined here'
        }
      ]
    });
    return;
  }

  const targetRef = `${relationship.target.kind}:${relationship.target.id}`;

  if (context.index.knownRefs.has(targetRef)) {
    return;
  }

  context.sink.error({
    code: 'module_compendium_invalid',
    message: `Record "${record.kind}:${record.id}" references unknown compendium target "${targetRef}"`,
    file,
    path: `${path}.target`,
    related: [
      {
        file: context.recipeFile,
        message: 'Recipes can only traverse records declared in this module pack'
      }
    ]
  });
}

function validateRecordRelationships(recordScope: RecordScope) {
  const { context, record, location } = recordScope;

  record.relationships.forEach((relationship, relationshipIndex) => {
    const relationshipScope: RelationshipScope = {
      sink: context.sink,
      code: 'module_compendium_invalid',
      file: location.file,
      path: `records[${location.recordIndex}].relationships[${relationshipIndex}]`,
      definitionsFile: context.definitionsFile
    };

    validateRecordRelationshipKind(recordScope, relationship, relationshipScope);
    validateRelationshipAgainstDefinition(
      relationshipScope,
      relationship,
      context.index.relationshipDefinitions.get(relationship.kind),
      record.kind
    );
    validateRecordRelationshipTarget(recordScope, relationship, relationshipScope);
  });
}

/** Checks one record's kind, facets, linked rules, sources and relationships, in that order. */
export function validateCompendiumRecord(
  context: CompendiumIntegrityContext,
  record: CompendiumRecord,
  location: CompendiumRecordLocation
) {
  const recordScope: RecordScope = { context, record, location };

  validateRecordKind(recordScope);
  validateRecordFacets(recordScope);
  validateRecordLinkedRules(recordScope);
  validateRecordSources(recordScope);
  validateRecordRelationships(recordScope);
}
