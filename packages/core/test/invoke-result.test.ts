import { Cause, Context, Effect, Exit } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { invoke } from "../src/index.js";

class Current extends Context.Service<Current, number>()("test/mapped-invocation/current") {}

describe("invocation result delivery", () => {
  const methods = [
    { name: "value", run: () => 42 },
    { name: "Promise-wrapped Effect", run: () => Promise.resolve(Effect.succeed(42)) },
    {
      name: "generator",
      *run(this: void) {
        yield* Effect.void;
        return 42;
      },
    },
    {
      name: "async generator",
      async *run(this: void) {
        yield* Effect.void;
        return 42;
      },
    },
  ];

  it.each(methods)(
    "maps normalized $name results once per execution and remains lazy",
    async ({ run }) => {
      let deliveries = 0;
      const program = invoke(run, (value) => {
        deliveries++;
        return String(value);
      });
      expect(deliveries).toBe(0);
      expect(await Effect.runPromise(program)).toBe("42");
      expect(await Effect.runPromise(program)).toBe("42");
      expect(deliveries).toBe(2);
    },
  );

  it("retains inferred service requirements and treats mapper output as data", () => {
    const program = invoke(
      () => Effect.service(Current),
      (value) => `value:${value}`,
    );
    expectTypeOf(program).toEqualTypeOf<Effect.Effect<string, unknown, Current>>();
    expect(Effect.runSync(program.pipe(Effect.provideService(Current, 42)))).toBe("value:42");
    const data = Effect.succeed("data");
    expect(
      Effect.runSync(
        invoke(
          () => 42,
          () => data,
        ),
      ),
    ).toBe(data);
  });

  it("does not deliver failures and preserves mapper defects", async () => {
    const failure = new Error("invocation failed");
    let delivered = false;
    await expect(
      Effect.runPromise(
        invoke(
          () => Effect.fail(failure),
          () => {
            delivered = true;
          },
        ),
      ),
    ).rejects.toBe(failure);
    expect(delivered).toBe(false);
    const defect = new Error("result delivery failed");
    const exit = await Effect.runPromiseExit(
      invoke(
        () => 42,
        () => {
          throw defect;
        },
      ),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Cause.squash(exit.cause)).toBe(defect);
      expect(exit.cause.reasons.some((reason) => reason._tag === "Die")).toBe(true);
    }
  });
});
