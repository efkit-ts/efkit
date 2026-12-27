import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Effect from "effect/Effect";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as HttpServerError from "effect/http/HttpServerError";
import * as Schema from "effect/Schema";

interface NativeInput {
  onData(callback: (buffer: ArrayBuffer, last: boolean) => void): unknown;
  pause(): unknown;
  resume(): unknown;
}

class BodyReadFailure {
  readonly _tag = "BodyReadFailure";
  constructor(readonly cause: Error) {}
}

type Resume = (effect: Effect.Effect<Uint8Array, BodyReadFailure>) => void;
class BodyTooLarge extends Schema.TaggedError<BodyTooLarge>()("BodyTooLarge", {
  message: Schema.String,
}) {}

export class RequestBody {
  #chunks: Uint8Array[] = [];
  #size = 0;
  #done = false;
  #active = true;
  #paused = false;
  #buffering = false;
  #limit: number | undefined;
  #error: BodyReadFailure | undefined;
  #resume: Resume | undefined;
  #stream: ReadableStream<Uint8Array> | undefined;
  #input: ReadableStreamDefaultController<Uint8Array> | undefined;
  #cached: Effect.Effect<Uint8Array, BodyReadFailure> | undefined;

  constructor(private readonly response: NativeInput) {
    response.onData((chunk, last) => this.#receive(chunk, last));
  }

  bytes(request: HttpServerRequest.HttpServerRequest) {
    const bytes =
      this.#cached ??
      Effect.suspend(
        () =>
          this.#cached ??
          Effect.flatMap(
            Effect.cached(
              Effect.withFiber((fiber) => {
                const limit = fiber.getRef(HttpIncomingMessage.MaxBodySize);
                return this.#read(limit === undefined ? undefined : Number(limit));
              }),
            ),
            (read) => (this.#cached ??= read),
          ),
      );
    return Effect.mapError(
      bytes,
      ({ cause }) =>
        new HttpServerError.HttpServerError({
          reason: new HttpServerError.RequestParseError({
            request,
            ...(cause instanceof BodyTooLarge ? { reason: "BodyTooLarge" } : {}),
            cause,
          }),
        }),
    );
  }

  get stream(): ReadableStream<Uint8Array> {
    this.#stream ??= new ReadableStream<Uint8Array>(
      {
        start: (input) => {
          if (this.#buffering) {
            input.error(new TypeError("Request body is already being read"));
            return;
          }
          this.#input = input;
          if (this.#error) {
            input.error(this.#error.cause);
            return;
          }
          for (const chunk of this.#chunks) {
            input.enqueue(chunk);
          }
          this.#chunks = [];
          if (this.#done) {
            input.close();
          }
        },
        pull: () => this.#resumeNative(),
        cancel: () => {
          this.#done = true;
          this.#chunks = [];
          this.#resumeNative();
        },
      },
      new ByteLengthQueuingStrategy({ highWaterMark: 64 * 1024 }),
    );
    return this.#stream;
  }

  close(error?: Error): void {
    this.#active = false;
    if (this.#done) {
      return;
    }
    if (error) {
      this.#fail(error);
    } else {
      this.#complete();
    }
  }

  #receive(buffer: ArrayBuffer, last: boolean): void {
    if (this.#done) {
      return;
    }
    if (buffer.byteLength > 0) {
      const chunk = new Uint8Array(buffer.slice(0));
      this.#size += chunk.byteLength;
      if (this.#input) {
        this.#input.enqueue(chunk);
      } else {
        this.#chunks.push(chunk);
      }
      if (this.#buffering && this.#limit !== undefined && this.#size > this.#limit) {
        this.#fail(new BodyTooLarge({ message: "Request body exceeds MaxBodySize" }));
        return;
      }
    }
    if (last) {
      this.#complete();
    } else if (
      !this.#buffering &&
      !this.#paused &&
      (this.#input ? (this.#input.desiredSize ?? 0) <= 0 : this.#size >= 64 * 1024)
    ) {
      this.#paused = true;
      this.response.pause();
    }
  }

  #read(limit: number | undefined): Effect.Effect<Uint8Array, BodyReadFailure> {
    return Effect.callback((resume) => {
      if (this.#stream) {
        return resume(
          Effect.fail(
            new BodyReadFailure(new TypeError("Request body stream has already been acquired")),
          ),
        );
      }
      if (this.#error) {
        return resume(Effect.fail(this.#error));
      }
      this.#buffering = true;
      this.#limit = limit;
      if (limit !== undefined && this.#size > limit) {
        const error = new BodyTooLarge({ message: "Request body exceeds MaxBodySize" });
        return resume(Effect.fail(this.#fail(error)));
      }
      if (this.#done) {
        return resume(Effect.succeed(this.#take()));
      }
      this.#resume = resume;
      this.#resumeNative();
      return Effect.sync(() => {
        if (this.#resume === resume) {
          this.#resume = undefined;
          this.#buffering = false;
        }
      });
    });
  }

  #take(): Uint8Array {
    const chunks = this.#chunks;
    this.#chunks = [];
    if (chunks.length === 1) {
      return chunks[0]!;
    }
    const bytes = new Uint8Array(this.#size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }

  #complete(): void {
    this.#done = true;
    this.#resumeNative();
    this.#input?.close();
    const resume = this.#resume;
    this.#resume = undefined;
    resume?.(Effect.succeed(this.#take()));
  }

  #fail(error: Error): BodyReadFailure {
    const failure = new BodyReadFailure(error);
    this.#done = true;
    this.#error = failure;
    this.#chunks = [];
    this.#resumeNative();
    this.#input?.error(error);
    const resume = this.#resume;
    this.#resume = undefined;
    resume?.(Effect.fail(failure));
    return failure;
  }

  #resumeNative(): void {
    if (this.#active && this.#paused) {
      this.#paused = false;
      this.response.resume();
    }
  }
}
