import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import { indexCompendiumBundle, type CompendiumIndex } from './compendium-index.js';
import {
  validateRelationshipAgainstDefinition,
  type RelationshipEdge,
  type RelationshipScope
} from './relationship-checks.js';
import type { CompendiumValidationInput, LoadedRuleDocument } from './types.js';

type RuleIntegrityContext = {
  sink: ModuleDiagnosticsSink;
  ruleIds: Set<string>;
};

/** The loaded compendium a rule's sources and relationships resolve against. */
type RuleCompendiumScope = CompendiumValidationInput & {
  index: CompendiumIndex;
};

function validateRuleSources(
  { sink }: RuleIntegrityContext,
  compendium: RuleCompendiumScope,
  ruleDocument: LoadedRuleDocument
) {
  const rule = ruleDocument.rule;

  rule.source.forEach((sourceAttribution, sourceIndex) => {
    if (compendium.index.knownSourceIds.has(sourceAttribution.sourceId)) {
      return;
    }

    sink.error({
      code: 'module_rule_invalid',
      message: `Rule "${rule.id}" references unknown source id "${sourceAttribution.sourceId}"`,
      file: ruleDocument.relativePath,
      path: `source[${sourceIndex}].sourceId`,
      related: [
        {
          file: compendium.sourcesFile,
          message: 'Compendium sources are declared here'
        }
      ]
    });
  });
}

function validateRuleLinkedRules(
  { sink, ruleIds }: RuleIntegrityContext,
  ruleDocument: LoadedRuleDocument
) {
  const rule = ruleDocument.rule;

  rule.linkedRules.forEach((linkedRule, linkedRuleIndex) => {
    if (linkedRule.kind !== 'rules_section' || ruleIds.has(linkedRule.id)) {
      return;
    }

    sink.error({
      code: 'module_rule_invalid',
      message: `Rule "${rule.id}" references unknown linked rule "${linkedRule.id}"`,
      file: ruleDocument.relativePath,
      path: `linkedRules[${linkedRuleIndex}]`
    });
  });
}

/** Checks that a relationship target resolves to a rule or record inside this module pack. */
function validateRuleRelationshipTarget(
  { sink, ruleIds }: RuleIntegrityContext,
  compendium: RuleCompendiumScope,
  ruleDocument: LoadedRuleDocument,
  relationship: RelationshipEdge,
  relationshipScope: RelationshipScope
) {
  const rule = ruleDocument.rule;
  const { file, path } = relationshipScope;

  if (relationship.target.kind === 'rules_section') {
    if (!ruleIds.has(relationship.target.id)) {
      sink.error({
        code: 'module_rule_invalid',
        message: `Rule "${rule.id}" references unknown rules section target "${relationship.target.id}"`,
        file,
        path: `${path}.target`
      });
    }

    return;
  }

  if (!compendium.index.declaredKinds.has(relationship.target.kind)) {
    sink.error({
      code: 'module_rule_invalid',
      message: `Rule "${rule.id}" references undeclared target kind "${relationship.target.kind}"`,
      file,
      path: `${path}.target.kind`,
      related: [
        {
          file: compendium.definitionsFile,
          message: 'Declared compendium kinds are defined here'
        }
      ]
    });
    return;
  }

  const targetRef = `${relationship.target.kind}:${relationship.target.id}`;

  if (compendium.index.knownRefs.has(targetRef)) {
    return;
  }

  sink.error({
    code: 'module_rule_invalid',
    message: `Rule "${rule.id}" references unknown compendium target "${targetRef}"`,
    file,
    path: `${path}.target`,
    related: [
      {
        file: compendium.recipeFile,
        message: 'Rules relationships must resolve inside this module pack'
      }
    ]
  });
}

function validateRuleRelationships(
  context: RuleIntegrityContext,
  compendium: RuleCompendiumScope,
  ruleDocument: LoadedRuleDocument
) {
  const { sink } = context;
  const rule = ruleDocument.rule;

  rule.relationships.forEach((relationship, relationshipIndex) => {
    const relationshipScope: RelationshipScope = {
      sink,
      code: 'module_rule_invalid',
      file: ruleDocument.relativePath,
      path: `relationships[${relationshipIndex}]`,
      definitionsFile: compendium.definitionsFile
    };

    if (!compendium.index.declaredRelationshipKinds.has(relationship.kind)) {
      sink.error({
        code: 'module_rule_invalid',
        message: `Rule "${rule.id}" uses undeclared relationship kind "${relationship.kind}"`,
        file: ruleDocument.relativePath,
        path: `${relationshipScope.path}.kind`,
        related: [
          {
            file: compendium.definitionsFile,
            message: 'Relationship kinds are declared here'
          }
        ]
      });
    }

    validateRelationshipAgainstDefinition(
      relationshipScope,
      relationship,
      compendium.index.relationshipDefinitions.get(relationship.kind),
      'rules_section'
    );
    validateRuleRelationshipTarget(
      context,
      compendium,
      ruleDocument,
      relationship,
      relationshipScope
    );
  });
}

/**
 * Cross-checks loaded rules: linked rules must resolve inside this module and, when the module
 * ships a compendium, sources and relationships must resolve against it.
 */
export function validateLoadedRuleIntegrity(input: {
  sink: ModuleDiagnosticsSink;
  rules: LoadedRuleDocument[];
  compendium?: CompendiumValidationInput | null;
}) {
  const { sink, rules } = input;
  const context: RuleIntegrityContext = {
    sink,
    ruleIds: new Set(rules.map((ruleDocument) => ruleDocument.rule.id))
  };
  const compendium: RuleCompendiumScope | null = input.compendium
    ? { ...input.compendium, index: indexCompendiumBundle(input.compendium.bundle) }
    : null;

  rules.forEach((ruleDocument) => {
    if (compendium) {
      validateRuleSources(context, compendium, ruleDocument);
    }

    validateRuleLinkedRules(context, ruleDocument);

    if (!compendium) {
      return;
    }

    validateRuleRelationships(context, compendium, ruleDocument);
  });
}
