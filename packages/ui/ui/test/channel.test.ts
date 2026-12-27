import type {
  ChannelAllListener,
  ChannelClient,
  ChannelEvent,
  ChannelService,
  ChannelTransport,
  ChannelTransportFactory,
} from "@efkit/ui/channel";
import { ALL_EVENTS, createChannel } from "@efkit/ui/channel";
import { Context, Effect, Exit, Layer, Scope } from "effect";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

interface Payment {
  readonly id: string;
}

interface PaymentError {
  readonly message: string;
}

type PaymentEvents = {
  readonly completed: Payment;
  readonly failed: PaymentError;
};

interface WireState {
  listener?: ((type: string, payload: unknown) => void) | undefined;
  disposed: boolean;
}

function memoryWire(): {
  readonly published: { readonly type: string; readonly payload: unknown }[];
  readonly states: Set<WireState>;
  readonly factory: ChannelTransportFactory;
} {
  const published: { readonly type: string; readonly payload: unknown }[] = [];
  const states = new Set<WireState>();
  const factory: ChannelTransportFactory = () => {
    const state: WireState = { disposed: false };
    states.add(state);
    return {
      publish(type, payload) {
        published.push({ type, payload });
        for (const other of states) {
          if (other !== state && !other.disposed) {
            other.listener?.(type, payload);
          }
        }
      },
      subscribe(listener) {
        state.listener = listener;
        return () => {
          if (state.listener === listener) {
            state.listener = undefined;
          }
        };
      },
      dispose() {
        state.disposed = true;
        state.listener = undefined;
        states.delete(state);
      },
    };
  };
  return { published, states, factory };
}

class FakeBroadcastChannel {
  static instances: FakeBroadcastChannel[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  closed = false;

  constructor(readonly name: string) {
    FakeBroadcastChannel.instances.push(this);
  }

  postMessage(data: unknown): void {
    for (const other of FakeBroadcastChannel.instances) {
      if (other !== this && !other.closed && other.name === this.name) {
        other.onmessage?.({ data } as MessageEvent);
      }
    }
  }

  close(): void {
    this.closed = true;
  }

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

interface OpenChannel<Events> {
  readonly client: ChannelClient<Events>;
  dispose(): Promise<void>;
}

const opened: OpenChannel<unknown>[] = [];

function open<Events>(token: ChannelService<Events>): OpenChannel<Events> {
  const scope = Effect.runSync(Scope.make());
  const context = Effect.runSync(Scope.provide(Layer.build(token.layer), scope));
  const page: OpenChannel<Events> = {
    client: Context.get(context, token),
    dispose: () =>
      Effect.runPromise(Scope.close(scope, Exit.void)).then(
        () => undefined,
        () => undefined,
      ),
  };
  opened.push(page as OpenChannel<unknown>);
  return page;
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((page) => page.dispose()));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeBroadcastChannel.instances = [];
});

describe("UI channel", () => {
  it("delivers named and wildcard events locally with typed payloads", () => {
    const wire = memoryWire();
    const Payments = createChannel<PaymentEvents>("test/channel/local", {
      transport: wire.factory,
    });
    const { client } = open(Payments);
    const completed = vi.fn();
    const failed = vi.fn();
    const all: ChannelAllListener<PaymentEvents> = vi.fn();
    client.on("completed", completed);
    client.on("failed", failed);
    client.on(ALL_EVENTS, all);

    const payment = { id: "pay_1" };
    client.emit("completed", payment);

    expect(completed).toHaveBeenCalledExactlyOnceWith(payment);
    expect(failed).not.toHaveBeenCalled();
    expect(all).toHaveBeenCalledExactlyOnceWith({ type: "completed", payload: payment });

    client.emit("failed", { message: "declined" });
    expect(completed).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledExactlyOnceWith({ message: "declined" });
    expect(all).toHaveBeenLastCalledWith({ type: "failed", payload: { message: "declined" } });

    expectTypeOf<ChannelEvent<PaymentEvents>>().toEqualTypeOf<
      | { readonly type: "completed"; readonly payload: Payment }
      | { readonly type: "failed"; readonly payload: PaymentError }
    >();
    expectTypeOf<ChannelClient<PaymentEvents>>().toMatchTypeOf<{
      emit(type: "completed", payload: Payment): void;
      emit(type: "failed", payload: PaymentError): void;
    }>();
  });

  it("isolates listener failures and makes unsubscribe idempotent", () => {
    const wire = memoryWire();
    const Payments = createChannel<PaymentEvents>("test/channel/unsubscribe", {
      transport: wire.factory,
    });
    const { client } = open(Payments);
    const throwing = vi.fn(() => {
      throw new Error("boom");
    });
    const second = vi.fn();
    const wildcard = vi.fn();
    const offThrowing = client.on("completed", throwing);
    const offSecond = client.on("completed", second);
    client.on(ALL_EVENTS, wildcard);

    client.emit("completed", { id: "1" });
    expect(throwing).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(wildcard).toHaveBeenCalledOnce();

    offThrowing();
    offThrowing();
    offSecond();
    offSecond();
    client.emit("completed", { id: "2" });
    expect(throwing).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(wildcard).toHaveBeenCalledTimes(2);
  });

  it("delivers across services through the shared transport without echoing the sender", () => {
    const wire = memoryWire();
    const TabA = createChannel<PaymentEvents>("test/channel/tabs", { transport: wire.factory });
    const TabB = createChannel<PaymentEvents>("test/channel/tabs", { transport: wire.factory });
    const a = open(TabA).client;
    const b = open(TabB).client;
    expect(wire.states.size).toBe(0);

    const aCompleted = vi.fn();
    const aAll = vi.fn();
    const bCompleted = vi.fn();
    const bFailed = vi.fn();
    const bAll = vi.fn();
    a.on("completed", aCompleted);
    a.on(ALL_EVENTS, aAll);
    b.on("completed", bCompleted);
    b.on("failed", bFailed);
    b.on(ALL_EVENTS, bAll);
    expect(wire.states.size).toBe(2);

    a.emit("completed", { id: "tab" });
    expect(aCompleted).toHaveBeenCalledExactlyOnceWith({ id: "tab" });
    expect(aAll).toHaveBeenCalledExactlyOnceWith({ type: "completed", payload: { id: "tab" } });
    expect(bCompleted).toHaveBeenCalledExactlyOnceWith({ id: "tab" });
    expect(bFailed).not.toHaveBeenCalled();
    expect(bAll).toHaveBeenCalledExactlyOnceWith({ type: "completed", payload: { id: "tab" } });
    expect(wire.published).toEqual([{ type: "completed", payload: { id: "tab" } }]);
  });

  it("disposes the transport and ignores late emissions and subscriptions", async () => {
    const wire = memoryWire();
    const Payments = createChannel<PaymentEvents>("test/channel/dispose", {
      transport: wire.factory,
    });
    const page = open(Payments);
    const listener = vi.fn();
    const off = page.client.on("completed", listener);
    expect(wire.states.size).toBe(1);

    await page.dispose();
    expect(wire.states.size).toBe(0);
    page.client.emit("completed", { id: "late" });
    expect(listener).not.toHaveBeenCalled();
    const late = vi.fn();
    page.client.on("completed", late);
    page.client.emit("completed", { id: "later" });
    expect(late).not.toHaveBeenCalled();
    off();
    expect(wire.states.size).toBe(0);
  });

  it("ignores a transport message delivered after disposal", async () => {
    let remote: ((type: string, payload: unknown) => void) | undefined;
    const transport: ChannelTransport = {
      publish() {},
      subscribe(listener) {
        remote = listener;
        return () => {};
      },
      dispose() {},
    };
    const Payments = createChannel<PaymentEvents>("test/channel/late-remote", {
      transport: () => transport,
    });
    const page = open(Payments);
    const listener = vi.fn();
    page.client.on(ALL_EVENTS, listener);
    await page.dispose();
    remote?.("completed", { id: "late" });
    expect(listener).not.toHaveBeenCalled();
  });

  it("reports a transport failure and still delivers locally", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const transport: ChannelTransport = {
      publish() {
        throw new Error("clone failed");
      },
      subscribe() {
        return () => {};
      },
      dispose() {},
    };
    const Payments = createChannel<PaymentEvents>("test/channel/publish-failure", {
      transport: () => transport,
    });
    const { client } = open(Payments);
    const listener = vi.fn();
    client.on("completed", listener);

    client.emit("completed", { id: "local" });
    expect(listener).toHaveBeenCalledExactlyOnceWith({ id: "local" });
    expect(error).toHaveBeenCalledWith("UI channel failed to publish", expect.any(Error));
  });

  it("uses a lazy BroadcastChannel for the default transport and validates wire messages", async () => {
    FakeBroadcastChannel.instances = [];
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    const TabA = createChannel<PaymentEvents>("test/channel/broadcast");
    const TabB = createChannel<PaymentEvents>("test/channel/broadcast");
    const pageA = open(TabA);
    const pageB = open(TabB);
    expect(FakeBroadcastChannel.instances).toHaveLength(0);

    const aListener = vi.fn();
    const bListener = vi.fn();
    const bFailed = vi.fn();
    pageA.client.on("completed", aListener);
    expect(FakeBroadcastChannel.instances).toHaveLength(1);
    const [channelA] = FakeBroadcastChannel.instances;
    expect(channelA?.name).toBe("efkit:ui:channel:test/channel/broadcast");

    pageB.client.on("completed", bListener);
    pageB.client.on("failed", bFailed);
    expect(FakeBroadcastChannel.instances).toHaveLength(2);
    const channelB = FakeBroadcastChannel.instances[1]!;

    pageA.client.emit("completed", { id: "local" });
    expect(aListener).toHaveBeenCalledExactlyOnceWith({ id: "local" });
    expect(bListener).toHaveBeenCalledExactlyOnceWith({ id: "local" });

    channelB.emit({ invalid: true });
    channelB.emit({ type: 42, payload: { id: "ignored" } });
    expect(bListener).toHaveBeenCalledOnce();
    expect(bFailed).not.toHaveBeenCalled();

    channelB.emit({ type: "failed", payload: { message: "remote" } });
    expect(aListener).toHaveBeenCalledOnce();
    expect(bListener).toHaveBeenCalledOnce();
    expect(bFailed).toHaveBeenCalledExactlyOnceWith({ message: "remote" });

    const pageC = open(createChannel<PaymentEvents>("test/channel/broadcast"));
    pageC.client.emit("completed", { id: "from-emitter-only" });
    expect(FakeBroadcastChannel.instances).toHaveLength(3);
    expect(bListener).toHaveBeenLastCalledWith({ id: "from-emitter-only" });

    await pageA.dispose();
    expect(channelA?.closed).toBe(true);
  });

  it("falls back to local delivery when BroadcastChannel is unavailable or fails to construct", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    const Missing = createChannel<PaymentEvents>("test/channel/missing");
    const missing = open(Missing).client;
    const missingListener = vi.fn();
    missing.on("completed", missingListener);
    missing.emit("completed", { id: "local" });
    expect(missingListener).toHaveBeenCalledExactlyOnceWith({ id: "local" });

    vi.stubGlobal(
      "BroadcastChannel",
      class {
        constructor() {
          throw new Error("blocked");
        }
      },
    );
    const Blocked = createChannel<PaymentEvents>("test/channel/blocked");
    const blocked = open(Blocked).client;
    const blockedListener = vi.fn();
    blocked.on("completed", blockedListener);
    blocked.emit("completed", { id: "local" });
    expect(blockedListener).toHaveBeenCalledExactlyOnceWith({ id: "local" });
  });
});
