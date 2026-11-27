export const LAZY_MODULE_OPTIONS = Symbol("effex:lazy-module-options");

export interface LazyModuleOptions<Options = unknown> {
  readonly [LAZY_MODULE_OPTIONS]: true;
  readonly useFactory: (...dependencies: readonly (readonly unknown[])[]) => Options;
  readonly inject?: unknown;
}
