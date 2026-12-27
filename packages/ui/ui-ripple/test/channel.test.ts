import type { ChannelAllHandler, ChannelHandler, ChannelHook } from "@efkit/ui-ripple/channel";
import type { ChannelTransportFactory } from "@efkit/ui/channel";
import { createClientEnvironment } from "@efkit/ui-platform-ripple/hydration";
import { createChannel, createChannelHook } from "@efkit/ui-ripple/channel";
import { Context, Effect, Layer } from "effect";
import { mount } from "ripple";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PaymentEvents } from "./fixtures/channel-types.js";
import { ChannelProbe } from "./fixtures/channel.tsrx";

function testTransport(): {
  readonly published: { readonly type: string; readonly payload: unknown }[];
  readonly factory: ChannelTransportFactory;
  readonly isSubscribed: () => boolean;
  readonly receive: (type: string, payload: unknown) => void;
} {
  let remote: ((type: string, payload: unknown) => void) | undefined;
  const published: { readonly type: string; readonly payload: unknown }[] = [];
  const factory: ChannelTransportFactory = () => ({
    publish(type, payload) {
      published.push({ type, payload });
    },
    subscribe(listener) {
      remote = listener;
      return () => {
        remote = undefined;
      };
    },
    dispose() {
      remote = undefined;
    },
  });
  return {
    published,
    factory,
    isSubscribed: () => remote !== undefined,
    receive: (type, payload) => remote?.(type, payload),
  };
}

class Label extends Context.Service<Label, string>()("test/ripple/channel/Label") {}

let unmount: (() => void) | undefined;
let environment: Awaited<ReturnType<typeof createClientEnvironment>> | undefined;
let target: HTMLElement | undefined;

afterEach(async () => {
  unmount?.();
  unmount = undefined;
  target?.remove();
  target = undefined;
  await environment?.dispose();
  environment = undefined;
  vi.restoreAllMocks();
});

function render(
  useEvents: ChannelHook<PaymentEvents>,
  handlers: {
    readonly onCompleted?: ChannelHandler<PaymentEvents["completed"]> | undefined;
    readonly onFailed?: ChannelHandler<PaymentEvents["failed"]> | undefined;
    readonly onAll?: ChannelAllHandler<PaymentEvents> | undefined;
  },
): HTMLElement {
  target = document.body.appendChild(document.createElement("div"));
  unmount = mount(ChannelProbe, {
    target,
    props: { useEvents, environment: environment!, ...handlers },
  });
  return target;
}

describe("Ripple channel hook", () => {
  it("subscribes named and wildcard handlers and unsubscribes on unmount", async () => {
    const wire = testTransport();
    const Payments = createChannel<PaymentEvents>("test/ripple/channel/subscriptions", {
      transport: wire.factory,
    });
    const usePaymentEvents = createChannelHook(Payments);
    environment = await createClientEnvironment();

    const completed = vi.fn();
    const failed = vi.fn();
    const all = vi.fn();
    render(usePaymentEvents, {
      onCompleted: completed,
      onFailed: failed,
      onAll: all,
    });
    await expect.poll(() => wire.isSubscribed()).toBe(true);

    const client = environment.resolve(Payments);
    expect(client).toBeDefined();
    client!.emit("completed", { id: "one" });
    expect(completed).toHaveBeenCalledExactlyOnceWith({ id: "one" });
    expect(failed).not.toHaveBeenCalled();
    expect(all).toHaveBeenCalledExactlyOnceWith({ type: "completed", payload: { id: "one" } });

    wire.receive("failed", { message: "remote" });
    expect(failed).toHaveBeenCalledExactlyOnceWith({ message: "remote" });
    expect(all).toHaveBeenLastCalledWith({ type: "failed", payload: { message: "remote" } });
    expect(wire.published).toEqual([{ type: "completed", payload: { id: "one" } }]);

    unmount?.();
    unmount = undefined;
    client!.emit("completed", { id: "after-unmount" });
    wire.receive("failed", { message: "late" });
    expect(completed).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledOnce();
    expect(all).toHaveBeenCalledTimes(2);
  });

  it("runs a generator handler in the page layer and interrupts it on unmount", async () => {
    const wire = testTransport();
    const Payments = createChannel<PaymentEvents>("test/ripple/channel/generator", {
      transport: wire.factory,
    });
    const usePaymentEvents = createChannelHook(Payments);
    environment = await createClientEnvironment(Layer.succeed(Label, "product"));

    const seen = vi.fn();
    const finalized = vi.fn();
    const handler = function* (payload: PaymentEvents["completed"]) {
      const label = yield* Label;
      try {
        seen(label, payload);
        yield* Effect.never;
      } finally {
        finalized();
      }
    };
    render(usePaymentEvents, { onCompleted: handler });
    await expect.poll(() => wire.isSubscribed()).toBe(true);

    environment.resolve(Payments)!.emit("completed", { id: "one" });
    await expect.poll(() => seen.mock.calls).toEqual([["product", { id: "one" }]]);

    unmount?.();
    unmount = undefined;
    await expect.poll(() => finalized.mock.calls.length).toBe(1);
  });
});
