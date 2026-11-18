import { bootstrap } from "@effex/app/host";
import {
  createModuleRuntime,
  createToken,
  DIContainer,
  MetadataRegistry,
  Module,
  runLifecycle,
  UseLayer,
  UseModule,
} from "@effex/core";
import { metadata } from "@effex/core/extension";
import { Effect, References } from "effect";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { ApplicationHost } from "@effex/app/host";
import type {
  ApplicationContext,
  LifecycleDefinition,
  LifecycleStore,
} from "@effex/core/contracts";

const options = { time: 250, warmupTime: 100, iterations: 10, warmupIterations: 5 };
const Value = createToken<number>("benchmark/value");
const Other = createToken<number>("benchmark/other");
const Dynamic = createToken<number>("benchmark/dynamic");
const registry = new MetadataRegistry();
const Registry = MetadataRegistry;
const target = {};
registry.set(Value, target, 42);
const runtime = createModuleRuntime();

@Module()
class Global {}

@Module()
class Shared {}

@Module()
class Private {}

@Module()
@UseModule(Private)
class Child {}

@Module()
class Sibling {}

@Module()
@UseModule(Global, { global: true })
@UseModule(Shared, { shared: true })
@UseModule(Child)
@UseModule(Sibling)
@UseLayer(Value, 42)
class Root {
  static configure(_options: readonly { size: number }[]) {
    return { provide: [{ token: Other, useValue: 1 }] };
  }

  container!: DIContainer;

  init(context: ApplicationContext) {
    this.container = context.get(DIContainer);
  }
}

let chain = Private;
for (let index = 0; index < 20; index++) {
  @Module()
  @UseModule(chain)
  class Node {}
  chain = Node;
}

const snapshot = metadata.snapshot();
const definition = runtime.composer.compose(Root, snapshot, [{ size: 1 }]);
const lifecycle: LifecycleDefinition<{
  store: LifecycleStore;
  result: unknown;
}> = {
  name: "benchmark",
  context: (store) => ({ store, result: undefined }),
  stages: [
    { name: "before", hooks: [() => 1, () => 2] },
    { name: "handle", captureResult: true, hooks: [() => 42] },
    { name: "after", hooks: [() => 3] },
  ],
};
const quiet = <A, E>(effect: Effect.Effect<A, E>) =>
  effect.pipe(Effect.provideService(References.MinimumLogLevel, "None"));

let app: ApplicationHost;
let container: DIContainer;
beforeAll(async () => {
  app = await bootstrap(Root, { module: { size: 1 }, config: { logger: { level: "None" } } });
  container = app.get(Root).container;
  expect(registry.get(Value, target)).toBe(42);
  expect(app.get(Value)).toBe(42);
  expect(definition.graph.visible.get(Child)?.has(Global)).toBe(true);
  expect(definition.graph.visible.get(Child)?.has(Shared)).toBe(true);
  expect(definition.graph.visible.get(Child)?.has(Private)).toBe(true);
  expect(definition.graph.visible.get(Sibling)?.has(Private)).toBe(false);
  expect(runtime.composer.compose(chain, snapshot).graph.modules).toHaveLength(21);
  expect(await Effect.runPromise(container.resolve(Value))).toBe(42);
  expect(await Effect.runPromise(quiet(runtime.lifecycle.runEffect(lifecycle)))).toBe(42);
});
afterAll(async () => {
  await app?.shutdown();
});

it("metadata operations", async ({ bench }) => {
  await bench("get existing", () => registry.get(Value, target)).run(options);
  await bench("create registry and set", () => new Registry().set(Value, target, 42)).run(options);
  await bench("snapshot", () => registry.snapshot()).run(options);
}, 120_000);

it("module composition and visibility", async ({ bench }) => {
  await bench("configure and resolve mixed visibility graph", () =>
    runtime.composer.compose(Root, snapshot, [{ size: 1 }])).run(options);
  await bench("compose 21-module dependency chain", () =>
    runtime.composer.compose(chain, snapshot)).run(options);
  await bench("visibility lookup (global/shared/private)", () => {
    definition.graph.visible.get(Child)?.has(Global);
    definition.graph.visible.get(Child)?.has(Shared);
    definition.graph.visible.get(Child)?.has(Private);
  }).run(options);
}, 120_000);

it("dependency injection", async ({ bench }) => {
  await bench("host singleton lookup", () => app.get(Value)).run(options);
  await bench("scoped container resolve", () =>
    Effect.runPromise(quiet(container.resolve(Value)))).run(options);
  await bench("startup, dynamic registration and shutdown", async () => {
    const instance = await bootstrap(Root, {
      module: { size: 1 },
      config: { logger: { level: "None" } },
    });
    try {
      await Effect.runPromise(instance.get(DIContainer).register({ token: Dynamic, useValue: 2 }));
    } finally {
      await instance.shutdown();
    }
  }).run(options);
}, 120_000);

it("lifecycle execution", async ({ bench }) => {
  await bench("single stage", () =>
    Effect.runPromise(quiet(runLifecycle("benchmark", "handle", Effect.succeed(42))))).run(options);
  await bench("three stages and four hooks", () =>
    Effect.runPromise(quiet(runtime.lifecycle.runEffect(lifecycle)))).run(options);
}, 120_000);

it("application startup and shutdown", async ({ bench }) => {
  await bench("mixed module graph and providers", async () => {
    const instance = await bootstrap(Root, {
      module: { size: 1 },
      config: { logger: { level: "None" } },
    });
    await instance.shutdown();
  }).run(options);
}, 120_000);
