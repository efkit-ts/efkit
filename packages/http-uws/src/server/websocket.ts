import { Effect } from "effect";
import * as Socket from "effect/socket/Socket";
import type { NonEmptyReadonlyArray } from "effect/Array";
import type { WebSocket } from "uWebSockets.js";

type Frame = string | Uint8Array;
type ReadResume = (effect: Effect.Effect<NonEmptyReadonlyArray<Frame>, Socket.SocketError>) => void;
type WriteResume = (effect: Effect.Effect<void, Socket.SocketError>) => void;

export class WebSocketConnection {
  #native: WebSocket<{ connection: WebSocketConnection }> | undefined;
  #frames: Frame[] = [];
  #bytes = 0;
  #reader: ReadResume | undefined;
  readonly #writers = new Set<WriteResume>();
  #error: Socket.SocketError | undefined;
  #acquired = false;
  #closing = false;

  constructor(private readonly onDisconnect: () => void) {}

  readonly socket = Socket.make({
    reader: Effect.gen({ self: this }, function* () {
      if (this.#acquired) {
        return yield* Effect.fail(
          new Socket.SocketError({
            reason: new Socket.SocketReadError({
              cause: new Error("Socket reader already acquired"),
            }),
          }),
        );
      }
      this.#acquired = true;
      yield* Effect.addFinalizer(() => Effect.sync(() => this.close()));
      return {
        pull: Effect.callback<NonEmptyReadonlyArray<Frame>, Socket.SocketError>((resume) => {
          if (this.#reader) {
            return resume(
              Effect.fail(
                new Socket.SocketError({
                  reason: new Socket.SocketReadError({
                    cause: new Error("Concurrent socket reads"),
                  }),
                }),
              ),
            );
          }
          if (this.#frames.length > 0) {
            return resume(Effect.succeed(this.#take()));
          }
          if (this.#error) {
            return resume(Effect.fail(this.#error));
          }
          this.#reader = resume;
          return Effect.sync(() => {
            if (this.#reader === resume) {
              this.#reader = undefined;
            }
          });
        }),
        upgrade: Socket.SocketUpgradeError.unsupported,
      };
    }),
    writer: Effect.succeed({
      write: (frame) => this.#write(frame),
      writeAll: (frames) =>
        Effect.forEach(frames, (frame) => this.#write(frame), { discard: true }),
    }),
  });

  open(native: WebSocket<{ connection: WebSocketConnection }>): void {
    this.#native = native;
  }

  message(data: ArrayBuffer, binary: boolean): void {
    if (this.#error) {
      return;
    }
    const bytes = new Uint8Array(data.slice(0));
    this.#bytes += bytes.byteLength;
    if (this.#bytes > 64 * 1024) {
      this.#fail(
        new Socket.SocketError({
          reason: new Socket.SocketReadError({
            cause: new Error("WebSocket read buffer exceeded 65536 bytes"),
          }),
        }),
      );
      this.#native?.end(1009, "Read buffer exceeded");
      return;
    }
    this.#frames.push(binary ? bytes : new TextDecoder().decode(bytes));
    if (this.#reader) {
      const resume = this.#reader;
      this.#reader = undefined;
      resume(Effect.succeed(this.#take()));
    }
  }

  drain(): void {
    if (this.#native?.getBufferedAmount() !== 0) {
      return;
    }
    for (const resume of this.#writers) {
      resume(Effect.void);
    }
    this.#writers.clear();
  }

  closed(code: number, reason: ArrayBuffer): void {
    this.#native = undefined;
    this.#fail(
      new Socket.SocketError({
        reason: new Socket.SocketCloseError({
          code,
          closeReason: new TextDecoder().decode(reason),
        }),
      }),
    );
    if (!this.#closing) {
      this.onDisconnect();
    }
  }

  close(code = 1000): void {
    const native = this.#native;
    if (native) {
      this.#closing = true;
      native.end(code);
    } else if (!this.#error) {
      this.#fail(
        new Socket.SocketError({
          reason: new Socket.SocketCloseError({ code: 1006 }),
        }),
      );
    }
  }

  #take(): NonEmptyReadonlyArray<Frame> {
    const [first, ...rest] = this.#frames;
    if (first === undefined) {
      throw new Error("WebSocket frame buffer is empty");
    }
    this.#frames = [];
    this.#bytes = 0;
    return [first, ...rest];
  }

  #fail(error: Socket.SocketError): void {
    this.#error ??= error;
    if (this.#reader) {
      const resume = this.#reader;
      this.#reader = undefined;
      resume(this.#frames.length ? Effect.succeed(this.#take()) : Effect.fail(this.#error));
    }
    for (const resume of this.#writers) {
      resume(Effect.fail(this.#error));
    }
    this.#writers.clear();
  }

  #write(frame: Frame | Socket.CloseEvent): Effect.Effect<void, Socket.SocketError> {
    return Effect.callback((resume) => {
      if (this.#error) {
        return resume(Effect.fail(this.#error));
      }
      const native = this.#native;
      if (!native) {
        return resume(
          Effect.fail(
            new Socket.SocketError({
              reason: new Socket.SocketWriteError({ cause: new Error("WebSocket is not open") }),
            }),
          ),
        );
      }
      if (Socket.isCloseEvent(frame)) {
        this.#closing = true;
        native.end(frame.code, frame.reason);
        return resume(Effect.void);
      }
      let result: number;
      try {
        result = native.send(frame, typeof frame !== "string");
      } catch (cause) {
        return resume(
          Effect.fail(new Socket.SocketError({ reason: new Socket.SocketWriteError({ cause }) })),
        );
      }
      if (result === 2) {
        return resume(
          Effect.fail(
            new Socket.SocketError({
              reason: new Socket.SocketWriteError({
                cause: new Error("WebSocket backpressure limit exceeded"),
              }),
            }),
          ),
        );
      }
      if (result === 1) {
        return resume(Effect.void);
      }
      this.#writers.add(resume);
      return Effect.sync(() => {
        this.#writers.delete(resume);
      });
    });
  }
}
