import { Cache, Context, Duration, Effect, Exit, Option } from "effect";
import { Persistence } from "effect/persistence";

interface Entry {
  readonly json: string;
  readonly ttl: Duration.Duration;
}

export const memoryBacking = Effect.fnUntraced(function* (capacity: number) {
  const entries = yield* Effect.setContext(
    Cache.makeWith<string, Entry>(
      () => Effect.die(new Error("Backing cache lookup is unavailable")),
      {
        capacity,
        timeToLive: (exit) => (Exit.isSuccess(exit) ? exit.value.ttl : Duration.zero),
      },
    ),
    Context.empty(),
  );
  return Persistence.BackingPersistence.of({
    make: (storeId) =>
      Effect.sync(() => {
        const keyFor = (key: string) => JSON.stringify([storeId, key]);
        const read = (key: string) =>
          Effect.flatMap(Cache.getOption(entries, keyFor(key)), (entry) => {
            if (Option.isNone(entry)) {
              return Effect.succeed(undefined);
            }
            return Effect.try({
              try: () => {
                const value: unknown = JSON.parse(entry.value.json);
                if (typeof value !== "object" || value === null) {
                  throw new TypeError("Backing cache value must be an object");
                }
                return value;
              },
              catch: (cause) =>
                new Persistence.PersistenceError({ message: "Invalid backing cache value", cause }),
            });
          });
        const write = (key: string, value: object, ttl: Duration.Duration | undefined) =>
          Effect.flatMap(
            Effect.try({
              try: () => {
                const json = JSON.stringify(value);
                if (json === undefined) {
                  throw new TypeError("Backing cache value must be JSON serializable");
                }
                return json;
              },
              catch: (cause) =>
                new Persistence.PersistenceError({
                  message: "Cannot encode backing cache value",
                  cause,
                }),
            }),
            (json) => Cache.set(entries, keyFor(key), { json, ttl: ttl ?? Duration.infinity }),
          );
        return {
          get: read,
          getMany: (keys) => Effect.forEach(keys, read),
          set: write,
          setMany: (items) =>
            Effect.forEach(items, ([key, value, ttl]) => write(key, value, ttl), {
              discard: true,
            }),
          remove: (key) => Cache.invalidate(entries, keyFor(key)),
          clear: Effect.flatMap(Cache.keys(entries), (keys) =>
            Effect.forEach(
              keys,
              (key) => {
                const parsed: unknown = JSON.parse(key);
                return Array.isArray(parsed) && parsed[0] === storeId
                  ? Cache.invalidate(entries, key)
                  : Effect.void;
              },
              { discard: true },
            ),
          ),
        } satisfies Persistence.BackingPersistenceStore;
      }),
  });
});
