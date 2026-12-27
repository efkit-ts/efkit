import type { SseClient, SseHandler } from "@efkit/ui-react/sse";
import type { ChannelClient } from "@efkit/ui/channel";
import type { SseChannelEvents, SseStatus } from "@efkit/ui/sse";
import { createClientEnvironment, LevelEnvironment } from "@efkit/ui-platform-react/hydration";
import { createChannelHook } from "@efkit/ui-react/channel";
import { createSseClient, useSse } from "@efkit/ui-react/sse";
import { createStore } from "@efkit/ui/store";
import { Context, Effect, Layer } from "effect";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const Events = createSseClient({ url: "/events" });

function Probe({ handler }: { readonly handler: SseHandler }) {
  const { status, close } = useSse(Events);
  const useEvents = createChannelHook(Events.channel);
  useEvents("greeting", handler);
  return createElement("button", { onClick: close }, status);
}

class Label extends Context.Service<Label, string>()("test/react/sse/Label") {}

it("runs the latest React generator in the page layer and interrupts it on unmount", async () => {
  let receive: SseHandler | undefined;
  const off = vi.fn();
  const onMock = vi.fn((_name: string, handler: SseHandler) => {
    receive = handler;
    return off;
  });
  const on = onMock as unknown as SseClient["on"];
  const channel = {
    name: "test/sse",
    emit: vi.fn(),
    on: onMock,
  } as unknown as ChannelClient<SseChannelEvents>;
  const store = createStore<SseStatus>("idle");
  const close = vi.fn();
  const environment = await createClientEnvironment(
    Layer.mergeAll(
      Layer.succeed(Events, { status: "idle", connect: vi.fn(), close, on }),
      Layer.succeed(Events.store, store),
      Layer.succeed(Events.channel, channel),
      Layer.succeed(Label, "product"),
    ),
  );
  const target = document.createElement("div");
  const root = createRoot(target);
  const finalized = vi.fn();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    const first = vi.fn();
    await act(async () => {
      root.render(createElement(Probe, { handler: first }));
    });
    expect(onMock).not.toHaveBeenCalled();
    expect(target.textContent).toBe("idle");
    const render = (handler: SseHandler) =>
      act(async () => {
        root.render(
          createElement(
            LevelEnvironment,
            { value: environment },
            createElement(Probe, { handler }),
          ),
        );
      });
    await render(first);
    expect(onMock).toHaveBeenCalledExactlyOnceWith("greeting", expect.any(Function));
    const seen = vi.fn();
    await render(function* (event) {
      const label = yield* Label;
      try {
        seen(label, event);
        yield* Effect.never;
      } finally {
        finalized();
      }
    });
    const event = new MessageEvent("greeting", { data: "123", lastEventId: "one" });
    receive?.(event);
    expect(onMock).toHaveBeenCalledOnce();
    expect(off).not.toHaveBeenCalled();
    expect(first).not.toHaveBeenCalled();
    await expect.poll(() => seen.mock.calls).toEqual([["product", event]]);
    await act(async () => {
      store.set("reconnecting");
    });
    expect(target.textContent).toBe("reconnecting");
    target.querySelector("button")?.click();
    expect(close).toHaveBeenCalledOnce();
  } finally {
    await act(async () => {
      root.unmount();
    });
    await environment.dispose();
    vi.unstubAllGlobals();
  }
  expect(off).toHaveBeenCalledOnce();
  await expect.poll(() => finalized.mock.calls.length).toBe(1);
});
