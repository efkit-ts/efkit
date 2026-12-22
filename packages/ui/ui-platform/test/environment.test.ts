import type { DIContainer, OperationScope } from "@efkit/core/contracts";
import { Context, Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { createClientEnvironment } from "../src/client/client-environment.js";
import { PageEnvironment } from "../src/services/page-environment.js";

class Greeting extends Context.Service<Greeting, string>()("test/EnvironmentGreeting") {}
class Missing extends Context.Service<Missing, string>()("test/EnvironmentMissing") {}

const operations = { run: <A, E, R>(effect: Effect.Effect<A, E, R>) => effect } as OperationScope;

describe("Environment.resolve", () => {
  it("resolves a service synchronously from the browser's built Layer", async () => {
    const environment = await createClientEnvironment(Layer.succeed(Greeting, "hello"));
    try {
      expect(environment.resolve(Greeting)).toBe("hello");
      expect(environment.resolve(Missing)).toBeUndefined();
    } finally {
      await environment.dispose();
    }
  });

  it("resolves a service from the server's projected Effect context", () => {
    const context = Context.make(Greeting, "server") as Context.Context<never>;
    const container = { resolve: () => Effect.die("unused") } as unknown as DIContainer;
    const environment = PageEnvironment.server({ context, container }, operations, "test");
    expect(environment.resolve(Greeting)).toBe("server");
    expect(environment.resolve(Missing)).toBeUndefined();
  });

  it("resolves a committed module provider through the server container when it is not projected", () => {
    const container = {
      resolve: (token: unknown) =>
        token === Greeting ? Effect.succeed("container") : Effect.fail("missing"),
    } as unknown as DIContainer;
    const environment = PageEnvironment.server(
      { context: Context.empty(), container },
      operations,
      "test",
    );
    expect(environment.resolve(Greeting)).toBe("container");
    expect(environment.resolve(Missing)).toBeUndefined();
  });
});
