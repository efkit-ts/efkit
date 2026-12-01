import { createModuleApplication } from "@effex/app";
import { Cause, Context, Effect, Layer, Scope } from "effect";
import { describe, expect, it } from "vitest";
import type { ApplicationHookContext } from "../src/contracts.js";
import { createModuleGraph } from "../src/composition/module-graph.js";
import { metadata } from "../src/extension.js";
import {
  DIContainer,
  Module,
  SettingsService,
  UseLayer,
  UseModule,
  createToken,
} from "../src/index.js";
import * as core from "../src/index.js";

class Database extends Context.Service<Database, { readonly value: string }>()(
  "test/use-layer/database",
) {}

describe("UseLayer", () => {
  it("collects interleaved providers under their owner without synthetic imports in the staged graph", () => {
    const First = createToken<string>("first-declaration");
    const Second = createToken<string>("second-declaration");
    @Module()
    class Child {}
    @Module()
    @UseLayer(First, "first")
    @UseModule(Child)
    @UseLayer(Second, "second")
    class Root {}
    const { graph, earlyProviders } = createModuleGraph(Root, metadata.snapshot());
    expect(graph.uses.map(({ module }) => module)).toEqual([Child]);
    expect(earlyProviders.map(({ provider }) => provider.token)).toEqual([First, Second]);
    expect(earlyProviders.map(({ owners }) => [...(owners ?? [])])).toEqual([[Root], [Root]]);
  });

  it("composes native Layers with class, value, factory and descriptor providers", async () => {
    const calls: string[] = [];
    const Name = createToken<string>("layer-name");
    const Message = createToken<string>("layer-message");
    const Descriptor = createToken<string>("layer-descriptor");
    class OrdinaryService {}
    const database = Layer.effect(Database)(
      Effect.acquireRelease(
        Effect.sync(() => ({ value: "native" })),
        () =>
          Effect.sync(() => {
            calls.push("database released");
          }),
      ),
    );
    @Module()
    @UseLayer(OrdinaryService)
    @UseLayer(Name, "hello")
    @UseLayer({
      token: Message,
      inject: [Database, Name],
      useFactory: (db: Database["Service"], name: string) => `${name} ${db.value}`,
      dispose: () => {
        calls.push("message released");
      },
    })
    @UseLayer(database)
    @UseLayer({ token: Descriptor, useValue: "supported" })
    class Root {
      onStartupReady() {
        return Effect.map(Database, (db) => {
          calls.push(`ready:${db.value}`);
        });
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          expect(app.get(Message)).toBe("hello native");
          expect(app.get(Descriptor)).toBe("supported");
          expect(app.get(Database).value).toBe("native");
          expect(app.get(OrdinaryService)).toBeInstanceOf(OrdinaryService);
        }),
      ),
    );
    expect(calls).toEqual(["ready:native", "message released", "database released"]);
  });

  it("exposes only UseLayer and rejects invalid provider inputs", () => {
    expect(core).not.toHaveProperty("UseProvider");
    expect(() => {
      // @ts-expect-error A value binding requires a valid token.
      UseLayer("invalid", "value");
    }).toThrow("UseLayer requires a class, symbol or Effect service key");
    expect(() => {
      // @ts-expect-error Provider declarations must be descriptors.
      UseLayer(null);
    }).toThrow("UseLayer requires a provider descriptor");
    const key = Context.Service<never, string>("test/use-layer/key");
    expect(() => {
      // @ts-expect-error Effect service keys require a binding.
      UseLayer(key);
    }).toThrow("Effect service keys require an explicit provider binding");
  });

  it("preserves an explicitly undefined value binding", async () => {
    const Optional = createToken<string | undefined>("undefined-value");
    @Module()
    @UseLayer(Optional, undefined)
    class Root {}

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          expect(app.get(Optional)).toBeUndefined();
        }),
      ),
    );
  });

  it("shares a native Layer across module owners and releases it once", async () => {
    let acquisitions = 0;
    let releases = 0;
    const seen: string[] = [];
    const shared = Layer.effect(Database)(
      Effect.acquireRelease(
        Effect.sync(() => {
          acquisitions++;
          return { value: "shared" };
        }),
        () =>
          Effect.sync(() => {
            releases++;
          }),
      ),
    );
    @Module()
    @UseLayer(shared)
    class First {
      onStartupStart() {
        return Effect.map(Database, (db) => {
          seen.push(db.value);
        });
      }
    }
    @Module()
    @UseLayer(shared)
    class Second {
      onStartupStart() {
        return Effect.map(Database, (db) => {
          seen.push(db.value);
        });
      }
    }
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await Effect.runPromise(Effect.scoped(createModuleApplication(Root)));
    expect(seen).toEqual(["shared", "shared"]);
    expect(acquisitions).toBe(1);
    expect(releases).toBe(1);
  });

  it("does not leak native services into sibling module Effects", async () => {
    @Module()
    @UseLayer(Layer.succeed(Database)({ value: "private" }))
    class Private {}
    @Module()
    class Sibling {
      onStartupInit() {
        return Database;
      }
    }
    @Module()
    @UseModule(Private)
    @UseModule(Sibling)
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      "test/use-layer/database",
    );
  });

  it("honors direct imports and the new global visibility spelling", async () => {
    const seen: string[] = [];
    @Module({ visibility: "global" })
    @UseLayer(Layer.succeed(Database)({ value: "global" }))
    class Global {}
    @Module()
    class Feature {
      onStartupReady() {
        return Effect.map(Database, (db) => {
          seen.push(db.value);
        });
      }
    }
    @Module()
    @UseModule(Global)
    @UseModule(Feature)
    class Root {}
    await Effect.runPromise(Effect.scoped(createModuleApplication(Root)));
    expect(seen).toEqual(["global"]);
  });

  it("rejects unavailable native dependencies before ordinary providers acquire", async () => {
    let ordinary = 0;
    const Missing = Context.Service<never, string>("test/use-layer/missing");
    @Module()
    @UseLayer(Layer.succeed(Database)({ value: "other service" }))
    @UseLayer({
      token: createToken<string>("unavailable"),
      inject: [Missing],
      useFactory: (value: string) => value,
    })
    @UseLayer({
      token: createToken<object>("ordinary"),
      useFactory: () => {
        ordinary++;
        return {};
      },
    })
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      "Missing Layer service",
    );
    expect(ordinary).toBe(0);
  });

  it("preserves native acquisition errors and rolls back acquired resources", async () => {
    const failure = new Error("native acquisition failed");
    let released = false;
    const Broken = Context.Service<never, string>("test/use-layer/broken");
    const database = Layer.effect(Database)(
      Effect.acquireRelease(Effect.succeed({ value: "acquired" }), () =>
        Effect.sync(() => {
          released = true;
        }),
      ),
    );
    @Module()
    @UseLayer(database)
    @UseLayer(Layer.effect(Broken)(Effect.fail(failure)))
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toBe(
      failure,
    );
    expect(released).toBe(true);
  });

  it("rejects competing native service definitions and fixed infrastructure overrides", async () => {
    @Module()
    @UseLayer(Layer.succeed(Database)({ value: "first" }))
    @UseLayer(Layer.succeed(Database)({ value: "second" }))
    class Duplicate {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(Duplicate))),
    ).rejects.toThrow("Duplicate Layer service");
    @Module()
    @UseLayer(SettingsService.layer({}))
    class Override {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(Override))),
    ).rejects.toThrow("read-only");
    @Module()
    @UseLayer(Layer.succeed(Scope.Scope)(Scope.makeUnsafe()))
    class ScopeOverride {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(ScopeOverride))),
    ).rejects.toThrow("Execution service is read-only");
  });

  it("releases native resources when startup is interrupted", async () => {
    let started!: () => void;
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    let released = false;
    const Waiting = Context.Service<never, string>("test/use-layer/waiting");
    @Module()
    @UseLayer(
      Layer.effect(Database)(
        Effect.acquireRelease(
          Effect.sync(() => {
            started();
            return { value: "acquired" };
          }),
          () =>
            Effect.sync(() => {
              released = true;
            }),
        ),
      ),
    )
    @UseLayer(Layer.effect(Waiting)(Effect.never))
    class Root {}
    const controller = new AbortController();
    const pending = Effect.runPromiseExit(Effect.scoped(createModuleApplication(Root)), {
      signal: controller.signal,
    });
    await ready;
    controller.abort();
    const exit = await pending;
    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    }
    expect(released).toBe(true);
  });

  it("commits dynamic native bindings and rolls back failed registrations", async () => {
    const failure = new Error("dynamic Layer failed");
    @Module()
    class Root {
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        const container = context.get(DIContainer);
        return Effect.gen(function* () {
          yield* container.register({
            token: createToken<Context.Context<never>>("dynamic layer"),
            useLayer: Layer.succeed(Database)({ value: "dynamic" }),
          });
          expect(yield* container.resolve(Database)).toEqual({ value: "dynamic" });
          const Broken = Context.Service<never, string>("test/use-layer/dynamic-failure");
          let attempts = 0;
          const retry = {
            token: createToken<Context.Context<never>>("failed layer"),
            useLayer: Layer.effect(Broken)(
              Effect.suspend(() =>
                ++attempts === 1 ? Effect.fail(failure) : Effect.succeed("recovered"),
              ),
            ),
          };
          const exit = yield* Effect.exit(container.register(retry));
          expect(exit._tag).toBe("Failure");
          yield* container.register(retry);
          expect(yield* container.resolve(Broken)).toBe("recovered");
          expect(yield* container.resolve(Database)).toEqual({ value: "dynamic" });
        });
      }
    }
    await Effect.runPromise(Effect.scoped(createModuleApplication(Root)));
  });
});

describe("DI runtime caches", () => {
  it("memoized resolve effects and context views never outlive a dynamic registration", async () => {
    const Token = createToken<string>("cache-invalidation");
    const Other = createToken<string>("cache-invalidation-other");
    @Module()
    class Later {
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        const container = context.get(DIContainer);
        return Effect.gen(function* () {
          yield* container.register({ token: Token, useValue: "first" });
          yield* container.register({ token: Other, useValue: "other" });
          const first = yield* container.resolve(Token);
          expect(first).toBe("first");
          expect(yield* container.resolve(Token)).toBe(first);
          expect(yield* container.resolve(Other)).toBe("other");
          // A replacement invalidates the memoized success effect and every
          // derived context view: later resolves see the new binding.
          yield* container.register({ token: Token, useValue: "after", replace: true });
          expect(yield* container.resolve(Token)).toBe("after");
          expect(yield* container.resolve(Other)).toBe("other");
        });
      }
    }
    const exit = await Effect.runPromiseExit(Effect.scoped(createModuleApplication(Later)));
    if (exit._tag === "Failure") {
      throw Cause.squash(exit.cause);
    }
    expect(exit._tag).toBe("Success");
  });
});
