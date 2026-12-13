import type { AdapterDefinition } from "@efkit/core/extension";
import { createApplication } from "@efkit/app";
import { createToken, Module, UseLayer, type ModuleContext } from "@efkit/core";
import { Context, Effect, Layer, Schema } from "effect";
import { Persistence } from "effect/persistence";
import { expect, it } from "vitest";
import type { CacheAdapter, CachePolicy } from "../src/index.js";
import { Cacheable, UseCache } from "../src/index.js";

function ownedAdapter(calls: string[]): AdapterDefinition<CacheAdapter> {
  const token = createToken<CacheAdapter>("owned-cache");
  return {
    token,
    provider: {
      token,
      *use() {
        return yield* Effect.acquireRelease(
          Effect.gen(function* () {
            const services = yield* Layer.build(Persistence.layerMemory);
            calls.push("acquire");
            return { persistence: Context.get(services, Persistence.Persistence) };
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
      },
    },
  };
}

it("releases an acquired adapter when policy configuration fails", async () => {
  const calls: string[] = [];
  const failure = new Error("invalid configuration");
  const token = createToken<CachePolicy<[id: string], string, "promise">>("failure");
  @Module()
  @UseCache({
    adapter: ownedAdapter(calls),
    policies: [
      {
        token,
        kind: "promise",
        namespace: "failure",
        options: async function* () {
          throw failure;
        },
      },
    ],
  })
  class Root {}
  await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
  expect(calls).toEqual(["acquire", "release"]);
});

it("releases dependent services before the owned adapter exactly once", async () => {
  const calls: string[] = [];
  const token = createToken<CachePolicy<[id: string], string, "promise">>("ordered");
  class Service {
    @Cacheable(token)
    async read(id: string): Promise<string> {
      return id;
    }
  }
  @Module()
  @UseCache({
    adapter: ownedAdapter(calls),
    policies: [
      {
        token,
        kind: "promise",
        namespace: "ordered",
        options: { ttl: 1000, key: (id: string) => [id], schema: Schema.String },
      },
    ],
  })
  @UseLayer({
    token: Service,
    use: Service,
    dispose: () => {
      calls.push("service");
    },
  })
  class Root {
    async onApplicationExecute(module: ModuleContext) {
      expect(await module.get(Service).read("x")).toBe("x");
    }
  }
  await Effect.runPromise(createApplication(Root));
  expect(calls).toEqual(["acquire", "service", "release"]);
});

it("drains an in-flight cached Promise before releasing the adapter", async () => {
  const calls: string[] = [];
  const token = createToken<CachePolicy<[id: string], string, "promise">>("pending");
  const started = Promise.withResolvers<void>();
  const stopping = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<string>();
  let work: Promise<string> | undefined;
  class Service {
    @Cacheable(token)
    read(_id: string): Promise<string> {
      started.resolve();
      return pending.promise.then((value) => {
        calls.push("settled");
        return value;
      });
    }
  }
  @Module()
  @UseCache({
    adapter: ownedAdapter(calls),
    policies: [
      {
        token,
        kind: "promise",
        namespace: "pending",
        options: { ttl: 1000, key: (id: string) => [id], schema: Schema.String },
      },
    ],
  })
  @UseLayer(Service)
  class Root {
    onApplicationExecute(module: ModuleContext) {
      work = module.get(Service).read("x");
    }
    onShutdownStop() {
      stopping.resolve();
    }
  }
  const closing = Effect.runPromise(createApplication(Root));
  try {
    await Promise.race([started.promise, closing]);
    await stopping.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(calls).toEqual(["acquire"]);
    pending.resolve("done");
    await expect(work).resolves.toBe("done");
    await closing;
    expect(calls).toEqual(["acquire", "settled", "release"]);
  } finally {
    pending.resolve("done");
    await closing;
  }
});
