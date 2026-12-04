import type { InjectionToken, ModuleFactoryArguments, Token } from "@efkit/core";
import type { AdapterDefinition } from "@efkit/core/extension";
import type { CacheAdapter, CacheConfiguration, CacheKind, CachePolicy } from "./cache.js";

export interface CacheDefaults {
  readonly localCapacity?: number;
  readonly localTtl?: number;
}

export interface CacheRegistration {
  readonly token: InjectionToken<unknown>;
  readonly kind: CacheKind;
  readonly namespace: string;
  readonly inject?: readonly Token[];
  readonly useFactory: (...dependencies: never[]) => unknown;
}

type FactoryArguments<Registration extends CacheRegistration> = Registration extends {
  readonly inject: infer Deps extends readonly Token[];
}
  ? ModuleFactoryArguments<Deps>
  : [];

type CheckedRegistration<Registration extends CacheRegistration> =
  Registration["token"] extends InjectionToken<
    CachePolicy<infer Args, infer A, infer Kind, infer _E, infer _R>
  >
    ? Registration & {
        readonly kind: Kind;
        readonly useFactory: (
          ...dependencies: FactoryArguments<Registration>
        ) =>
          | Omit<CacheConfiguration<Args, A>, "namespace">
          | Promise<Omit<CacheConfiguration<Args, A>, "namespace">>;
      }
    : never;

export type CheckedRegistrations<Registrations extends readonly CacheRegistration[]> = {
  readonly [Index in keyof Registrations]: Registrations[Index] extends CacheRegistration
    ? CheckedRegistration<Registrations[Index]>
    : never;
};

export interface UseCacheOptions<
  Registrations extends readonly CacheRegistration[],
  Deps extends readonly Token[],
> {
  readonly adapter: Token<CacheAdapter> | AdapterDefinition<CacheAdapter>;
  readonly policies: Registrations & NoInfer<CheckedRegistrations<Registrations>>;
  readonly inject?: Deps;
  readonly useFactory?: (
    ...dependencies: ModuleFactoryArguments<Deps>
  ) => CacheDefaults | Promise<CacheDefaults>;
}
