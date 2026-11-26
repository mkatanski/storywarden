import type { CadenceDefinitionsDocument } from '../../cadence/types.js';
import type { EffectsDocument, ResourcesDocument } from '../../character-state/types.js';
import type { NarrativeDefinitionsDocument } from '../../narrative-state/types.js';
import type { ResolutionProfile } from '../../resolution/types.js';
import type { ModuleDiagnosticsSink } from '../diagnostics.js';
import { validateLoadedCompendiumIntegrity } from './compendium-integrity.js';
import { validateLoadedRuleIntegrity } from './rule-integrity.js';
import type { CompendiumValidationInput, LoadedRuleDocument } from './types.js';

type ResolutionIntegrityInput = {
  profiles: ResolutionProfile[];
  profilesFile: string;
};

type CadenceIntegrityInput = {
  definitions: CadenceDefinitionsDocument;
  definitionsFile: string;
};

function validateInitiativeProfile(
  sink: ModuleDiagnosticsSink,
  cadence: CadenceIntegrityInput | null | undefined,
  resolution: ResolutionIntegrityInput | null | undefined
) {
  const resolutionProfileIds = new Set(resolution?.profiles.map((profile) => profile.id) ?? []);

  if (cadence?.definitions.initiative?.mode !== 'profile') {
    return;
  }

  const profileId = cadence.definitions.initiative.profileId;

  if (profileId && !resolutionProfileIds.has(profileId)) {
    sink.error({
      code: 'module_cadence_invalid',
      message: `initiative.profileId references unknown resolution profile id "${profileId}"`,
      file: cadence.definitionsFile,
      path: 'initiative.profileId',
      related: resolution
        ? [
            {
              file: resolution.profilesFile,
              message: 'Resolution profiles are declared here'
            }
          ]
        : undefined
    });
  }
}

function validateRestKindRecoveries(
  sink: ModuleDiagnosticsSink,
  resources: ResourcesDocument,
  resourcesFile: string,
  cadence: CadenceIntegrityInput | null | undefined
) {
  if (!cadence) {
    return;
  }

  const recoveryIds = new Set(resources.recoveries.map((recovery) => recovery.id));

  cadence.definitions.restKinds.forEach((restKind, restKindIndex) => {
    restKind.completionRecoveries.forEach((recoveryId, recoveryIndex) => {
      if (!recoveryIds.has(recoveryId)) {
        sink.error({
          code: 'module_cadence_invalid',
          message: `unknown completion recovery id "${recoveryId}"`,
          file: cadence.definitionsFile,
          path: `restKinds[${restKindIndex}].completionRecoveries[${recoveryIndex}]`,
          related: [
            {
              file: resourcesFile,
              message: 'Recoveries are declared here'
            }
          ]
        });
      }
    });
  });
}

function validateEffectDurationCounters(
  sink: ModuleDiagnosticsSink,
  effects: EffectsDocument,
  effectsFile: string,
  cadence: CadenceIntegrityInput | null | undefined
) {
  const counterIds = new Set(cadence?.definitions.counters.map((counter) => counter.id) ?? []);

  effects.effects.forEach((effect, effectIndex) => {
    if (effect.duration.kind === 'step_count' && !counterIds.has(effect.duration.counter)) {
      sink.error({
        code: 'module_cadence_invalid',
        message: `step_count duration references unknown cadence counter id "${effect.duration.counter}"`,
        file: effectsFile,
        path: `effects[${effectIndex}].duration.counter`,
        related: cadence
          ? [
              {
                file: cadence.definitionsFile,
                message: 'Cadence counters are declared here'
              }
            ]
          : undefined
      });
    }
  });
}

function addRuleDuplicateIssue(
  sink: ModuleDiagnosticsSink,
  duplicate: LoadedRuleDocument,
  first: LoadedRuleDocument
) {
  sink.error({
    code: 'module_rule_invalid',
    message: `Duplicate rule id "${duplicate.rule.id}"`,
    file: duplicate.relativePath,
    path: 'id',
    related: [
      {
        file: first.relativePath,
        path: 'id',
        message: 'First declaration'
      }
    ]
  });
}

function reportDuplicateRules(sink: ModuleDiagnosticsSink, rules: LoadedRuleDocument[]) {
  const seenRuleIds = new Map<string, LoadedRuleDocument>();

  rules.forEach((ruleDocument) => {
    const firstRule = seenRuleIds.get(ruleDocument.rule.id);

    if (firstRule) {
      addRuleDuplicateIssue(sink, ruleDocument, firstRule);
      return;
    }

    seenRuleIds.set(ruleDocument.rule.id, ruleDocument);
  });
}

/**
 * Cross-checks the loaded sections against each other: cadence against resolution, resources
 * and effects, then rules, then the compendium.
 */
export function validateLoadedModuleIntegrity(input: {
  sink: ModuleDiagnosticsSink;
  resourcesFile: string;
  effectsFile: string;
  resources: ResourcesDocument | null;
  effects: EffectsDocument | null;
  resolution?: ResolutionIntegrityInput | null;
  cadence?: CadenceIntegrityInput | null;
  narrative?: {
    definitions: NarrativeDefinitionsDocument;
    definitionsFile: string;
  } | null;
  compendium?: CompendiumValidationInput | null;
  rules: LoadedRuleDocument[];
}) {
  const { sink, resources, effects, resolution, cadence, compendium, rules } = input;

  validateInitiativeProfile(sink, cadence, resolution);

  if (resources) {
    validateRestKindRecoveries(sink, resources, input.resourcesFile, cadence);
  }

  if (effects) {
    validateEffectDurationCounters(sink, effects, input.effectsFile, cadence);
  }

  reportDuplicateRules(sink, rules);

  validateLoadedRuleIntegrity({
    sink,
    rules,
    compendium
  });

  if (compendium) {
    validateLoadedCompendiumIntegrity({
      sink,
      compendium: compendium.bundle,
      ruleIds: new Set(rules.map((ruleDocument) => ruleDocument.rule.id)),
      definitionsFile: compendium.definitionsFile,
      sourcesFile: compendium.sourcesFile,
      recipeFile: compendium.recipeFile
    });
  }
}
