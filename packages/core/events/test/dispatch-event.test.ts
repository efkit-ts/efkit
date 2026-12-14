import { describe, expect, it } from "vitest";
import type { CloudEvent } from "../src/index.js";
import { DispatchEvent } from "../src/events/dispatch-event.js";

const create = (route: string, source: string | undefined, appName: string | undefined = "acme") =>
  DispatchEvent.create(
    "evt-1",
    route,
    source === undefined ? undefined : { source },
    undefined,
    0,
    appName,
  );

describe("DispatchEvent", () => {
  it.each([
    ["an HTTP route", "GET:/users/{id}", "http", "com.acme.http.get_users_id"],
    ["a task", "task:send-notification", "tasks", "com.acme.task.send-notification"],
    ["a scheduled task", "task:schedule:Weekly", "tasks", "com.acme.task.schedule_weekly"],
    ["a message", "messaging:created", "orders:service", "com.acme.messaging.created"],
    ["an event of another source", "Query", "events", "com.acme.events.query"],
  ])(
    "builds the type of %s from its identity's own namespace, or its source",
    (_, route, source, type) => {
      const event = create(route, source);
      expect(event.type).toBe(type);
      // The exact routed identity is the subject.
      expect(event.subject).toBe(route);
      expect(event.specversion).toBe("1.0");
    },
  );

  it("names the module as the source of a built event and keeps the transport in the type", () => {
    class OrdersModule {}
    const event = DispatchEvent.create(
      "evt-1",
      "GET:/orders",
      { source: "http", module: OrdersModule },
      undefined,
      0,
      "acme",
    );
    expect(event.source).toBe("OrdersModule");
    expect(event.type).toBe("com.acme.http.get_orders");
    // Without a module, the event's source is `events`.
    expect(create("task:run", "tasks").source).toBe("events");
  });

  it("takes the prefix from the application name and falls back to efkit", () => {
    expect(create("task:run", "tasks", "My App").type).toBe("com.my_app.task.run");
    expect(
      DispatchEvent.create("evt-1", "task:run", { source: "tasks" }, undefined, 0, undefined).type,
    ).toBe("com.efkit.task.run");
  });

  it("enumerates its CloudEvents attributes alone, keeping the state of its dispatch out", () => {
    const received: CloudEvent = {
      specversion: "1.0",
      id: "evt-received",
      source: "orders",
      type: "com.acme.messaging.created",
      time: "2026-01-01T00:00:00.000Z",
      data: { id: 7 },
      tenantid: "acme",
    };
    const event = DispatchEvent.create(
      "evt-1",
      "orders:created",
      { event: received },
      undefined,
      0,
      "acme",
    );
    event.attach({ input: received.data });
    expect(Object.fromEntries(Object.entries(event))).toEqual({
      specversion: "1.0",
      id: "evt-received",
      source: "orders",
      subject: "orders:created",
      correlationid: "evt-received",
      tenantid: "acme",
    });
    expect(event.time).toBe(received.time);
    expect(event.type).toBe(received.type);
    expect(event.data).toEqual({ id: 7 });
    // A built event has no extension attributes either.
    expect(Object.keys(create("task:run", "tasks")).sort()).toEqual(
      [
        "specversion",
        "datacontenttype",
        "dataschema",
        "id",
        "source",
        "subject",
        "correlationid",
        "causationid",
      ].sort(),
    );
  });

  it("derives time when read and reflects the bound context's current input", () => {
    const context = { input: "first" as unknown };
    const event = DispatchEvent.create("evt-1", "task:run", undefined, undefined, 123456, "acme");
    event.attach(context);
    expect(event.time).toBe(new Date(123456).toISOString());
    expect(event.data).toBe("first");
    context.input = "second";
    expect(event.data).toBe("second");
  });

  it("keeps the identity and extension attributes of a received event", () => {
    const received: CloudEvent = {
      specversion: "1.0",
      id: "wire-7",
      source: "orders:service",
      type: "com.shop.messaging.order_paid",
      time: "2026-12-09T08:42:00.000Z",
      datacontenttype: "application/json",
      tenantid: "acme",
      correlationid: "corr-7",
      data: { amount: 1 },
    };
    const event = DispatchEvent.create(
      "evt-1",
      "messaging:order_paid",
      { event: received },
      undefined,
      0,
      "acme",
    );
    expect(event).toMatchObject({
      id: "wire-7",
      source: "orders:service",
      type: "com.shop.messaging.order_paid",
      time: "2026-12-09T08:42:00.000Z",
      datacontenttype: "application/json",
      correlationid: "corr-7",
      subject: "messaging:order_paid",
      tenantid: "acme",
    });
  });

  it("continues the parent's correlation and names it the cause", () => {
    const parent = create("task:parent", "tasks");
    const child = DispatchEvent.create("evt-2", "task:child", undefined, parent, 0, "acme");
    expect(child.correlationid).toBe("evt-1");
    expect(child.causationid).toBe("evt-1");
  });
});
