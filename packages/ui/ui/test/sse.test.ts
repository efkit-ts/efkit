import { ALL_EVENTS } from "@efkit/ui/channel";
import { createSseClient } from "@efkit/ui/sse";
import { Layer, ManagedRuntime } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

class TestSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static readonly instances: TestSource[] = [];
  readyState = TestSource.CONNECTING;
  readonly close = vi.fn(() => {
    this.readyState = TestSource.CLOSED;
  });

  constructor(
    readonly url: string,
    readonly options: EventSourceInit,
  ) {
    super();
    TestSource.instances.push(this);
  }

  emit(name: string, data: string, lastEventId: string) {
    const event = new MessageEvent(name, { data, lastEventId });
    this.dispatchEvent(event);
    return event;
  }

  open() {
    this.readyState = TestSource.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  fail(retrying: boolean) {
    this.readyState = retrying ? TestSource.CONNECTING : TestSource.CLOSED;
    const event = new Event("error");
    this.dispatchEvent(event);
    return event;
  }
}

beforeEach(() => {
  TestSource.instances.length = 0;
  vi.stubGlobal("EventSource", TestSource);
});
afterEach(() => vi.unstubAllGlobals());

it("shares a lazy connection for named and default events and closes after the last listener", async () => {
  const Events = createSseClient({ url: "/events", withCredentials: true });
  const runtime = ManagedRuntime.make(Events.layer);
  try {
    const sse = await runtime.runPromise(Events);
    expect(sse.status).toBe("idle");
    expect(TestSource.instances).toHaveLength(0);

    const named = vi.fn();
    const message = vi.fn();
    const stopNamed = sse.on("greeting", named);
    const stopMessage = sse.on("message", message);
    expect(TestSource.instances).toHaveLength(1);
    const source = TestSource.instances[0]!;
    expect(source.url).toBe("/events");
    expect(source.options.withCredentials).toBe(true);

    const greeting = source.emit("greeting", '{"count":1}', "one");
    const text = source.emit("message", "123\n456", "two");
    source.emit("other", "ignored", "three");
    expect(named.mock.calls).toEqual([[greeting]]);
    expect(message.mock.calls).toEqual([[text]]);

    stopNamed();
    stopNamed();
    source.emit("greeting", "ignored", "four");
    expect(named).toHaveBeenCalledOnce();
    expect(source.close).not.toHaveBeenCalled();
    stopMessage();
    expect(source.close).toHaveBeenCalledOnce();
    expect(sse.status).toBe("idle");

    const stopNew = sse.on("message", message);
    expect(TestSource.instances).toHaveLength(2);
    stopMessage();
    const fresh = TestSource.instances[1]!;
    const next = fresh.emit("message", "next", "five");
    expect(message).toHaveBeenLastCalledWith(next);
    expect(fresh.close).not.toHaveBeenCalled();
    stopNew();
  } finally {
    await runtime.dispose();
  }
});

it("keeps two endpoints' subscriptions, status and cleanup independent in one layer", async () => {
  const Products = createSseClient({ url: "/products/events" });
  const Chat = createSseClient({ url: "/chat/events" });
  const runtime = ManagedRuntime.make(Layer.merge(Products.layer, Chat.layer));
  try {
    const products = await runtime.runPromise(Products);
    const chat = await runtime.runPromise(Chat);
    const productStatus = await runtime.runPromise(Products.store);
    const chatStatus = await runtime.runPromise(Chat.store);
    const productHandler = vi.fn();
    const chatHandler = vi.fn();
    products.on("message", productHandler);
    chat.on("message", chatHandler);
    const [feed, messages] = TestSource.instances;
    expect(feed?.url).toBe("/products/events");
    expect(messages?.url).toBe("/chat/events");
    feed!.open();
    expect(productStatus.get()).toBe("connected");
    expect(chatStatus.get()).toBe("connecting");

    const product = feed!.emit("message", "product", "one");
    products.close();
    messages!.open();
    const message = messages!.emit("message", "chat", "two");
    expect(productHandler.mock.calls).toEqual([[product]]);
    expect(chatHandler.mock.calls).toEqual([[message]]);
    expect(productStatus.get()).toBe("closed");
    expect(chatStatus.get()).toBe("connected");
    expect(messages!.close).not.toHaveBeenCalled();
  } finally {
    await runtime.dispose();
  }
  expect(TestSource.instances[1]?.close).toHaveBeenCalledOnce();
});

it("preserves native retries, stops on a terminal error, and resumes existing subscriptions on connect", async () => {
  const onError = vi.fn();
  const Events = createSseClient({ url: "/events", onError });
  const runtime = ManagedRuntime.make(Events.layer);
  const sse = await runtime.runPromise(Events);
  const handler = vi.fn();
  const stop = sse.on("error", handler);
  const source = TestSource.instances[0]!;
  const afterClose = vi.fn();
  let resumed: TestSource | undefined;
  try {
    expect(sse.status).toBe("connecting");
    source.emit("open", "application open", "zero");
    expect(sse.status).toBe("connecting");
    source.open();
    expect(sse.status).toBe("connected");
    const failure = source.fail(true);
    expect(sse.status).toBe("reconnecting");
    sse.connect();
    expect(TestSource.instances).toHaveLength(1);
    expect(source.close).not.toHaveBeenCalled();
    source.open();
    expect(sse.status).toBe("connected");
    const message = source.emit("error", "application error", "one");
    expect(sse.status).toBe("connected");
    expect(handler.mock.calls).toEqual([[message]]);

    const terminal = source.fail(false);
    expect(sse.status).toBe("closed");
    sse.on("greeting", afterClose);
    expect(TestSource.instances).toHaveLength(1);
    sse.connect();
    expect(TestSource.instances).toHaveLength(2);
    resumed = TestSource.instances[1]!;
    resumed.open();
    const greeting = resumed.emit("greeting", "back", "two");
    const next = resumed.emit("error", "also back", "three");
    source.emit("error", "stale", "old");
    expect(handler.mock.calls).toEqual([[message], [next]]);
    expect(afterClose.mock.calls).toEqual([[greeting]]);
    expect(onError.mock.calls).toEqual([[failure], [terminal]]);
  } finally {
    await runtime.dispose();
  }
  resumed?.emit("error", "ignored", "four");
  resumed?.fail(true);
  stop();
  expect(handler).toHaveBeenCalledTimes(2);
  expect(onError).toHaveBeenCalledTimes(2);
  expect(source.close).toHaveBeenCalledOnce();
  expect(resumed?.close).toHaveBeenCalledOnce();
  expect(() => sse.on("error", handler)).toThrow("disposed SseService");
});

it("closes a live connection and does not reopen on subscribe until explicitly resumed", async () => {
  const Events = createSseClient({ url: "/events" });
  const runtime = ManagedRuntime.make(Events.layer);
  try {
    const sse = await runtime.runPromise(Events);
    sse.connect();
    const first = TestSource.instances[0]!;
    first.open();
    sse.close();
    sse.close();
    expect(sse.status).toBe("closed");
    expect(first.close).toHaveBeenCalledOnce();
    const stop = sse.on("message", vi.fn());
    expect(TestSource.instances).toHaveLength(1);
    sse.connect();
    expect(sse.status).toBe("connecting");
    const second = TestSource.instances[1]!;
    stop();
    expect(second.close).toHaveBeenCalledOnce();
    expect(sse.status).toBe("idle");
  } finally {
    await runtime.dispose();
  }
});

it("delivers server-sent events through its channel and follows channel subscriptions", async () => {
  const Events = createSseClient({ url: "/events" });
  const runtime = ManagedRuntime.make(Events.layer);
  try {
    const channel = await runtime.runPromise(Events.channel);
    const greeting = vi.fn();
    const all = vi.fn();
    const stopGreeting = channel.on("greeting", greeting);
    expect(TestSource.instances).toHaveLength(1);
    const source = TestSource.instances[0]!;
    const stopAll = channel.on(ALL_EVENTS, all);
    const event = source.emit("greeting", '{"count":1}', "one");
    expect(greeting.mock.calls).toEqual([[event]]);
    expect(all.mock.calls).toEqual([[{ type: "greeting", payload: event }]]);
    stopGreeting();
    expect(source.close).toHaveBeenCalledOnce();
    stopAll();
  } finally {
    await runtime.dispose();
  }
});
