import type { InjectionToken, LazyOptions, Token } from "@efkit/core";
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
  /** The policy without its namespace, or a generator that reads what it needs. */
  readonly options: LazyOptions<object>;
}

type CheckedRegistration<Registration extends CacheRegistration> =
  Registration["token"] extends InjectionToken<
    CachePolicy<infer Args, infer A, infer Kind, infer _E, infer _R>
  >
    ? Registration & {
        readonly kind: Kind;
        readonly options: LazyOptions<Omit<CacheConfiguration<Args, A>, "namespace">>;
      }
    : never;

export type CheckedRegistrations<Registrations extends readonly CacheRegistration[]> = {
  readonly [Index in keyof Registrations]: Registrations[Index] extends CacheRegistration
    ? CheckedRegistration<Registrations[Index]>
    : never;
};

export interface UseCacheStatics<Registrations extends readonly CacheRegistration[]> {
  readonly adapter: Token<CacheAdapter> | AdapterDefinition<CacheAdapter>;
  readonly policies: Registrations & NoInfer<CheckedRegistrations<Registrations>>;
}
