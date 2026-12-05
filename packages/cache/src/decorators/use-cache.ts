import type { LazyOptions } from "@efkit/core";
import type { AdapterDefinition } from "@efkit/core/extension";
import { createToken, serviceKey, UseLayer } from "@efkit/core";
import { applyDecorators, createDecorator, lazy } from "@efkit/core/extension";
import { Context, Effect, Predicate } from "effect";
import type { CacheAdapter, CacheConfiguration, CacheKind } from "../types/cache.js";
import type { CacheDefaults, CacheRegistration, UseCacheStatics } from "../types/use-cache.js";
import { CacheError } from "../errors/cache-error.js";
import { makePolicyHandle } from "../runtime/policy-handle.js";

type Statics = UseCacheStatics<readonly CacheRegistration[]>;

function isDefinition(value: unknown): value is AdapterDefinition<CacheAdapter> {
  return Predicate.isObject(value) && "token" in value && "provider" in value;
}

function cacheDefaults(value: unknown): Required<CacheDefaults> {
  if (!Predicate.isObject(value) || Effect.isEffect(value)) {
    throw new TypeError("Invalid cache defaults");
  }
  const capacity = value.localCapacity === undefined ? 1000 : value.localCapacity;
  const ttl = value.localTtl === undefined ? 0 : value.localTtl;
  if (typeof capacity !== "number" || !Number.isSafeInteger(capacity) || capacity <= 0) {
    throw new TypeError("Invalid local cache capacity");
  }
  if (typeof ttl !== "number" || !Number.isInteger(ttl) || ttl < 0) {
    throw new TypeError("Invalid local cache TTL");
  }
  return { localCapacity: capacity, localTtl: ttl };
}

function validateRegistration(registration: CacheRegistration): void {
  if (
    !registration ||
    typeof registration.token !== "symbol" ||
    (registration.kind !== "promise" && registration.kind !== "effect") ||
    typeof registration.namespace !== "string" ||
    !registration.namespace.trim() ||
    (typeof registration.options !== "object" && typeof registration.options !== "function")
  ) {
    throw new TypeError("Invalid cache policy registration");
  }
}

const cache = createDecorator<CacheDefaults, Statics>({
  name: "UseCache",
  input: "statics-first",
  defaults: {},
  check: cacheDefaults,
  decorate: (options, statics) => {
    if (!statics || !Array.isArray(statics.policies)) {
      throw new TypeError("Cache policies must be an array");
    }
    const definition = isDefinition(statics.adapter) ? statics.adapter : undefined;
    const adapter = definition ? definition.token : statics.adapter;
    if (
      (typeof adapter !== "symbol" && typeof adapter !== "function" && !Context.isKey(adapter)) ||
      (definition &&
        (!Predicate.isObject(definition.provider) || definition.provider.token !== adapter))
    ) {
      throw new TypeError("UseCache requires an adapter token or definition");
    }
    const defaultsToken = createToken<Required<CacheDefaults>>("cache/defaults");
    const registrations = statics.policies;
    for (const registration of registrations) {
      validateRegistration(registration);
    }
    const defaultProvider = UseLayer({
      token: defaultsToken,
      *use() {
        return yield* lazy(options);
      },
    });
    const providers = registrations.map((registration) => {
      const namespace = registration.namespace;
      const marker = Symbol.for(`efkit:cache:namespace:${namespace}`);
      return applyDecorators(
        UseLayer(marker, true),
        UseLayer({
          token: registration.token,
          *use() {
            const resolved = yield* serviceKey(adapter);
            const defaults = yield* serviceKey(defaultsToken);
            const value: unknown = yield* lazy(registration.options);
            if (!Predicate.isObject(value) || Effect.isEffect(value)) {
              return yield* new CacheError({
                operation: "config",
                cause: new TypeError("Invalid cache policy configuration"),
              });
            }
            const policy = {
              ...defaults,
              ...value,
              namespace,
            } as CacheConfiguration<never[], unknown>;
            const handle = yield* makePolicyHandle<never[], unknown, CacheKind>({
              adapter: resolved,
              policy,
              kind: registration.kind,
            });
            if (registration.kind === "promise") {
              const context = yield* Effect.context<never>();
              return {
                ...handle,
                runPromise: (args: never[], load: () => Promise<unknown>) =>
                  Effect.runPromiseWith(context)(handle.getPromise(args, load)),
              };
            }
            return handle;
          },
        }),
      );
    });
    return [...(definition ? [UseLayer(definition.provider)] : []), defaultProvider, ...providers];
  },
});

/** Registers cache policies; the defaults, or a generator that reads what it needs, come second. */
export function UseCache<const Registrations extends readonly CacheRegistration[]>(
  statics: UseCacheStatics<Registrations>,
  options?: LazyOptions<CacheDefaults>,
) {
  return cache(statics as Statics, options);
}
