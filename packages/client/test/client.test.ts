import { createModuleApplication } from "@effex/app";
import { Module, UseLayer, createToken } from "@effex/core";
import { Context, Effect } from "effect";
import { describe, expect, it } from "vitest";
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
      acquire: () =>
        Effect.acquireRelease(Effect.succeed({ name }), (value) =>
          Effect.sync(() => {
            disposed.push(value.name);
          }),
        ),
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
      inject: [First, Second],
      useFactory: (first: Client, second: Client) => new Service(first, second),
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

  it("rejects omitted, malformed and duplicate tokens before acquisition", async () => {
    let acquired = 0;
    const client = {
      acquire: () =>
        Effect.sync(() => {
          acquired++;
          return { name: "unused" };
        }),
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
