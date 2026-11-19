import { JsonMessageCodec } from "@effex/messaging";
import { Clock, Effect } from "effect";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createEffexComparison } from "./fixtures/effex-comparison.js";
import { MiddlewareProbe } from "./fixtures/middleware-probe.js";
import type { MiddlewareInvocation } from "./fixtures/middleware-probe.js";

const record = new TextEncoder().encode('{"eventName":"order","id":42}');
const options = { time: 500, warmupTime: 250, iterations: 10, warmupIterations: 5 };
const resources = new AsyncDisposableStack();
const fixtures = new Map<boolean, Awaited<ReturnType<typeof createEffexComparison>>>();

function direct(matched: boolean) {
  const probe = new MiddlewareProbe();
  let count = 0;
  let last: unknown;
  const span = (name: string) => Effect.withSpan(name, undefined, { captureStackTrace: false });
  const stage = span("effex.lifecycle.stage");
  const lifecycle = span("effex.lifecycle");
  const consume = Effect.gen(function* () {
    const message = JsonMessageCodec.decode(record);
    if (
      typeof message !== "object" ||
      message === null ||
      !("eventName" in message) ||
      message.eventName !== "order"
    ) {
      return yield* Effect.fail("No matching handler");
    }
    const clock = yield* Clock.Clock;
    const metadata = Object.freeze({
      invocationId: globalThis.crypto.randomUUID(),
      timestamp: clock.currentTimeMillisUnsafe(),
      eventName: "order",
      source: "messaging",
      correlationId: undefined,
      causationId: undefined,
      module: undefined,
    });
    const store = new Map<symbol, MiddlewareInvocation>();
    yield* Effect.scoped(
      Effect.gen(function* () {
        if (matched) {
          yield* stage(
            Effect.acquireRelease(
              Effect.sync(() => {
                const resource = probe.begin(metadata);
                store.set(MiddlewareProbe.invocation, resource);
                return resource;
              }),
              (resource) => Effect.sync(() => probe.release(resource)),
            ),
          );
        }
        yield* stage(
          Effect.sync(() => {
            count++;
            last = message;
          }),
        );
        if (matched) {
          yield* stage(Effect.sync(() => probe.after(store.get(MiddlewareProbe.invocation))));
        }
      }),
    ).pipe(lifecycle);
  }).pipe(span("effex.event.dispatch"));
  return {
    consume: () => Effect.runPromise(consume),
    received: () => ({ count, last }),
    middleware: () => probe.snapshot(),
  };
}

beforeAll(async () => {
  for (const matched of [false, true]) {
    fixtures.set(matched, await createEffexComparison(resources, matched));
  }
});
afterAll(() => resources.disposeAsync());

for (const matched of [false, true]) {
  it(`consume control / ${matched ? "matched middleware" : "handler only"} / in-memory bytes`, async ({
    bench,
  }) => {
    const effex = fixtures.get(matched)!;
    const native = direct(matched);
    await effex.consume(record);
    await native.consume();
    expect(native.received()).toEqual(effex.received());
    expect(native.middleware()).toEqual(effex.middleware());
    const entries = [
      { name: "Effex", run: () => effex.consume(record) },
      { name: "Direct Effect", run: native.consume },
    ];
    for (let round = 1; round <= 4; round++) {
      await bench.compare(
        ...(round % 2 ? entries : entries.toReversed()).map(({ name, run }) =>
          bench(`${name} / round ${round}`, run),
        ),
        options,
      );
    }
    for (const fixture of [native, effex]) {
      const { before, after, released, active } = fixture.middleware();
      expect([before, after, released, active]).toEqual([
        matched ? fixture.received().count : 0,
        before,
        before,
        0,
      ]);
    }
  }, 120_000);
}
