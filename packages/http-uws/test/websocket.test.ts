import { Effect } from "effect";
import { describe, expect, it } from "vitest";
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
});
