import { Deferred, Effect, Option, Stream } from "effect";
import { Headers, HttpBody, HttpClientRequest, HttpServerError, UrlParams } from "effect/http";
import { WebSocketConnection } from "./websocket.js";
import { RequestBody } from "./request-body.js";
import { responseHead } from "./response-head.js";
import { ServerRequest } from "./server-request.js";
import type { HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpRequest, HttpResponse, us_socket_context_t } from "uWebSockets.js";

const decoder = new TextDecoder();

export class Exchange {
  readonly request: HttpServerRequest.HttpServerRequest;
  closed = false;
  started = false;
  #aborted = false;
  #controller: AbortController | undefined;
  readonly #body: RequestBody;
  #onAbort: (() => void) | undefined;
  #written = 0;
  #websocket: WebSocketConnection | undefined;

  get upgraded(): boolean {
    return this.#websocket !== undefined;
  }

  get aborted(): boolean {
    return this.#aborted;
  }

  get signal(): AbortSignal {
    if (!this.#controller) {
      this.#controller = new AbortController();
      if (this.#aborted) {
        this.#controller.abort();
      }
    }
    return this.#controller.signal;
  }

  failWebSocket(): void {
    this.#websocket?.close(1011);
  }

  constructor(
    private readonly response: HttpResponse,
    request: HttpRequest,
    protocol: "http" | "https",
    context?: us_socket_context_t,
  ) {
    this.#body = new RequestBody(response);
    response.onAborted(() => {
      this.closed = true;
      this.#abort();
      this.#body.close(new Error("Client aborted request"));
      this.#onAbort?.();
    });
    const body = Stream.fromReadableStream({
      evaluate: () => this.#body.stream,
      onError: (cause) => cause,
    });
    const headers: Record<string, string> = Object.create(null);
    request.forEach((key, value) => {
      headers[key.toLowerCase()] = value;
    });
    const query = request.getQuery();
    const url = request.getUrl() + (query ? `?${query}` : "");
    const source = HttpClientRequest.makeWith(
      request.getMethod().toUpperCase(),
      url,
      UrlParams.empty,
      Option.none(),
      Headers.fromRecordUnsafe(headers),
      HttpBody.stream(body),
    );
    const key = context ? request.getHeader("sec-websocket-key") : "";
    const version = context ? request.getHeader("sec-websocket-version") : "";
    const upgrade: HttpServerRequest.HttpServerRequest["upgradeWith"] = (options) =>
      Effect.suspend(() => {
        if (
          !context ||
          !/^[A-Za-z0-9+/]{21}[AQgw]==$/.test(key) ||
          version !== "13" ||
          this.closed ||
          (options.headers !== undefined &&
            Object.keys(Headers.fromInput(options.headers)).length > 0)
        ) {
          return Effect.fail(
            new HttpServerError.HttpServerError({
              reason: new HttpServerError.RequestParseError({
                request: this.request,
                description: "Invalid or unsupported WebSocket upgrade",
              }),
            }),
          );
        }
        const connection = new WebSocketConnection(() => {
          this.#abort();
          this.#onAbort?.();
        });
        this.#websocket = connection;
        this.closed = true;
        response.cork(() => response.upgrade({ connection }, key, "", "", context));
        return Effect.succeed(connection.socket);
      });
    this.request = ServerRequest.from(
      source,
      this.#body,
      upgrade,
      decoder.decode(response.getRemoteAddressAsText()),
      protocol,
    );
  }

  onAbort(f: () => void): void {
    this.#onAbort = f;
    if (this.#aborted) {
      f();
    }
  }

  #abort(): void {
    this.#aborted = true;
    this.#controller?.abort();
  }

  writeBufferedHead(response: HttpServerResponse.HttpServerResponse): number | undefined {
    const head = responseHead(response);
    this.started = true;
    this.response.cork(() => {
      this.response.writeStatus(`${head.status} ${head.statusText}`);
      for (const [name, value] of head.headers) {
        this.response.writeHeader(name, value);
      }
      for (const cookie of head.cookies) {
        this.response.writeHeader("set-cookie", cookie);
      }
    });
    return head.total;
  }

  writeHead(response: Response): number | undefined {
    const length = response.headers.get("content-length");
    const total = length === null ? undefined : Number(length);
    if (length !== null && (!/^\d+$/.test(length) || !Number.isSafeInteger(total))) {
      throw new Error(`Invalid response content-length: ${length}`);
    }
    this.started = true;
    this.response.cork(() => {
      this.response.writeStatus(`${response.status} ${response.statusText}`);
      response.headers.forEach((value, key) => {
        if (key !== "content-length" && key !== "transfer-encoding" && key !== "set-cookie") {
          this.response.writeHeader(key, value);
        }
      });
      for (const cookie of response.headers.getSetCookie()) {
        this.response.writeHeader("set-cookie", cookie);
      }
    });
    return total;
  }

  write(chunk: Uint8Array, total: number | undefined): Effect.Effect<void, Error> {
    return Effect.suspend(() => {
      const start = this.#written;
      this.#written += chunk.byteLength;
      if (total !== undefined && this.#written > total) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return Effect.fail(new Error("Response body exceeds its content-length"));
      }
      if (this.closed) {
        return Effect.interrupt;
      }
      if (chunk.byteLength === 0) {
        return Effect.void;
      }
      const attempt = (offset: number): boolean => {
        let ready = false;
        this.response.cork(() => {
          if (total === undefined) {
            ready = this.response.write(chunk);
          } else {
            const remaining = offset === start ? chunk : chunk.subarray(offset - start);
            const [ok, done] = this.response.tryEnd(remaining, total);
            this.closed = done;
            ready = ok || done;
          }
        });
        return ready;
      };
      if (attempt(start)) {
        return Effect.void;
      }
      const written = Deferred.makeUnsafe<void>();
      let waiting = true;
      // Register before yielding to the runtime so a writable notification cannot be missed.
      this.response.onWritable((offset) => {
        if (!waiting || this.closed) {
          return true;
        }
        const ready = total === undefined || attempt(offset);
        if (ready) {
          waiting = false;
          Deferred.doneUnsafe(written, Effect.void);
        }
        return ready;
      });
      return Deferred.await(written).pipe(
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            waiting = false;
          }),
        ),
      );
    });
  }

  end(total?: number, withoutBody = false): void {
    if (this.closed) {
      return;
    }
    if (!withoutBody && total !== undefined && this.#written !== total) {
      throw new Error("Response body is shorter than its content-length");
    }
    this.response.cork(() => {
      if (withoutBody || total === 0) {
        if (total === undefined) {
          this.response.endWithoutBody();
        } else {
          this.response.endWithoutBody(total);
        }
      } else {
        this.response.end();
      }
    });
    this.closed = true;
  }

  finish(): void {
    this.#body.close();
    if (!this.closed) {
      this.closed = true;
      this.response.close();
    }
    this.#websocket?.close();
    this.#onAbort = undefined;
  }
}
