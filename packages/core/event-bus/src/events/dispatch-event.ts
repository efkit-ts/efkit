import type { CloudEvent } from "../types/cloudevent.js";
import type { EventDispatchOptions } from "../types/events.js";
import { eventPrefix } from "./event-prefix.js";

const identifier = /^([a-z][a-z0-9_-]*):(.+)$/;

/** The state a dispatch keeps beside a dispatched event, under symbols that `Object.entries` leaves out. */
const contextKey = Symbol("efkit/events/dispatch-event/context");
const namespaceKey = Symbol("efkit/events/dispatch-event/namespace");
const timestampKey = Symbol("efkit/events/dispatch-event/timestamp");
const appNameKey = Symbol("efkit/events/dispatch-event/app-name");
const receivedKey = Symbol("efkit/events/dispatch-event/received");

/** Attributes the class declares itself; any other attribute of a received event is an extension. */
const declared = new Set([
  "specversion",
  "id",
  "source",
  "type",
  "time",
  "subject",
  "correlationid",
  "causationid",
  "data",
  "data_base64",
]);

/** Removes leading and trailing `_`, `.` and `-`. */
function trimEdges(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && "_.-".includes(text.charAt(start))) {
    start++;
  }
  while (end > start && "_.-".includes(text.charAt(end - 1))) {
    end--;
  }
  return text.slice(start, end);
}

/** One event segment: lowercase letters, digits, `_`, `-` and dots, starting with a letter. */
function segment(text: string): string {
  const clean = trimEdges(
    text
      .toLowerCase()
      .replace(/[^a-z0-9_.-]+/g, "_")
      .replace(/\.{2,}/g, "."),
  );
  return /^[a-z]/.test(clean) ? clean : `e${clean}`;
}

/**
 * The CloudEvent one dispatch executes, whatever brought it in: an HTTP request, a task run, a
 * CLI command, a message. A received event (`options.event`) keeps its own `id`, `source`, `type`,
 * `time`, `subject` and extension attributes; any other dispatch is built from the trigger's data.
 *
 * A chain of events shares one `correlationid`: an explicit one, the received event's, or the
 * parent's; the first event of a chain uses its own `id`. `causationid` is the parent's `id`.
 *
 * A built event's `source` is the name of the module it belongs to (`events` when no module is
 * named). `type` and `time` are derived when read, so a dispatch that never reads them pays
 * nothing. `type` is `<prefix>.<namespace>.<event>`: a routed identity `<namespace>:<event>`
 * supplies the namespace and the event, an identity of another form, such as the HTTP route
 * `GET:/users/{id}`, takes the dispatch `source` option (the transport: `http`, `tasks`, ...)
 * as its namespace and becomes a sanitized event. `subject` is the
 * exact routed identity. `data` is the bound context's current `input`.
 */
export class DispatchEvent<T = unknown> implements CloudEvent<T> {
  readonly [extension: string]: unknown;
  readonly specversion = "1.0";
  readonly datacontenttype: string | undefined;
  readonly dataschema: string | undefined;
  declare [contextKey]: { readonly input: T } | undefined;
  declare [namespaceKey]: string;
  declare [timestampKey]: number;
  declare [appNameKey]: string | undefined;
  declare [receivedKey]: CloudEvent | undefined;

  private constructor(
    readonly id: string,
    readonly source: string,
    readonly subject: string,
    readonly correlationid: string,
    readonly causationid: string | undefined,
    namespace: string,
    timestamp: number,
    appName: string | undefined,
    received: CloudEvent | undefined,
  ) {
    this[contextKey] = undefined;
    this[namespaceKey] = namespace;
    this[timestampKey] = timestamp;
    this[appNameKey] = appName;
    this[receivedKey] = received;
    this.datacontenttype = received?.datacontenttype;
    this.dataschema = received?.dataschema;
    if (received !== undefined) {
      for (const [name, value] of Object.entries(received)) {
        if (!declared.has(name) && name !== "datacontenttype" && name !== "dataschema") {
          (this as Record<string, unknown>)[name] = value;
        }
      }
    }
  }

  /** Builds the event of one dispatch of the routed identity `route`. */
  static create(
    id: string,
    route: string,
    options: EventDispatchOptions | undefined,
    parent: CloudEvent | undefined,
    timestamp: number,
    appName: string | undefined,
  ): DispatchEvent {
    const received = options?.event;
    const eventId = received?.id ?? id;
    return new DispatchEvent(
      eventId,
      received?.source ?? options?.module?.name ?? "events",
      received?.subject ?? route,
      options?.correlationId ??
        received?.correlationid ??
        parent?.correlationid ??
        parent?.id ??
        eventId,
      options?.causationId ?? received?.causationid ?? parent?.id,
      options?.source ?? "events",
      timestamp,
      appName,
      received,
    );
  }

  /** Binds the context whose `input` is this event's `data`; the bus calls it once, when the context exists. */
  attach(context: { readonly input: T }): this {
    this[contextKey] = context;
    return this;
  }

  get type(): string {
    const received = this[receivedKey];
    if (received !== undefined) {
      return received.type;
    }
    const match = identifier.exec(this.subject);
    const space = match?.[1] ?? this[namespaceKey];
    return `${eventPrefix(this[appNameKey])}.${space}.${segment(match ? match[2]! : this.subject)}`;
  }

  get time(): string {
    return this[receivedKey]?.time ?? new Date(this[timestampKey]).toISOString();
  }

  get data(): T {
    return this[contextKey]!.input;
  }
}
