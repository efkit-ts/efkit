import type { CloudEvent } from "@efkit/event-bus";
import * as Clock from "effect/Clock";
import { SecureRandom, WebCrypto } from "effect/crypto";
import { decode as decodeBase64, encode as encodeBase64 } from "effect/encoding/Base64";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { EventDispatchOptions } from "../types/events.js";
import { CloudEventSchema } from "./cloud-event-schema.js";
import { parseEventType } from "./parse-event-type.js";

const decodeAttributes = Schema.decodeUnknownSync(CloudEventSchema());
const decoder = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();

/** Attribute names the CloudEvents JSON format declares; every other name is an extension. */
const declaredAttributes = new Set([
  "specversion",
  "id",
  "source",
  "type",
  "time",
  "datacontenttype",
  "dataschema",
  "subject",
  "correlationid",
  "causationid",
]);
const extensionName = /^[a-z0-9_]+$/;
const prefix = "ce-";
/** A JSON media type, with or without parameters such as `; charset=utf-8`. */
const jsonMediaType = /^application\/(?:[\w!#$%&'*+.^`|-]*\+)?json(?:\s*;|$)/i;

/** Event attributes carried as headers, keyed in lowercase as a transport delivers them. */
export type CloudEventHeaders = Readonly<Record<string, string | undefined>>;

/** A binary-mode event ready for the transport: attribute headers and the raw body. */
export interface BinaryCloudEvent {
  readonly headers: Record<string, string>;
  readonly body: Uint8Array | null;
}

/**
 * What a boundary hands the event bus for a decoded CloudEvent: the internal
 * event keeps its own field names, so handler selection and the dispatch path
 * are unchanged by the envelope.
 */
export interface CloudEventDispatch {
  /** The internal event; its `eventName` is the CloudEvents `type`. */
  readonly event: { readonly eventName: string; readonly input: unknown };
  readonly options: EventDispatchOptions;
}

function reject(message: string): never {
  throw new TypeError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(source: string): unknown {
  try {
    return JSON.parse(source) as unknown;
  } catch {
    return reject("CloudEvent payload is not valid JSON");
  }
}

/** Reads the text of a payload, rejecting bytes that are not valid UTF-8. */
function utf8(body: Uint8Array): string {
  try {
    return decoder.decode(body);
  } catch {
    return reject("CloudEvent body is not valid UTF-8");
  }
}

/**
 * Validates the declared attributes and keeps every extension attribute.
 * An extension name must be lowercase so it cannot collide with a future attribute.
 */
function validate(attributes: Record<string, unknown>): CloudEvent {
  const declared: Record<string, unknown> = {};
  const extensions: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(attributes)) {
    if (declaredAttributes.has(name)) {
      declared[name] = value;
    } else if (extensionName.test(name)) {
      extensions[name] = value;
    } else {
      reject(
        `CloudEvents extension attribute "${name}" must use lowercase alphanumeric characters`,
      );
    }
  }
  return { ...decodeAttributes(declared), ...extensions } as CloudEvent;
}

/** The `data` an application receives from a body, parsed when the content type is JSON. */
function decodeBody(body: Uint8Array | null, contentType: string | undefined): unknown {
  if (body === null || body.length === 0) {
    return undefined;
  }
  return contentType !== undefined && jsonMediaType.test(contentType)
    ? parseJson(utf8(body))
    : body;
}

/**
 * Decodes a structured-mode envelope object, as a transport codec has already
 * parsed it: validates the attributes and resolves `data` and `data_base64`.
 */
function decodeValue(parsed: unknown): CloudEvent {
  if (!isRecord(parsed)) {
    reject("CloudEvent must be a JSON object");
  }
  const { data_base64, data, ...attributes } = parsed;
  const event = validate(attributes);
  if (data_base64 !== undefined) {
    if (data !== undefined) {
      reject('CloudEvent must not set both "data" and "data_base64"');
    }
    if (typeof data_base64 !== "string") {
      reject('CloudEvents attribute "data_base64" must be a string');
    }
    const decoded = decodeBase64(data_base64);
    if (Result.isFailure(decoded)) {
      reject('CloudEvents attribute "data_base64" is not valid base64');
    }
    return { ...event, data: decoded.success };
  }
  return { ...event, data };
}

/** Bytes are carried as they are; any other value is serialized as JSON. */
function encodeBody(data: unknown): Uint8Array | null {
  if (data === undefined) {
    return null;
  }
  return data instanceof Uint8Array ? data : encoder.encode(JSON.stringify(data));
}

export const CloudEventCodec = {
  /** Decodes a structured-mode event: the whole envelope, as JSON, is the payload. */
  decode(payload: Uint8Array | string | null): CloudEvent {
    if (payload === null) {
      reject("CloudEvent payload is empty");
    }
    const parsed: unknown =
      typeof payload === "string" ? parseJson(payload) : parseJson(utf8(payload));
    return decodeValue(parsed);
  },

  /**
   * Decodes a structured-mode envelope object a transport codec has already
   * parsed, such as a JSON message. Validates every attribute.
   */
  decodeValue,

  /**
   * The JSON-ready wire form of a structured-mode event: bytes in `data` become
   * `data_base64`. A transport codec serializes this object.
   */
  toWire(event: CloudEvent): Record<string, unknown> {
    const { data, ...attributes } = event;
    if (data instanceof Uint8Array) {
      return { ...attributes, data_base64: encodeBase64(data) };
    }
    return data === undefined ? { ...attributes } : { ...attributes, data };
  },

  /** Encodes a structured-mode event: the whole envelope becomes a JSON payload. */
  encode(event: CloudEvent): string {
    return JSON.stringify(CloudEventCodec.toWire(event));
  },

  /**
   * Maps a decoded CloudEvent of the application `prefix` onto the internal event and
   * dispatch options. The event's namespace is kept as the handler sees it; any handler
   * of the application may declare it.
   */
  toDispatch(event: CloudEvent, prefix: string): CloudEventDispatch {
    const type = parseEventType(event.type, prefix);
    if (type === undefined) {
      reject(
        `CloudEvents type "${event.type}" must be <prefix>.<namespace>.<event> with the prefix "${prefix}"`,
      );
    }
    // Handlers declare the internal identity, `<namespace>:<event>`; the
    // application's prefix never reaches a handler.
    return {
      event: { eventName: `${type.namespace}:${type.event}`, input: event.data },
      options: {
        event,
        source: event.source,
        correlationId: event.correlationid,
        causationId: event.causationid,
      },
    };
  },

  /**
   * Builds a fresh envelope for an outbound event. The caller names the event
   * by its internal identity (`<namespace>:<event>`); the application's prefix
   * and the wire `type` are applied here, so neither reaches a publisher.
   * `id` and `time` are minted once, the same way for every boundary.
   */
  create<T>(
    event: {
      /** The internal event identity a handler declares, such as `messaging:order_created`. */
      readonly eventName: string;
      readonly data: T;
      readonly source?: string | undefined;
      readonly correlationid?: string | undefined;
      readonly causationid?: string | undefined;
      readonly subject?: string | undefined;
      readonly datacontenttype?: string | undefined;
    },
    /** The application's CloudEvents prefix, from `eventPrefix(appName)`. */
    prefix: string,
    /** The default `source` when the event names none. */
    source: string,
  ): CloudEvent<T> {
    const separator = event.eventName.indexOf(":");
    if (separator === -1) {
      reject(`Event "${event.eventName}" must be namespaced as <namespace>:<event>`);
    }
    const webCrypto = WebCrypto.WebCrypto.defaultValue();
    const id =
      typeof webCrypto.randomUUID === "function"
        ? webCrypto.randomUUID()
        : SecureRandom.uuidV4Unsafe();
    return {
      specversion: "1.0",
      id,
      source: event.source ?? source,
      // `<prefix>.<namespace>.<event>`: the internal `:` becomes the next dot.
      type: `${prefix}.${event.eventName.slice(0, separator)}.${event.eventName.slice(separator + 1)}`,
      time: new Date(Clock.Clock.defaultValue().currentTimeMillisUnsafe()).toISOString(),
      datacontenttype: event.datacontenttype ?? "application/json",
      data: event.data,
      ...(event.subject === undefined ? {} : { subject: event.subject }),
      ...(event.correlationid === undefined ? {} : { correlationid: event.correlationid }),
      ...(event.causationid === undefined ? {} : { causationid: event.causationid }),
    };
  },

  /** Decodes a binary-mode event: attributes arrive as `ce-` headers and `data` is the body. */
  decodeBinary(headers: CloudEventHeaders, body: Uint8Array | null): CloudEvent {
    const attributes: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(headers)) {
      const lower = name.toLowerCase();
      if (value === undefined) {
        continue;
      }
      if (lower.startsWith(prefix)) {
        attributes[lower.slice(prefix.length)] = value;
      } else if (lower === "content-type") {
        attributes.datacontenttype = value;
      }
    }
    const event = validate(attributes);
    return { ...event, data: decodeBody(body, event.datacontenttype) };
  },

  /** Encodes a binary-mode event: attributes become `ce-` headers and `data` becomes the body. */
  encodeBinary(event: CloudEvent): BinaryCloudEvent {
    const { data, datacontenttype, ...attributes } = event;
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(attributes)) {
      if (value !== undefined) {
        // A header carries text only; stringifying a structured value would corrupt it.
        if (typeof value !== "string") {
          reject(`CloudEvents attribute "${name}" must be a string in binary mode`);
        }
        headers[`${prefix}${name}`] = value;
      }
    }
    if (datacontenttype !== undefined) {
      headers["content-type"] = datacontenttype;
    }
    return { headers, body: encodeBody(data) };
  },
};
