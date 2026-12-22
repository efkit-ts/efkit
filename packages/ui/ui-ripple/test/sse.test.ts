import type { SseClient, SseHandler } from "@efkit/ui-ripple/sse";
import type { SseStatus } from "@efkit/ui/sse";
import { createClientEnvironment } from "@efkit/ui-platform-ripple/hydration";
import { createSseClient } from "@efkit/ui-ripple/sse";
import { createStore } from "@efkit/ui/store";
import { Context, Layer } from "effect";
import { mount } from "ripple";
import { expect, it, vi } from "vitest";
import { SseProbe } from "./fixtures/sse.tsrx";

class Label extends Context.Service<Label, string>()("test/ripple/sse/Label") {}

it("runs a Ripple generator with page services until unmount", async () => {
  let receive: SseHandler | undefined;
  const off = vi.fn();
  const on = vi.fn<SseClient["on"]>((_name, handler) => {
    receive = handler;
    return off;
  });
  const store = createStore<SseStatus>("idle");
  const connect = vi.fn();
  const Events = createSseClient({ url: "/events" });
  const environment = await createClientEnvironment(
    Layer.mergeAll(
      Layer.succeed(Events, { status: "idle", connect, close: vi.fn(), on }),
      Layer.succeed(Events.store, store),
      Layer.succeed(Label, "product"),
    ),
  );
  const target = document.body.appendChild(document.createElement("div"));
  const seen = vi.fn();
  function* handler(event: MessageEvent<string>) {
    const label = yield* Label;
    seen(label, event);
  }
  const unmount = mount(SseProbe, { target, props: { token: Events, environment, handler } });
  try {
    await expect.poll(() => on.mock.calls.length).toBe(1);
    expect(on).toHaveBeenCalledExactlyOnceWith("message", expect.any(Function));
    const event = new MessageEvent("message", { data: "123", lastEventId: "one" });
    receive?.(event);
    await expect.poll(() => seen.mock.calls).toEqual([["product", event]]);
    store.set("connected");
    await expect.poll(() => target.textContent).toBe("connected");
    target.querySelector("button")?.click();
    expect(connect).toHaveBeenCalledOnce();
  } finally {
    unmount();
    target.remove();
    await environment.dispose();
  }
  expect(off).toHaveBeenCalledOnce();
});
