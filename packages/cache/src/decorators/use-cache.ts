import type { Token } from "@efkit/core";
import type { ModuleClass } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import { createToken, serviceKey, UseLayer } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import { Context, Effect, Predicate } from "effect";
import type { CacheAdapter, CacheConfiguration, CacheKind } from "../types/cache.js";
import type { CacheDefaults, CacheRegistration, UseCacheOptions } from "../types/use-cache.js";
import { CacheError } from "../errors/cache-error.js";
import { makePolicyHandle } from "../runtime/policy-handle.js";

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
    typeof registration.useFactory !== "function" ||
    (registration.inject !== undefined && !Array.isArray(registration.inject))
  ) {
    throw new TypeError("Invalid cache policy registration");
  }
}

export function UseCache<
  const Registrations extends readonly CacheRegistration[],
  const Deps extends readonly Token[] = readonly [],
>(options: UseCacheOptions<Registrations, Deps>): (target: ModuleClass) => void {
  if (!options || !Array.isArray(options.policies)) {
    throw new TypeError("Cache policies must be an array");
  }
  const definition = isDefinition(options.adapter) ? options.adapter : undefined;
  const adapter = definition ? definition.token : options.adapter;
  if (
    (typeof adapter !== "symbol" && typeof adapter !== "function" && !Context.isKey(adapter)) ||
    (definition &&
      (!Predicate.isObject(definition.provider) || definition.provider.token !== adapter))
  ) {
    throw new TypeError("UseCache requires an adapter token or definition");
  }
  if (
    (options.inject !== undefined && !Array.isArray(options.inject)) ||
    (options.useFactory !== undefined && typeof options.useFactory !== "function")
  ) {
    throw new TypeError("Invalid cache defaults factory");
  }
  if (options.inject && !options.useFactory) {
    throw new TypeError("Cache defaults inject requires a factory");
  }
  const defaultsToken = createToken<Required<CacheDefaults>>("cache/defaults");
  const defaultFactory = options.useFactory;
  const defaultProvider = UseLayer({
    token: defaultsToken,
    async *use() {
      const dependencies: unknown[] = [];
      for (const token of options.inject ?? []) {
        dependencies.push(yield* serviceKey(token));
      }
      try {
        const result: unknown = defaultFactory
          ? Reflect.apply(defaultFactory, undefined, dependencies)
          : {};
        const value: unknown = await result;
        return cacheDefaults(value);
      } catch (cause) {
        throw new CacheError({ operation: "config", cause });
      }
    },
  });
  const registrations = options.policies.map((registration) => {
    validateRegistration(registration);
    return {
      ...registration,
      ...(registration.inject ? { inject: [...registration.inject] } : {}),
    };
  });
  const providers = registrations.flatMap((registration) => {
    const namespace = registration.namespace;
    const marker = Symbol.for(`efkit:cache:namespace:${namespace}`);
    return [
      UseLayer(marker, true),
      UseLayer({
        token: registration.token,
        *use() {
          const resolved = yield* serviceKey(adapter);
          const defaults = yield* serviceKey(defaultsToken);
          const deps: unknown[] = [];
          for (const token of registration.inject ?? []) {
            deps.push(yield* serviceKey(token));
          }
          const value = yield* Effect.tryPromise({
            try: () => Promise.resolve(registration.useFactory(...(deps as never[]))),
            catch: (cause) => new CacheError({ operation: "config", cause }),
          });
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
    ];
  });
  return applyDecorators(
    ...(definition ? [UseLayer(definition.provider)] : []),
    defaultProvider,
    ...providers,
  );
}
