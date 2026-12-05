import { createModuleApplication } from "@efkit/app";
import { Module, UseLayer, createToken, serviceKey } from "@efkit/core";
import { Context, Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { ClientAdapter } from "../src/index.js";
import { UseClient } from "../src/index.js";

interface Client {
  readonly name: string;
}
const First = createToken<Client>("first-client");
class Second extends Context.Service<Second, Client>()("second-client") {}

describe("explicit clients", () => {
  it("injects multiple independently scoped facades in an ordinary service", async () => {
    const disposed: string[] = [];
    const definition = (name: string) => ({
      *acquire() {
        return yield* Effect.acquireRelease(Effect.succeed({ name }), (value) =>
          Effect.sync(() => {
            disposed.push(value.name);
          }),
        );
      },
    });
    class Service {
      constructor(
        readonly first: Client,
        readonly second: Client,
      ) {}
    }
    @Module()
    @UseClient({ token: First, client: definition("one") })
    @UseClient({ token: Second, client: definition("two") })
    @UseLayer({
      token: Service,
      *use() {
        const first = yield* serviceKey(First);
        const second = yield* serviceKey(Second);
        return new Service(first, second);
      },
    })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          const service = app.get(Service);
          expect(service.first.name).toBe("one");
          expect(service.second.name).toBe("two");
        }),
      ),
    );
    expect(disposed.sort()).toEqual(["one", "two"]);
  });

  it("acquires a client from a generator that reads a provider", async () => {
    const Name = createToken<string>("client-name");
    @Module()
    @UseLayer(Name, "generated")
    @UseClient({
      token: First,
      client: {
        *acquire() {
          return { name: yield* serviceKey(Name) };
        },
      },
    })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          expect(app.get(First).name).toBe("generated");
        }),
      ),
    );
  });

  it("exposes an adapter's client through a token it provides or a definition it brings", async () => {
    let built = 0;
    const adapter = createToken<ClientAdapter<Client>>("adapter");
    const definition = {
      token: adapter,
      provider: {
        token: adapter,
        *use() {
          built++;
          return { client: { name: "shared" } };
        },
      },
    };
    const Other = createToken<Client>("other-client");
    @Module()
    @UseClient({ token: First, adapter: definition })
    @UseClient({ token: Other, adapter: adapter })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          expect(app.get(First)).toBe(app.get(Other));
          expect(app.get(First).name).toBe("shared");
        }),
      ),
    );
    expect(built).toBe(1);
    expect(() => UseClient({ token: First, adapter: undefined as never })).toThrow(TypeError);
  });

  it("rejects an adapter that has no client when the facade is built", async () => {
    const consumeOnly = createToken<ClientAdapter<Client>>("consume-only");
    @Module()
    @UseLayer(consumeOnly, {} as ClientAdapter<Client>)
    @UseClient({ token: First, adapter: consumeOnly })
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      "no client",
    );
  });

  it("rejects omitted, malformed and duplicate tokens before acquisition", async () => {
    let acquired = 0;
    const client = {
      *acquire() {
        acquired++;
        return { name: "unused" };
      },
    };
    // @ts-expect-error A token is mandatory.
    expect(() => UseClient({ client })).toThrow(TypeError);
    // @ts-expect-error Plain strings are not injection tokens.
    expect(() => UseClient({ token: "bad", client })).toThrow(TypeError);
    @Module()
    @UseClient({ token: First, client })
    @UseClient({ token: First, client })
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow();
    expect(acquired).toBe(0);
  });
});
