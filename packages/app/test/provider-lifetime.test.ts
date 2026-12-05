import type { ApplicationHookContext, LazyOptions } from "@efkit/core/contracts";
import {
  createToken,
  DIContainer,
  invoke,
  Module,
  serviceKey,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { Context, Effect, Exit, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { bootstrap } from "../src/host.js";
import { serviceFacts } from "./support/service-facts.js";

describe("provider lifetimes", () => {
  it("rejects value, Layer and Effect-key providers that declare a scoped lifetime", async () => {
    const X = createToken<{ readonly n: number }>("x");
    @Module()
    @UseLayer({ token: X, use: { n: 1 }, lifetime: "request" })
    class Value {}
    await expect(bootstrap(Value)).rejects.toThrow("value and Layer providers are singletons");
    @Module()
    @UseLayer({ token: X, useLayer: Layer.empty, lifetime: "request" } as never)
    class Layered {}
    await expect(bootstrap(Layered)).rejects.toThrow("value and Layer providers are singletons");
    class Keyed extends Context.Service<Keyed, { readonly n: number }>()("keyed") {}
    @Module()
    @UseLayer({ token: Keyed, use: { n: 1 }, lifetime: "transient" })
    class EffectKey {}
    await expect(bootstrap(EffectKey)).rejects.toThrow(
      "Effect service key providers are singletons",
    );
  });

  it("rejects an unknown lifetime and a scoped module class", async () => {
    const X = createToken<{ readonly n: number }>("x");
    @Module()
    @UseLayer({ token: X, use: { n: 1 }, lifetime: "forever" as never })
    class Unknown {}
    await expect(bootstrap(Unknown)).rejects.toThrow('lifetime must be "singleton"');
    @Module()
    @UseLayer({ token: Unknown, use: Unknown, lifetime: "request" })
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow('lifetime "request"');
  });

  it("rejects a singleton factory that captures a request value", async () => {
    const Work = createToken<{ readonly done: boolean }>("work");
    const Holder = createToken<unknown>("holder");
    @Module()
    @UseLayer({
      token: Holder,
      *use() {
        return yield* serviceKey(Work);
      },
    })
    @UseLayer({
      token: Work,
      lifetime: "request",
      *use() {
        return { done: true };
      },
    })
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("cannot inject request provider");
  });

  it("rejects a scoped dynamic provider", async () => {
    const X = createToken<{ readonly n: number }>("x");
    const observed: unknown[] = [];
    @Module()
    class Root {
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        const container = context.get(DIContainer);
        return Effect.gen(function* () {
          const rejected = yield* Effect.exit(
            container.register({ token: X, use: X, lifetime: "transient" } as never),
          );
          observed.push(Exit.isFailure(rejected) ? String(rejected.cause) : "registered");
        });
      }
    }
    const app = await bootstrap(Root);
    try {
      expect(observed).toEqual([expect.stringContaining("must be a singleton")]);
    } finally {
      await app.shutdown();
    }
  });

  it("lets a singleton class read a request provider lazily, until the lifetime is implemented", async () => {
    class Work {
      readonly done = true;
    }
    class Orders {
      *work() {
        return yield* serviceKey(Work, this);
      }
    }
    serviceFacts(Orders, Work);
    @Module()
    @UseLayer({ token: Work, use: Work, lifetime: "request" })
    @UseLayer(Orders)
    class Root {}
    const app = await bootstrap(Root).catch((error: unknown) => error);
    expect(app).toBeInstanceOf(Error);
    expect(String(app)).toContain("not implemented yet");
    void invoke;
  });

  it("rejects a configuration factory that reads a request provider before startup", async () => {
    const Work = createToken<{ readonly done: boolean }>("work");
    const Unrelated = createToken<number>("unrelated");
    let acquired = 0;
    @Module()
    class Target {
      static configure(options: LazyOptions<{ readonly work: unknown }>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        return { work: yield* serviceKey(Work) };
      }),
    )
    @UseLayer({
      token: Work,
      lifetime: "request",
      *use() {
        return { done: true };
      },
    })
    @UseLayer({
      token: Unrelated,
      *use() {
        acquired++;
        return 1;
      },
    })
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("before startup");
    expect(acquired).toBe(0);
  });
});
