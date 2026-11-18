import { Effect, Option } from "effect";
import {
  Headers,
  HttpBody,
  HttpClientRequest,
  HttpServerError,
  HttpServerRequest,
  UrlParams,
} from "effect/http";
import { WebSocketConnection } from "./websocket.js";
import type { HttpRequest, HttpResponse, us_socket_context_t } from "uWebSockets.js";

export class Exchange {
  readonly request: HttpServerRequest.HttpServerRequest;
  readonly controller = new AbortController();
  closed = false;
  started = false;
  #inputClosed = false;
  #paused = false;
  #input: ReadableStreamDefaultController<Uint8Array> | undefined;
  #onAbort: (() => void) | undefined;
  #written = 0;
  #websocket: WebSocketConnection | undefined;

  get upgraded(): boolean {
    return this.#websocket !== undefined;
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
    response.onAborted(() => {
      this.closed = true;
      this.controller.abort();
      this.#closeInput(new Error("Client aborted request"));
      this.#onAbort?.();
    });
    const body = new ReadableStream<Uint8Array>(
      {
        start: (controller) => {
          this.#input = controller;
          response.onData((chunk, last) => {
            if (this.#inputClosed) {
              return;
            }
            if (chunk.byteLength > 0) {
              controller.enqueue(new Uint8Array(chunk.slice(0)));
            }
            if (last) {
              this.#closeInput();
              this.#resume();
            } else if ((controller.desiredSize ?? 0) <= 0 && !this.#paused) {
              this.#paused = true;
              response.pause();
            }
          });
        },
        pull: () => {
          if (!this.#inputClosed) {
            this.#resume();
          }
        },
        cancel: () => {
          this.#inputClosed = true;
          this.#resume();
        },
      },
      new ByteLengthQueuingStrategy({ highWaterMark: 64 * 1024 }),
    );
    const headers: Record<string, string> = Object.create(null);
    request.forEach((key, value) => {
      headers[key] = value;
    });
    const query = request.getQuery();
    const url = request.getUrl() + (query ? `?${query}` : "");
    const original = HttpServerRequest.fromClientRequest(
      HttpClientRequest.makeWith(
        request.getMethod().toUpperCase(),
        url,
        UrlParams.empty,
        Option.none(),
        Headers.fromInput(headers),
        HttpBody.raw(body),
      ),
    ).modify({
      remoteAddress: Option.some(new TextDecoder().decode(response.getRemoteAddressAsText())),
      protocol,
    });
    const key = request.getHeader("sec-websocket-key");
    const version = request.getHeader("sec-websocket-version");
    const wrap = (
      source: HttpServerRequest.HttpServerRequest,
    ): HttpServerRequest.HttpServerRequest =>
      new Proxy(source, {
        get: (target, property) => {
          if (property === "modify") {
            return (options: Parameters<typeof target.modify>[0]) => wrap(target.modify(options));
          }
          if (property === "upgrade") {
            return upgrade({});
          }
          if (property === "upgradeWith") {
            return upgrade;
          }
          return Reflect.get(target, property, target);
        },
      });
    const upgrade = (options: { readonly headers?: Headers.Input }) =>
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
          this.controller.abort();
          this.#onAbort?.();
        });
        this.#websocket = connection;
        this.closed = true;
        response.cork(() => response.upgrade({ connection }, key, "", "", context));
        return Effect.succeed(connection.socket);
      });
    this.request = wrap(original);
  }

  onAbort(f: () => void): void {
    this.#onAbort = f;
    if (this.controller.signal.aborted) {
      f();
    }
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
      return Effect.callback<void>((resume) => {
        let waiting = true;
        const attempt = (offset: number): boolean => {
          let ready = false;
          this.response.cork(() => {
            if (total === undefined) {
              ready = this.response.write(chunk);
            } else {
              const [ok, done] = this.response.tryEnd(chunk.subarray(offset - start), total);
              this.closed = done;
              ready = ok || done;
            }
          });
          return ready;
        };
        if (attempt(start)) {
          waiting = false;
          resume(Effect.void);
        } else {
          this.response.onWritable((offset) => {
            if (!waiting || this.closed) {
              return true;
            }
            const ready = total === undefined || attempt(offset);
            if (ready) {
              waiting = false;
              resume(Effect.void);
            }
            return ready;
          });
        }
        return Effect.sync(() => {
          waiting = false;
        });
      });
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
    this.#closeInput();
    if (!this.closed) {
      this.response.close();
    }
    this.#websocket?.close();
    this.#onAbort = undefined;
  }

  #closeInput(error?: Error): void {
    if (this.#inputClosed) {
      return;
    }
    this.#inputClosed = true;
    if (error) {
      this.#input?.error(error);
    } else {
      this.#input?.close();
    }
  }

  #resume(): void {
    if (this.closed || !this.#paused) {
      return;
    }
    this.#paused = false;
    this.response.resume();
  }
}
