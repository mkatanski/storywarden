import { Global, Module } from '@nestjs/common';

/**
 * The bindings of the ports that point up the dependency graph: a port one context owns and a
 * context that depends on it implements, such as the system definitions `game-systems` serves.
 * Neither context module can bind such a port without importing the other, so the bindings live
 * here, in the library that depends on every context. A binding joins this module with the first
 * Nest provider that injects its port; none does yet.
 */
@Global()
@Module({})
export class ContextPortsModule {}
