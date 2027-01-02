import type { ModuleClass } from "@efkit/core/contracts";
import type * as HttpEffect from "effect/http/HttpEffect";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Effect from "effect/Effect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import type { HttpUse } from "../types/http.js";

type Entries = ReadonlyMap<string, string>;

const namePattern = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const valuePattern = /^[^\0\r\n]*$/;

/** Validates headers into lower-case names, as Effect stores them. */
function entriesOf(headers: unknown, label: string): Map<string, string> {
  if (typeof headers !== "object" || headers === null || Array.isArray(headers)) {
    throw new TypeError(`${label} must map header names to strings`);
  }
  const entries = new Map<string, string>();
  for (const [name, value] of Object.entries(headers) as [string, unknown][]) {
    if (!namePattern.test(name)) {
      throw new TypeError(`${label} name "${name}" is not a valid header name`);
    }
    if (typeof value !== "string" || !valuePattern.test(value)) {
      throw new TypeError(`${label} "${name}" must be a string without line breaks`);
    }
    const key = name.toLowerCase();
    if (entries.has(key)) {
      throw new TypeError(`${label} "${name}" is configured twice`);
    }
    entries.set(key, value);
  }
  return entries;
}

/** Each module's `UseHttp` headers, merged across its registrations, over the application's. */
function moduleEntries(uses: readonly HttpUse[], app: Entries) {
  const own = new Map<ModuleClass, Map<string, string>>();
  for (const { owner, options } of uses) {
    if (options?.headers === undefined) {
      continue;
    }
    const merged = own.get(owner) ?? new Map<string, string>();
    for (const [name, value] of entriesOf(options.headers, "HTTP headers")) {
      if (merged.has(name) && merged.get(name) !== value) {
        throw new Error(`Conflicting HTTP header "${name}" for ${owner.name}`);
      }
      merged.set(name, value);
    }
    own.set(owner, merged);
  }
  return new Map([...own].map(([owner, headers]) => [owner, new Map([...app, ...headers])]));
}

/**
 * The application's `http.headers` and each module's `UseHttp` headers, added to responses the
 * server writes. A routed request gets its owner's headers over the application's; a response
 * keeps any header it already has. As a pre-response handler it also covers rendered failures.
 */
export class ResponseHeaders {
  readonly #matched = new WeakMap<object, Entries>();

  private constructor(
    private readonly app: Entries,
    private readonly modules: ReadonlyMap<ModuleClass, Entries>,
  ) {}

  /** Nothing to add when neither the application nor any module configures headers. */
  static make(app: unknown, uses: readonly HttpUse[]): ResponseHeaders | undefined {
    const appEntries = app === undefined ? new Map() : entriesOf(app, "http.headers");
    const modules = moduleEntries(uses, appEntries);
    return appEntries.size === 0 && modules.size === 0
      ? undefined
      : new ResponseHeaders(appEntries, modules);
  }

  match(request: HttpServerRequest.HttpServerRequest, owner: ModuleClass | undefined) {
    const entries = owner && this.modules.get(owner);
    if (entries) {
      this.#matched.set(request.source, entries);
    }
  }

  readonly add: HttpEffect.PreResponseHandler = (request, response) => {
    const entries = this.#matched.get(request.source) ?? this.app;
    let missing: Record<string, string> | undefined;
    for (const [name, value] of entries) {
      if (!(name in response.headers)) {
        (missing ??= {})[name] = value;
      }
    }
    return Effect.succeed(missing ? HttpServerResponse.setHeaders(response, missing) : response);
  };
}
