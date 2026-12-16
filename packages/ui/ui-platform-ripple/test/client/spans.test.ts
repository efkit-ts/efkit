import { createUiClientEnvironment } from "@efkit/ui-platform-ripple/client";
import { Effect, Layer, Tracer } from "effect";
import { describe, expect, it } from "vitest";

/** A tracer that records the name of each span it is asked for, and otherwise behaves natively. */
const recording = (names: string[]) =>
  Layer.succeed(
    Tracer.Tracer,
    Tracer.make({
      span: (options) => {
        names.push(options.name);
        return new Tracer.NativeSpan(options);
      },
    }),
  );

describe("what a page runs, to a tracer", () => {
  it("is a span of the browser's environment, so the Effect devtools show a callback, a query or a stream", async () => {
    const names: string[] = [];
    const environment = await createUiClientEnvironment(recording(names));
    await environment.run(function* () {
      yield* Effect.sleep(1);
      return "done";
    });
    expect(names).toContain("efkit.ui.run");
    await environment.dispose();
  });

  it("records nothing when no tracer asks", async () => {
    const environment = await createUiClientEnvironment(Layer.empty);
    await expect(environment.run(() => Effect.succeed(1))).resolves.toBe(1);
    await environment.dispose();
  });
});
