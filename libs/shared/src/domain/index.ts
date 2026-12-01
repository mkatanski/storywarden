// Public API of @storywarden/shared/domain: the shared kernel several contexts use as their common
// language, and the domain base classes.
export { AggregateRoot } from './aggregate-root';
export { Entity } from './entity';
export { localeSchema } from './locale';
export type { PackScopedRef } from './pack-scoped-ref';
export { packScopedRefSchema } from './pack-scoped-ref';
export type {
  CampaignContext,
  SessionContext,
  SystemModulePin,
  TurnMetadata
} from './play-context';
export type { RuntimeSubjectRef } from './runtime-subject';
export { runtimeSubjectKindSchema, runtimeSubjectRefSchema } from './runtime-subject';
export { ValueObject } from './value-object';
export { VersionedAggregateRoot } from './versioned-aggregate-root';
export type { RecordedEvent } from './versioned-aggregate-root';
export type { Visibility } from './visibility';
export { mostRestrictiveVisibility, visibilitySchema } from './visibility';
