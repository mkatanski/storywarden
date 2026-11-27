// Public API of the dnd5e-srd-v1 plugin: the advancement-derived-state provider of the D&D 5e SRD
// modules. Composition registers it in the built-in provider registry.
export { createDnd5eSrdV1DefaultLookup, dnd5eSrdV1Provider } from './provider.js';
export type { Dnd5eSrdLookup } from './provider.js';
