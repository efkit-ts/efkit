import type { UiComponent, UiEnvironment } from "@efkit/ui-platform";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple";
import { createUiClientEnvironment } from "@efkit/ui-platform-ripple/client";
import { Effect, Layer, SubscriptionRef } from "effect";
import { mount } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import { live } from "../fixtures/live";
import { Live } from "../fixtures/stream.tsrx";

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

const rooted = (component: UiComponent, environment: UiEnvironment) => () => {
  RippleUiEnvironment.set(environment);
  return component({} as never);
};

let unmount: (() => void) | undefined;
afterEach(async () => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
  live.closes = 0;
  await Effect.runPromise(SubscriptionRef.set(live.ref, 0));
});

async function start() {
  const environment = await createUiClientEnvironment(Layer.empty);
  const target = document.body.appendChild(document.createElement("div"));
  unmount = mount(rooted(Live, environment) as Parameters<typeof mount>[0], { target });
  await settle();
  return target;
}

const shown = (target: HTMLElement) => target.querySelector(".live")?.textContent;

describe("an Effect Stream in a Ripple component", () => {
  it("shows the first element, then each element as it is produced", async () => {
    const target = await start();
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
    await start();
    expect(live.closes).toBe(0);
    unmount?.();
    unmount = undefined;
    await settle();
    expect(live.closes).toBe(1);
  });
});
