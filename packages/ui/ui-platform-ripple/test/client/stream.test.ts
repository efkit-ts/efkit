import type { UiComponent } from "@efkit/ui-platform";
import { createClientEnvironment } from "@efkit/ui-platform-ripple/client";
import { Effect, Layer, Stream, SubscriptionRef } from "effect";
import { mount } from "ripple";
import { afterEach, describe, expect, expectTypeOf, it } from "vitest";
import { useDispatcher } from "../../src/services/use-dispatcher.js";
import { useServerAction } from "../../src/services/use-server-action.js";
import { within } from "../../src/services/within.js";
import { live } from "../fixtures/live";
import { Dispatched, Requested } from "../fixtures/stream.tsrx";
import { Ticks } from "../fixtures/ticks.action";

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

let unmount: (() => void) | undefined;
afterEach(async () => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  live.closes = 0;
  await Effect.runPromise(SubscriptionRef.set(live.ref, 0));
});

async function start(component: UiComponent) {
  const environment = await createClientEnvironment(Layer.empty);
  const target = document.body.appendChild(document.createElement("div"));
  unmount = mount(within(component, environment) as Parameters<typeof mount>[0], { target });
  await settle();
  return target;
}

const shown = (target: HTMLElement) => target.querySelector(".live")?.textContent;

describe.each([
  ["a call of useDispatcher whose action answers an Effect Stream", Dispatched],
  ["a call of useServerAction that answers an async iterable", Requested],
])("%s", (_, component) => {
  it("shows the first element, then each element as it is produced", async () => {
    const target = await start(component);
    expect(shown(target)).toBe("value 0");
    await Effect.runPromise(SubscriptionRef.set(live.ref, 1));
    await settle();
    expect(shown(target)).toBe("value 1");
    // A write from anywhere in the process reaches the page: the stream is the ref's own.
    await Effect.runPromise(SubscriptionRef.update(live.ref, (n) => n + 41));
    await settle();
    expect(shown(target)).toBe("value 42");
  });

  it("stops the stream, and releases what it held, when the component unmounts", async () => {
    await start(component);
    expect(live.closes).toBe(0);
    unmount?.();
    unmount = undefined;
    await settle();
    expect(live.closes).toBe(1);
  });
});

describe("the type of a call that answers a Stream", () => {
  it("is a promise of an AsyncIterable of its elements, and any other answer stays", () => {
    const visits = useDispatcher<typeof Ticks>;
    expectTypeOf<ReturnType<ReturnType<typeof visits>>>().toEqualTypeOf<
      Promise<AsyncIterable<number>>
    >();
    const follow = useServerAction<[], Stream.Stream<string>>;
    expectTypeOf<ReturnType<ReturnType<typeof follow>>>().toEqualTypeOf<
      Promise<AsyncIterable<string>>
    >();
    const count = useServerAction<[], number>;
    expectTypeOf<ReturnType<ReturnType<typeof count>>>().toEqualTypeOf<Promise<number>>();
  });
});
