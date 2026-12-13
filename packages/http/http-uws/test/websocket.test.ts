import { Effect, Fiber, Scheduler } from "effect";
import { describe, expect, it, vi } from "vitest";
import { WebSocketConnection } from "../src/server/websocket.js";

describe("WebSocket frame ownership", () => {
  it("retains borrowed binary and text frames across batched and repeated reads", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const connection = new WebSocketConnection(() => {});
          const reader = yield* connection.socket.reader;
          const text = new TextEncoder().encode("h\u00e9llo");
          const binary = new Uint8Array([0, 1, 255]);
          connection.message(text.buffer, false);
          connection.message(binary.buffer, true);
          text.fill(0);
          binary.fill(0);
          const first = yield* reader.pull;
          expect(first).toEqual(["h\u00e9llo", new Uint8Array([0, 1, 255])]);
          connection.message(new TextEncoder().encode("next").buffer, false);
          expect(yield* reader.pull).toEqual(["next"]);
          expect(first).toEqual(["h\u00e9llo", new Uint8Array([0, 1, 255])]);
        }),
      ),
    );
  });

  it("writes successful frames synchronously and waits for backpressured frames to drain", async () => {
    const send = vi.fn<Parameters<WebSocketConnection["open"]>[0]["send"]>();
    let buffered = 1;
    const connection = new WebSocketConnection(() => {});
    connection.open({ send, end: () => {}, getBufferedAmount: () => buffered });
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const writer = yield* connection.socket.writer;
          send.mockReturnValueOnce(1).mockReturnValueOnce(0);
          const text = writer.write("hello");
          expect(send).not.toHaveBeenCalled();
          Effect.runSync(text);
          expect(send).toHaveBeenLastCalledWith("hello", false);
          const bytes = new Uint8Array([0, 1, 255]);
          const pending = yield* Effect.forkChild(writer.write(bytes), {
            startImmediately: true,
          });
          expect(send).toHaveBeenLastCalledWith(bytes, true);
          connection.drain();
          expect(pending.pollUnsafe()).toBeUndefined();
          buffered = 0;
          connection.drain();
          yield* Fiber.join(pending);
        }),
      ),
    );
  });

  it("preserves native send errors and rejects dropped frames", async () => {
    const failure = new Error("send failed");
    const send = vi.fn<Parameters<WebSocketConnection["open"]>[0]["send"]>();
    let buffered = 1;
    const connection = new WebSocketConnection(() => {});
    connection.open({ send, end: () => {}, getBufferedAmount: () => buffered });
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const writer = yield* connection.socket.writer;
          send.mockImplementationOnce(() => {
            throw failure;
          });
          const thrown = yield* Effect.flip(writer.write("throw"));
          expect(thrown).toMatchObject({
            reason: { _tag: "SocketWriteError", cause: failure },
          });
          send.mockReturnValueOnce(2);
          const dropped = yield* Effect.flip(writer.write("drop"));
          expect(dropped.reason._tag).toBe("SocketWriteError");
          send.mockReturnValueOnce(0);
          const pending = yield* Effect.forkChild(writer.write("interrupt"), {
            startImmediately: true,
          });
          yield* Fiber.interrupt(pending);
          buffered = 0;
          connection.drain();
          expect(pending.pollUnsafe()).toMatchObject({ _tag: "Failure" });
        }),
      ),
    );
  });

  it("does not miss a drain when the fiber yields after sending a backpressured frame", async () => {
    let buffered = 1;
    const connection = new WebSocketConnection(() => {});
    connection.open({
      send: () => {
        queueMicrotask(() => {
          buffered = 0;
          connection.drain();
        });
        return 0;
      },
      end: () => {},
      getBufferedAmount: () => buffered,
    });
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const writer = yield* connection.socket.writer;
          yield* writer
            .write("hello")
            .pipe(
              Effect.provideService(Scheduler.MaxOpsBeforeYield, 1),
              Effect.timeout("1 second"),
            );
        }),
      ),
    );
    expect(buffered).toBe(0);
  });
});
