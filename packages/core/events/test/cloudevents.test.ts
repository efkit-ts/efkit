import type { ModuleClass } from "@efkit/core/contracts";
import { createModuleRuntime, Module } from "@efkit/core";
import {
  CloudEventCodec,
  eventPrefix,
  parseEventType,
  type CloudEvent,
  type EventContext,
  type HandlerClass,
} from "@efkit/events";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { prepareEventBus } from "../src/events/prepare-event-bus.js";

const base = {
  specversion: "1.0",
  id: "inv-42",
  source: "orders:service",
  type: "com.acme.messaging.order_paid",
  time: "2026-12-09T08:42:00.000Z",
} as const;

const orderPaid: CloudEvent<{ orderId: string; amount: number }> = {
  ...base,
  datacontenttype: "application/json",
  data: { orderId: "o-1", amount: 100 },
  correlationid: "corr-7",
  causationid: "inv-41",
};

const bytes = (value: string) => new TextEncoder().encode(value);

function rejection(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected the envelope to be rejected");
}

describe("CloudEventCodec structured mode", () => {
  it("round-trips the full envelope", () => {
    const decoded = CloudEventCodec.decode(CloudEventCodec.encode(orderPaid));
    expect(decoded).toEqual(orderPaid);
  });

  it("accepts the payload as bytes or text", () => {
    const payload = CloudEventCodec.encode(orderPaid);
    expect(CloudEventCodec.decode(bytes(payload))).toEqual(CloudEventCodec.decode(payload));
  });

  it("carries binary data as data_base64", () => {
    const data = new Uint8Array([1, 2, 3]);
    const payload = CloudEventCodec.encode({ ...orderPaid, data });
    expect(JSON.parse(payload).data_base64).toBe("AQID");
    expect(CloudEventCodec.decode(payload).data).toEqual(data);
  });

  it("keeps an event without data", () => {
    expect(CloudEventCodec.decode(JSON.stringify(base)).data).toBeUndefined();
  });
});

describe("CloudEventCodec binary mode", () => {
  it("round-trips attributes as headers and data as the body", () => {
    const { headers, body } = CloudEventCodec.encodeBinary(orderPaid);
    expect(headers).toEqual({
      "ce-specversion": "1.0",
      "ce-id": "inv-42",
      "ce-source": "orders:service",
      "ce-type": "com.acme.messaging.order_paid",
      "ce-time": "2026-12-09T08:42:00.000Z",
      "ce-correlationid": "corr-7",
      "ce-causationid": "inv-41",
      "content-type": "application/json",
    });
    expect(CloudEventCodec.decodeBinary(headers, body)).toEqual(orderPaid);
  });

  it("matches header names case-insensitively and ignores other headers", () => {
    const event = CloudEventCodec.decodeBinary(
      {
        "CE-Specversion": "1.0",
        "Ce-Id": "inv-42",
        "ce-source": "orders:service",
        "ce-type": "com.acme.messaging.order_paid",
        "ce-time": base.time,
        "content-type": "application/json; charset=utf-8",
        authorization: "Bearer token",
      },
      bytes('{"orderId":"o-1","amount":100}'),
    );
    expect(event.id).toBe("inv-42");
    expect(event.data).toEqual({ orderId: "o-1", amount: 100 });
    expect(event).not.toHaveProperty("authorization");
  });

  it("leaves a non-JSON body as bytes", () => {
    const headers = {
      "ce-specversion": "1.0",
      "ce-id": "inv-42",
      "ce-source": "orders:service",
      "ce-type": "com.acme.messaging.order_paid",
      "ce-time": base.time,
      "content-type": "application/octet-stream",
    };
    expect(CloudEventCodec.decodeBinary(headers, bytes("raw")).data).toEqual(bytes("raw"));
  });

  it("treats an empty body as no data", () => {
    const headers = {
      "ce-specversion": "1.0",
      "ce-id": "inv-42",
      "ce-source": "orders:service",
      "ce-type": "com.acme.messaging.order_paid",
      "ce-time": base.time,
    };
    expect(CloudEventCodec.decodeBinary(headers, null).data).toBeUndefined();
  });
});

describe("CloudEventCodec extension attributes", () => {
  it("round-trips lowercase extension attributes in both modes", () => {
    const event: CloudEvent = { ...base, data: undefined, tenantid: "acme", trace_debug: "1" };
    expect(CloudEventCodec.decode(CloudEventCodec.encode(event))).toEqual(event);
    const { headers, body } = CloudEventCodec.encodeBinary(event);
    expect(CloudEventCodec.decodeBinary(headers, body)).toEqual(event);
  });

  it("carries a structured extension value in structured mode", () => {
    const event: CloudEvent = { ...base, data: undefined, custom: { nested: true } };
    expect(CloudEventCodec.decode(CloudEventCodec.encode(event))).toEqual(event);
  });

  it("refuses a structured extension value in binary mode instead of corrupting it", () => {
    const event: CloudEvent = { ...base, data: undefined, custom: { nested: true } };
    expect(rejection(() => CloudEventCodec.encodeBinary(event))).toBe(
      'CloudEvents attribute "custom" must be a string in binary mode',
    );
  });

  it("rejects an extension attribute name that is not lowercase", () => {
    expect(
      rejection(() => CloudEventCodec.decode(JSON.stringify({ ...base, TenantId: "acme" }))),
    ).toBe('CloudEvents extension attribute "TenantId" must use lowercase alphanumeric characters');
  });
});

describe("CloudEventCodec rejects malformed envelopes", () => {
  it.each([
    ["a wrong specversion", { specversion: "1.1" }, 'Expected "1.0"'],
    ["an empty id", { id: "" }, "length of at least 1"],
    ["a missing id", { id: undefined }, "Missing key"],
    ["an empty source", { source: "" }, "URI reference"],
    ["a missing source", { source: undefined }, "Missing key"],
    ["an empty type", { type: "" }, "dotted event type"],
    ["a type without a prefix", { type: "messaging.order_paid" }, "dotted event type"],
    ["a type without a namespace", { type: "com.acme.order_paid" }, "dotted event type"],
    ["a bare event name as the type", { type: "order_paid" }, "dotted event type"],
    ["an uppercase type segment", { type: "com.acme.messaging.Paid" }, "dotted event type"],
    ["an empty type segment", { type: "com.acme..messaging.paid" }, "dotted event type"],
    ["a non-RFC 3339 time", { time: "yesterday" }, "RFC 3339 timestamp"],
    ["a missing time", { time: undefined }, "Missing key"],
    ["a non-string datacontenttype", { datacontenttype: 7 }, "Expected string"],
  ])("rejects %s", (_, override, message) => {
    const envelope = JSON.stringify({ ...base, ...override });
    expect(rejection(() => CloudEventCodec.decode(envelope))).toContain(message);
  });

  it("rejects a payload that is not a JSON object", () => {
    expect(rejection(() => CloudEventCodec.decode("[]"))).toContain("must be a JSON object");
    expect(rejection(() => CloudEventCodec.decode("{"))).toContain("not valid JSON");
    expect(rejection(() => CloudEventCodec.decode(null))).toContain("payload is empty");
  });

  it("rejects both data and data_base64", () => {
    const envelope = JSON.stringify({ ...base, data: 1, data_base64: "AQID" });
    expect(rejection(() => CloudEventCodec.decode(envelope))).toContain("must not set both");
  });

  it("rejects data_base64 that is not valid base64", () => {
    const envelope = JSON.stringify({ ...base, data_base64: "not base64!" });
    expect(rejection(() => CloudEventCodec.decode(envelope))).toContain("not valid base64");
  });

  it("rejects a binary envelope that lacks a required attribute", () => {
    expect(
      rejection(() => CloudEventCodec.decodeBinary({ "ce-specversion": "1.0" }, null)),
    ).toContain('at ["id"]');
  });
});

describe("CloudEventCodec boundary dispatch", () => {
  const runner = createModuleRuntime().lifecycle;

  @Module()
  class Owner {}

  it("decodes once at the boundary and keeps the internal dispatch identity", async () => {
    const seen: {
      eventName: string;
      source: string | undefined;
      correlationId: string | undefined;
      causationId: string | undefined;
      input: unknown;
      received: unknown;
    }[] = [];
    class Handler {
      handle(context: EventContext<unknown>) {
        seen.push({
          eventName: context.event.subject,
          source: context.event.source,
          correlationId: context.event.correlationid,
          causationId: context.event.causationid,
          input: context.input,
          received: {
            id: context.event.id,
            type: context.event.type,
            time: context.event.time,
            data: context.event.data,
          },
        });
        return "handled";
      }
    }
    // A declaration carries its routed identity as the event key, as `@On` registers it.
    const key = Symbol("messaging:order_paid");
    const bus = prepareEventBus({
      routes: new Map([[key, { handler: new Handler(), before: [], after: [] }]]),
      runner,
      module: Owner as ModuleClass,
      matchers: new Map([
        [
          Handler as HandlerClass,
          { event: key, matcher: { kind: "text", text: "messaging:order_paid" } },
        ],
      ]),
    });
    const event = CloudEventCodec.decodeBinary(
      {
        "ce-specversion": "1.0",
        "ce-id": "inv-42",
        "ce-source": "orders:service",
        "ce-type": "com.acme.messaging.order_paid",
        "ce-time": "2026-12-09T08:42:00.000Z",
        "ce-correlationid": "corr-7",
        "ce-causationid": "inv-41",
        "content-type": "application/json",
      },
      bytes('{"orderId":"o-1","amount":100}'),
    );
    const { event: internal, options } = CloudEventCodec.toDispatch(event, "com.acme");
    // The prefix and namespace become the handler's internal identity.
    expect(internal).toEqual({
      eventName: "messaging:order_paid",
      input: { orderId: "o-1", amount: 100 },
    });
    expect(options).toEqual({
      // The received event itself: the context keeps its identity.
      event,
      source: "orders:service",
      correlationId: "corr-7",
      causationId: "inv-41",
    });
    const handlers = Object.freeze([Handler as HandlerClass]);
    const result = await Effect.runPromise(
      bus.dispatchMessageContextEffect(
        internal.eventName,
        handlers,
        (store) => ({ input: internal.input, store, result: undefined }),
        options,
      ),
    );
    expect(result).toBe("handled");
    expect(seen).toEqual([
      {
        eventName: "messaging:order_paid",
        source: "orders:service",
        correlationId: "corr-7",
        causationId: "inv-41",
        input: { orderId: "o-1", amount: 100 },
        // The context's event is the received envelope, not a rebuilt one.
        received: {
          id: "inv-42",
          type: "com.acme.messaging.order_paid",
          time: "2026-12-09T08:42:00.000Z",
          data: { orderId: "o-1", amount: 100 },
        },
      },
    ]);
  });

  it("rejects a type that is not <prefix>.<namespace>.<event> of the application", () => {
    expect(() =>
      CloudEventCodec.toDispatch({ ...orderPaid, type: "order_paid" }, "com.acme"),
    ).toThrow('must be <prefix>.<namespace>.<event> with the prefix "com.acme"');
    expect(() =>
      CloudEventCodec.toDispatch(
        { ...orderPaid, type: "io.other.messaging.order_paid" },
        "com.acme",
      ),
    ).toThrow('with the prefix "com.acme"');
  });
});

describe("CloudEventCodec.create", () => {
  it("builds a valid envelope whose type applies the prefix to the internal identity", () => {
    const event = CloudEventCodec.create(
      { eventName: "messaging:order_paid", data: { orderId: "o-1" }, source: "orders:service" },
      "com.acme",
      "efkit",
    );
    expect(event.specversion).toBe("1.0");
    expect(event.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(event.source).toBe("orders:service");
    expect(event.type).toBe("com.acme.messaging.order_paid");
    expect(event.datacontenttype).toBe("application/json");
    expect(event.data).toEqual({ orderId: "o-1" });
    expect(Date.parse(event.time)).not.toBeNaN();
    expect(event).not.toHaveProperty("correlationid");
    // A created envelope is a valid one: it decodes without loss.
    expect(CloudEventCodec.decode(CloudEventCodec.encode(event))).toEqual(event);
  });

  it("falls back to the default source and carries tracing attributes", () => {
    const event = CloudEventCodec.create(
      { eventName: "ws:ping", data: 1, correlationid: "corr-7", causationid: "inv-41" },
      "com.acme",
      "events",
    );
    expect(event.type).toBe("com.acme.ws.ping");
    expect(event.source).toBe("events");
    expect(event.correlationid).toBe("corr-7");
    expect(event.causationid).toBe("inv-41");
  });

  it("rejects an event that is not namespaced", () => {
    expect(() => CloudEventCodec.create({ eventName: "ping", data: 1 }, "com.acme", "s")).toThrow(
      "must be namespaced as <namespace>:<event>",
    );
  });

  it("issues a distinct id per event", () => {
    const ids = new Set(
      Array.from(
        { length: 200 },
        () => CloudEventCodec.create({ eventName: "messaging:t", data: null }, "com.acme", "s").id,
      ),
    );
    expect(ids.size).toBe(200);
  });
});

describe("event type helpers", () => {
  it.each([
    ["acme", "com.acme"],
    ["My App", "com.my_app"],
    ["order-service", "com.order_service"],
    [undefined, "com.efkit"],
    ["", "com.efkit"],
    ["  ", "com.efkit"],
    ["9lives", "com.efkit"],
  ])("derives the prefix of application %j as %s", (name, prefix) => {
    expect(eventPrefix(name)).toBe(prefix);
  });

  it("splits a type of the application's prefix at its namespace", () => {
    expect(parseEventType("com.acme.messaging.order.42", "com.acme")).toEqual({
      prefix: "com.acme",
      namespace: "messaging",
      event: "order.42",
    });
    expect(parseEventType("io.github.efkit.ws.ping", "io.github.efkit")?.namespace).toBe("ws");
    // The namespace is whatever the type declares; a handler decides whether it is ours.
    expect(parseEventType("com.acme.orders.paid", "com.acme")).toEqual({
      prefix: "com.acme",
      namespace: "orders",
      event: "paid",
    });
    expect(parseEventType("com.efkit.messaging.created", "com.acme")).toBeUndefined();
    expect(parseEventType("com.acme.order_paid", "com.acme")).toBeUndefined();
  });
});
