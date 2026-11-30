// Public API of the srd5e-v1 plugin: the advancement-derived-state provider of the 5e SRD
// modules, which game-systems' `BuiltInAdvancementProviders` registers, and the lookup it reads a
// module's compendium through.
export { srd5eV1Provider } from './provider';
export type { Srd5eLookup } from './lookup';
