import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Effect from "effect/Effect";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as HttpServerError from "effect/http/HttpServerError";

const decoder = new TextDecoder();

class BodyTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`Request body exceeds ${maxBytes} bytes`);
  }
}

interface State {
  promise?: Promise<ArrayBuffer>;
  maxBytes: number | undefined;
  readEffect?: Effect.Effect<ArrayBuffer, HttpServerError.HttpServerError>;
}

const stateKey = Symbol("efkit/http/web-body-state");

async function readLimited(
  source: Request,
  maxBytes: number | undefined,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const header = source.headers.get("content-length");
  const contentLength = header !== null && /^\d+$/.test(header) ? Number(header) : undefined;
  if (maxBytes !== undefined && contentLength !== undefined && contentLength > maxBytes) {
    throw new BodyTooLargeError(maxBytes);
  }
  if (source.body === null) {
    return new ArrayBuffer(0);
  }
  if (maxBytes === undefined) {
    return source.arrayBuffer();
  }
  const limit = contentLength ?? maxBytes;
  const reader = source.body.getReader();
  const cancel = () => {
    reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      bytes += value.byteLength;
      if (bytes > limit) {
        cancel();
        throw bytes > maxBytes
          ? new BodyTooLargeError(maxBytes)
          : new Error(`Request body is longer than its content-length of ${contentLength}`);
      }
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  const buffer = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer.buffer;
}

function requestError(
  request: HttpServerRequest.HttpServerRequest,
  cause: unknown,
): HttpServerError.HttpServerError {
  if (cause instanceof HttpServerError.HttpServerError) {
    return cause;
  }
  return new HttpServerError.HttpServerError({
    reason: new HttpServerError.RequestParseError({
      request,
      cause,
      ...(cause instanceof BodyTooLargeError ? { reason: "BodyTooLarge" as const } : {}),
    }),
  });
}

function stateFor(request: HttpServerRequest.HttpServerRequest): State {
  const holder = request as unknown as Record<symbol, unknown>;
  let state = holder[stateKey] as State | undefined;
  if (state === undefined) {
    state = { maxBytes: undefined };
    holder[stateKey] = state;
  }
  return state;
}

function bytesEffect(
  request: HttpServerRequest.HttpServerRequest,
  state: State,
  source: Request,
): Effect.Effect<ArrayBuffer, HttpServerError.HttpServerError> {
  if (state.readEffect !== undefined) {
    return state.readEffect;
  }
  const effect = Effect.withFiber((fiber) => {
    const max = fiber.getRef(HttpIncomingMessage.MaxBodySize);
    const maxBytes = max === undefined ? undefined : Number(max);
    return Effect.tryPromise({
      try: (signal) => {
        state.maxBytes ??= maxBytes;
        return (state.promise ??= readLimited(source, state.maxBytes, signal));
      },
      catch: (cause) => requestError(request, cause),
    });
  });
  state.readEffect = effect;
  return effect;
}

function json(request: HttpServerRequest.HttpServerRequest): Effect.Effect<unknown, unknown> {
  const source = request.source as Request;
  const state = stateFor(request);
  const bytes = bytesEffect(request, state, source);
  if ("arrayBufferEffect" in request) {
    (request as { arrayBufferEffect?: unknown }).arrayBufferEffect = bytes;
  }
  return Effect.withFiber((fiber) => {
    const max = fiber.getRef(HttpIncomingMessage.MaxBodySize);
    const maxBytes = max === undefined ? undefined : Number(max);
    return Effect.tryPromise({
      try: async (signal) => {
        state.maxBytes ??= maxBytes;
        const buffer = await (state.promise ??= readLimited(source, state.maxBytes, signal));
        return JSON.parse(decoder.decode(buffer));
      },
      catch: (cause) => requestError(request, cause),
    });
  });
}

/** Reads Web Request bodies without the platform request's cached wrapper. */
export const webBody = {
  supports(request: HttpServerRequest.HttpServerRequest): boolean {
    if (!(request.source instanceof globalThis.Request)) {
      return false;
    }
    const descriptor = Object.getOwnPropertyDescriptor(request, "arrayBufferEffect");
    return descriptor?.writable === true && descriptor.value === undefined;
  },
  json,
} as const;
