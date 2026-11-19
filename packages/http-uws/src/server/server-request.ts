import { Effect, Inspectable, Option } from "effect";
import {
  Cookies,
  HttpIncomingMessage,
  HttpServerError,
  HttpServerRequest,
  UrlParams,
} from "effect/http";
import type { Headers, HttpClientRequest } from "effect/http";
import type { RequestBody } from "./request-body.js";

type Request = HttpServerRequest.HttpServerRequest;
type Overrides = Parameters<Request["modify"]>[0];
type BodyTiming = {
  measure<A, E>(
    phase: "body.read" | "body.parse",
    work: () => Effect.Effect<A, E>,
  ): Effect.Effect<A, E>;
};
const decoder = new TextDecoder();
const formDecoder = new TextDecoder("utf-8", { ignoreBOM: true });

export class ServerRequest extends Inspectable.Class implements Request {
  readonly [HttpIncomingMessage.TypeId] = HttpIncomingMessage.TypeId;
  readonly [HttpServerRequest.TypeId] = HttpServerRequest.TypeId;
  #streamView?: Request;
  #cookies?: Request["cookies"];

  private constructor(
    readonly source: HttpClientRequest.HttpClientRequest,
    private readonly body: RequestBody,
    readonly upgradeWith: Request["upgradeWith"],
    readonly originalUrl: string,
    readonly url: string,
    readonly headers: Headers.Headers,
    readonly remoteAddress: Option.Option<string>,
    private readonly peerOverride: Option.Option<string> | undefined,
    readonly protocol: "http" | "https",
  ) {
    super();
  }

  static from(
    source: HttpClientRequest.HttpClientRequest,
    body: RequestBody,
    upgrade: Request["upgradeWith"],
    address: string,
    protocol: "http" | "https",
  ): Request {
    // Origin-form targets are already the exact server URL, not absolute client URLs.
    const other = source.url.startsWith("/")
      ? undefined
      : HttpServerRequest.fromClientRequest(source);
    return new ServerRequest(
      source,
      body,
      upgrade,
      other?.originalUrl ?? source.url,
      other?.url ?? source.url,
      source.headers,
      Option.some(address),
      undefined,
      protocol,
    );
  }

  modify(options: Overrides): Request {
    return new ServerRequest(
      this.source,
      this.body,
      this.upgradeWith,
      this.originalUrl,
      options.url ?? this.url,
      options.headers ?? this.headers,
      options.remoteAddress ?? this.remoteAddress,
      options.peerAddress ?? this.peerOverride,
      options.protocol ?? this.protocol,
    );
  }

  get method() {
    return this.source.method;
  }

  get peerAddress() {
    return this.peerOverride ?? this.remoteAddress;
  }

  get cookies() {
    return (this.#cookies ??= Cookies.parseHeader(this.headers.cookie ?? ""));
  }

  get upgrade() {
    return this.upgradeWith({});
  }

  get text(): Request["text"] {
    return Effect.map(this.body.bytes(this), (bytes) => decoder.decode(bytes));
  }

  get arrayBuffer(): Request["arrayBuffer"] {
    return Effect.map(this.body.bytes(this), (bytes) => bytes.slice().buffer);
  }

  get json(): Request["json"] {
    return Effect.flatMap(this.text, (text) => this.#json(text));
  }

  get urlParamsBody(): Request["urlParamsBody"] {
    return Effect.flatMap(this.body.bytes(this), (bytes) => this.#form(bytes));
  }

  // Optional transport capability: expose the real byte/parse boundary without rereading the body.
  readBodyWithTiming(kind: "json" | "form" | "text", timing: BodyTiming) {
    return Effect.flatMap(
      timing.measure("body.read", () => this.body.bytes(this)),
      (bytes) =>
        timing.measure(
          "body.parse",
          (): Effect.Effect<unknown, HttpServerError.HttpServerError> => {
            if (kind === "form") {
              return Effect.map(this.#form(bytes), UrlParams.toReadonlyRecord);
            }
            const text = decoder.decode(bytes);
            return kind === "text" ? Effect.succeed(text) : this.#json(text);
          },
        ),
    );
  }

  #json(text: string): Request["json"] {
    return Effect.try({
      try: () => (text === "" ? null : JSON.parse(text)),
      catch: (cause) => this.#parseError(cause),
    });
  }

  #form(bytes: Uint8Array): Request["urlParamsBody"] {
    return Effect.try({
      try: () =>
        UrlParams.fromInput(new URLSearchParams(formDecoder.decode(bytes).replace(/^\?/, "%3F"))),
      catch: (cause) => this.#parseError(cause),
    });
  }

  #parseError(cause: unknown) {
    return new HttpServerError.HttpServerError({
      reason: new HttpServerError.RequestParseError({ request: this, cause }),
    });
  }

  // Effect owns streaming and multipart decoding (including per-view persisted-file caching).
  get #streaming() {
    return (this.#streamView ??= HttpServerRequest.fromClientRequest(this.source).modify({
      url: this.url,
      headers: this.headers,
      remoteAddress: this.remoteAddress,
      peerAddress: this.peerAddress,
      protocol: this.protocol,
    }));
  }

  get stream() {
    return this.#streaming.stream;
  }

  get multipartStream() {
    return this.#streaming.multipartStream;
  }

  get multipart() {
    return this.#streaming.multipart;
  }

  toJSON() {
    return HttpIncomingMessage.inspect(this, {
      _id: "HttpServerRequest",
      method: this.method,
      url: UrlParams.redactUrl(this.originalUrl),
    });
  }
}
