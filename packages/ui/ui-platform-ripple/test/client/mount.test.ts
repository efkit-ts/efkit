import { createClientEnvironment } from "@efkit/ui-platform-ripple/hydration";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { Greeter } from "../fixtures/greeter";
import { resources } from "../fixtures/resources";

const greeter = (hello: (name: string) => string) => Layer.succeed(Greeter, { hello });

const greet = (name: string) =>
  function* () {
    const service = yield* Greeter;
    return service.hello(name);
  };

/** Acquires a resource, then never settles: only an abort ends it. */
const hold = function* () {
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      resources.acquired++;
    }),
    () =>
      Effect.sync(() => {
        resources.released++;
      }),
  );
  return yield* Effect.never;
};

/** Lets the work start and its aborts settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("the browser's environment", () => {
  it("resolves an Effect service from the client Layer", async () => {
    const environment = await createClientEnvironment(greeter((name) => `Hi ${name}`));
    expect(await environment.run(greet("world"))).toBe("Hi world");
    await environment.dispose();
  });

  it("rejects the work that fails", async () => {
    const environment = await createClientEnvironment(
      greeter((name) => {
        throw new Error(`no greeting for ${name}`);
      }),
    );
    await expect(environment.run(greet("boom"))).rejects.toThrow("no greeting for boom");
    await environment.dispose();
  });

  it("reuses one environment for repeated work without rebuilding its Layer", async () => {
    let built = 0;
    const environment = await createClientEnvironment(
      Layer.effect(
        Greeter,
        Effect.sync(() => {
          built++;
          return { hello: (name: string) => `Hi ${name}` };
        }),
      ),
    );
    expect(await Promise.all([environment.run(greet("a")), environment.run(greet("b"))])).toEqual([
      "Hi a",
      "Hi b",
    ]);
    expect(built).toBe(1);
    await environment.dispose();
  });

  it("releases a resource when the work's signal aborts, and leaves other work running", async () => {
    resources.acquired = 0;
    resources.released = 0;
    const environment = await createClientEnvironment(Layer.empty);
    const aborted = new AbortController();
    const first = environment.run(hold, aborted.signal);
    const second = environment.run(hold);
    first.catch(() => undefined);
    second.catch(() => undefined);
    await settle();
    expect(resources.acquired).toBe(2);
    aborted.abort();
    await settle();
    expect(resources.released).toBe(1);
    await environment.dispose();
  });
});
