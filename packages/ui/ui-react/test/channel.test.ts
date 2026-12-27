import type { ChannelAllHandler, ChannelHandler, ChannelHook } from "@efkit/ui-react/channel";
import type { ChannelTransportFactory } from "@efkit/ui/channel";
import { createClientEnvironment, LevelEnvironment } from "@efkit/ui-platform-react/hydration";
import { createChannel, createChannelHook } from "@efkit/ui-react/channel";
import { Context, Effect, Layer } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChannelProbe, type PaymentEvents } from "./fixtures/channel.tsx";

function testTransport(): {
  readonly published: { readonly type: string; readonly payload: unknown }[];
  readonly factory: ChannelTransportFactory;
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
    receive: (type, payload) => remote?.(type, payload),
  };
}

class Label extends Context.Service<Label, string>()("test/react/channel/Label") {}

let root: Root | undefined;
let target: HTMLElement | undefined;
let environment: Awaited<ReturnType<typeof createClientEnvironment>> | undefined;

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  root = undefined;
  target?.remove();
  target = undefined;
  await environment?.dispose();
  environment = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function render(
  useEvents: ChannelHook<PaymentEvents>,
  handlers: {
    readonly onCompleted?: ChannelHandler<PaymentEvents["completed"]> | undefined;
    readonly onFailed?: ChannelHandler<PaymentEvents["failed"]> | undefined;
    readonly onAll?: ChannelAllHandler<PaymentEvents> | undefined;
  },
  withEnvironment = true,
): Promise<HTMLElement> {
  target ??= document.body.appendChild(document.createElement("div"));
  root ??= createRoot(target);
  const probe = createElement(ChannelProbe, { useEvents, ...handlers });
  await act(async () => {
    root!.render(
      withEnvironment ? createElement(LevelEnvironment, { value: environment }, probe) : probe,
    );
  });
  return target;
}

describe("React channel hook", () => {
  it("subscribes named and wildcard handlers, uses the latest handler, and unsubscribes on unmount", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const wire = testTransport();
    const Payments = createChannel<PaymentEvents>("test/react/channel/subscriptions", {
      transport: wire.factory,
    });
    const usePaymentEvents = createChannelHook(Payments);
    environment = await createClientEnvironment();

    const completed = vi.fn();
    const failed = vi.fn();
    const all = vi.fn();
    await render(usePaymentEvents, {
      onCompleted: completed,
      onFailed: failed,
      onAll: all,
    });

    const client = environment.resolve(Payments);
    expect(client).toBeDefined();
    client!.emit("completed", { id: "one" });
    expect(completed).toHaveBeenCalledExactlyOnceWith({ id: "one" });
    expect(failed).not.toHaveBeenCalled();
    expect(all).toHaveBeenCalledExactlyOnceWith({ type: "completed", payload: { id: "one" } });

    wire.receive("failed", { message: "remote" });
    expect(failed).toHaveBeenCalledExactlyOnceWith({ message: "remote" });
    expect(all).toHaveBeenLastCalledWith({ type: "failed", payload: { message: "remote" } });

    const next = vi.fn();
    await render(usePaymentEvents, { onCompleted: next });
    expect(completed).toHaveBeenCalledOnce();
    client!.emit("completed", { id: "two" });
    expect(next).toHaveBeenCalledExactlyOnceWith({ id: "two" });
    expect(completed).toHaveBeenCalledOnce();
    expect(wire.published).toEqual([
      { type: "completed", payload: { id: "one" } },
      { type: "completed", payload: { id: "two" } },
    ]);

    await act(async () => {
      root!.unmount();
    });
    root = undefined;
    client!.emit("completed", { id: "after-unmount" });
    wire.receive("failed", { message: "late" });
    expect(completed).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledOnce();
  });

  it("runs a generator handler in the page layer and interrupts it on unmount", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const wire = testTransport();
    const Payments = createChannel<PaymentEvents>("test/react/channel/generator", {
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
    await render(usePaymentEvents, { onCompleted: handler });

    environment.resolve(Payments)!.emit("completed", { id: "one" });
    await expect.poll(() => seen.mock.calls).toEqual([["product", { id: "one" }]]);

    await act(async () => {
      root!.unmount();
    });
    root = undefined;
    await expect.poll(() => finalized.mock.calls.length).toBe(1);
  });

  it("no-ops when the page has no service", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const wire = testTransport();
    const Payments = createChannel<PaymentEvents>("test/react/channel/missing", {
      transport: wire.factory,
    });
    const usePaymentEvents = createChannelHook(Payments);
    environment = await createClientEnvironment();
    const completed = vi.fn();
    await render(usePaymentEvents, { onCompleted: completed }, false);

    environment.resolve(Payments)!.emit("completed", { id: "one" });
    expect(completed).not.toHaveBeenCalled();
  });
});
