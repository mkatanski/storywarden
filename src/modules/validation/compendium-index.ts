import type { LoadedCompendiumValidationBundle } from './types.js';

/** Lookup tables over one compendium bundle, shared by the rule and compendium integrity checks. */
export type CompendiumIndex = ReturnType<typeof indexCompendiumBundle>;

export function indexCompendiumBundle(bundle: LoadedCompendiumValidationBundle) {
  const kindDefinitions = new Map(
    bundle.definitions.kinds.map((kindDefinition) => [kindDefinition.id, kindDefinition])
  );
  const relationshipDefinitions = new Map(
    bundle.definitions.relationshipKinds.map((relationshipKind) => [
      relationshipKind.id,
      relationshipKind
    ])
  );

  return {
    kindDefinitions,
    relationshipDefinitions,
    declaredKinds: new Set(kindDefinitions.keys()),
    declaredRelationshipKinds: new Set(relationshipDefinitions.keys()),
    knownSourceIds: new Set(bundle.sources.sources.map((sourceDefinition) => sourceDefinition.id)),
    knownRefs: new Set(bundle.records.map((record) => `${record.kind}:${record.id}`))
  };
}
