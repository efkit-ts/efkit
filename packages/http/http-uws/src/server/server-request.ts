import type * as Headers from "effect/http/Headers";
import * as Effect from "effect/Effect";
import * as Cookies from "effect/http/Cookies";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as HttpServerError from "effect/http/HttpServerError";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as UrlParams from "effect/http/UrlParams";
import * as Inspectable from "effect/Inspectable";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import type { RequestBody } from "./request-body.js";

type Request = HttpServerRequest.HttpServerRequest;
type Overrides = Parameters<Request["modify"]>[0];
interface Snapshot {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers.Headers;
  source?: HttpClientRequest.HttpClientRequest;
}
const decoder = new TextDecoder();
const formDecoder = new TextDecoder("utf-8", { ignoreBOM: true });

function source(snapshot: Snapshot, body: RequestBody): HttpClientRequest.HttpClientRequest {
  snapshot.source ??= HttpClientRequest.makeWith(
    snapshot.method,
    snapshot.url,
    UrlParams.empty,
    Option.none(),
    snapshot.headers,
    HttpBody.stream(
      Stream.fromReadableStream({
        evaluate: () => body.stream,
        onError: (cause) => cause,
      }),
    ),
  );
  return snapshot.source;
}

export class ServerRequest extends Inspectable.Class implements Request {
  readonly [HttpIncomingMessage.TypeId] = HttpIncomingMessage.TypeId;
  readonly [HttpServerRequest.TypeId] = HttpServerRequest.TypeId;
  #streamView?: Request;
  #cookies?: Request["cookies"];

  private constructor(
    private readonly snapshot: Snapshot,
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
    snapshot: Snapshot,
    body: RequestBody,
    upgrade: Request["upgradeWith"],
    address: string,
    protocol: "http" | "https",
  ): Request {
    // Origin-form targets are already the exact server URL, not absolute client URLs.
    const other = snapshot.url.startsWith("/")
      ? undefined
      : HttpServerRequest.fromClientRequest(source(snapshot, body));
    return new ServerRequest(
      snapshot,
      body,
      upgrade,
      other?.originalUrl ?? snapshot.url,
      other?.url ?? snapshot.url,
      snapshot.headers,
      Option.some(address),
      undefined,
      protocol,
    );
  }

  modify(options: Overrides): Request {
    return new ServerRequest(
      this.snapshot,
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
    return this.snapshot.method;
  }

  get source() {
    return source(this.snapshot, this.body);
  }

  get peerAddress() {
    return this.peerOverride ?? this.remoteAddress;
  }

  get cookies() {
    this.#cookies ??= Cookies.parseHeader(this.headers.cookie ?? "");
    return this.#cookies;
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
    this.#streamView ??= HttpServerRequest.fromClientRequest(this.source).modify({
      url: this.url,
      headers: this.headers,
      remoteAddress: this.remoteAddress,
      peerAddress: this.peerAddress,
      protocol: this.protocol,
    });
    return this.#streamView;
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
