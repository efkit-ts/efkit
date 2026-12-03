import { ByteSize, Cause, Effect, Exit } from "effect";
import { HttpIncomingMessage, HttpServerRequest } from "effect/http";
import { describe, expect, it, vi } from "vitest";
import { RequestBody } from "../src/server/request-body.js";

function fixture() {
  let deliver!: (buffer: ArrayBuffer, last: boolean) => void;
  const pause = vi.fn();
  const resume = vi.fn();
  const body = new RequestBody({
    onData(callback) {
      deliver = callback;
    },
    pause,
    resume,
  });
  const request = HttpServerRequest.fromWeb(new Request("http://localhost/body"));
  return {
    body,
    request,
    deliver: (bytes: Uint8Array<ArrayBuffer>, last: boolean) => deliver(bytes.buffer, last),
    pause,
    resume,
  };
}

describe("native request body ownership", () => {
  it("retains borrowed buffers and shares a completed buffered read without stream conversion", async () => {
    const { body, request, deliver } = fixture();
    const first = new Uint8Array([0, 1, 255]);
    const second = new Uint8Array([2, 3]);
    deliver(first, false);
    first.fill(9);
    deliver(second, true);
    second.fill(9);
    const value = await Effect.runPromise(body.bytes(request));
    expect(value).toEqual(new Uint8Array([0, 1, 255, 2, 3]));
    expect(await Effect.runPromise(body.bytes(request))).toBe(value);
    body.close();
  });

  it.each([false, true])(
    "enforces byte limits for already-buffered=%s bodies",
    async (buffered) => {
      const { body, request, deliver } = fixture();
      const read = body
        .bytes(request)
        .pipe(Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(3)));
      if (buffered) {
        deliver(new Uint8Array([1, 2, 3, 4]), true);
      }
      const pending = Effect.runPromise(read);
      if (!buffered) {
        deliver(new Uint8Array([1, 2]), false);
        deliver(new Uint8Array([3, 4]), true);
      }
      await expect(pending).rejects.toMatchObject({
        reason: {
          _tag: "RequestParseError",
          reason: "BodyTooLarge",
          cause: { message: "Request body exceeds MaxBodySize" },
        },
      });
      body.close();
    },
  );

  it("shares one pending byte read and keeps it alive when one reader is interrupted", async () => {
    const { body, request, deliver } = fixture();
    const first = body.bytes(request);
    const second = body.bytes(request);
    const controller = new AbortController();
    const interrupted = Effect.runPromiseExit(first, { signal: controller.signal });
    const remaining = Effect.runPromise(second);
    controller.abort();
    const exit = await interrupted;
    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    deliver(new Uint8Array([42]), true);
    const bytes = await remaining;
    expect([...bytes]).toEqual([42]);
    expect(await Effect.runPromise(first)).toBe(bytes);
  });

  it("pauses unread input, transfers queued frames to streaming and resumes on consumption", async () => {
    const { body, deliver, pause, resume } = fixture();
    const first = new Uint8Array(64 * 1024).fill(7);
    deliver(first, false);
    expect(pause).toHaveBeenCalledOnce();
    const reader = body.stream.getReader();
    expect((await reader.read()).value).toEqual(first);
    await Promise.resolve();
    expect(resume).toHaveBeenCalledOnce();
    const pending = reader.read();
    const last = new Uint8Array([8, 9]);
    deliver(last, true);
    last.fill(0);
    expect((await pending).value).toEqual(new Uint8Array([8, 9]));
    expect((await reader.read()).done).toBe(true);
    reader.releaseLock();
    body.close();
  });

  it("rejects a buffered read after streaming starts instead of hanging or replaying bytes", async () => {
    const { body, request, deliver } = fixture();
    const reader = body.stream.getReader();
    deliver(new Uint8Array([1]), true);
    expect((await reader.read()).value).toEqual(new Uint8Array([1]));
    await expect(Effect.runPromise(body.bytes(request))).rejects.toMatchObject({
      reason: { _tag: "RequestParseError" },
    });
    reader.releaseLock();
    body.close();
  });

  it("fails a pending read on abort without touching the disconnected native response", async () => {
    const { body, request, deliver, resume } = fixture();
    const pending = Effect.runPromise(body.bytes(request));
    deliver(new Uint8Array([1, 2]), false);
    const failure = new Error("client disconnected");
    body.close(failure);
    await expect(pending).rejects.toMatchObject({
      reason: { _tag: "RequestParseError", cause: failure },
    });
    deliver(new Uint8Array([3]), true);
    expect(resume).not.toHaveBeenCalled();
  });
});
