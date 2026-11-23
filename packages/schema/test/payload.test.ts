import { Effect, Schema } from "effect";
import { HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { HttpResponseSerializationMiddleware } from "../src/events/http/response-serialization-middleware.js";
import { MessagingPayloadMiddleware } from "../src/events/messaging/payload-middleware.js";
import { WsPayloadMiddleware } from "../src/events/ws/payload-middleware.js";

const run = (effect: unknown) => Effect.runPromise(effect as never);
const runExit = (effect: unknown) => Effect.runPromiseExit(effect as never);

const Model = Schema.Struct({ name: Schema.String });

function fakeContext(message: unknown) {
  return { message, payload: undefined, result: undefined } as {
    message: unknown;
    payload: unknown;
    result: unknown;
  };
}

describe("@effex/schema transport payload middleware", () => {
  it("ws: parses the decoded message into context.payload", async () => {
    const context = fakeContext({ eventName: "greet", name: "Ada" });
    await run(WsPayloadMiddleware.prototype.validate(context as never, { model: Model }));
    expect(context.payload).toEqual({ name: "Ada" });
  });

  it("ws: fails on invalid messages so the handler is skipped", async () => {
    const context = fakeContext({ eventName: "greet", name: 42 });
    const exit = await runExit(
      WsPayloadMiddleware.prototype.validate(context as never, { model: Model }),
    );
    expect(exit._tag).toBe("Failure");
    expect(context.payload).toBeUndefined();
  });

  it("messaging: parses the decoded message into context.payload", async () => {
    const context = fakeContext({ eventName: "job.run", name: "Ada" });
    await run(MessagingPayloadMiddleware.prototype.validate(context as never, { model: Model }));
    expect(context.payload).toEqual({ name: "Ada" });
  });

  it("http: serializes plain results with the declared status and model", async () => {
    const context = fakeContext(undefined);
    context.result = { name: "Ada" };
    await run(
      HttpResponseSerializationMiddleware.prototype.serialize(context as never, {
        status: 201,
        model: Model,
      }),
    );
    expect(HttpServerResponse.isHttpServerResponse(context.result)).toBe(true);
  });

  it("http: passes native responses through untouched", async () => {
    const context = fakeContext(undefined);
    const native = HttpServerResponse.empty();
    context.result = native;
    await run(
      HttpResponseSerializationMiddleware.prototype.serialize(context as never, {
        status: 201,
        model: Model,
      }),
    );
    expect(context.result).toBe(native);
  });

  it("http: fails serialization when the result does not match the model", async () => {
    const context = fakeContext(undefined);
    context.result = { name: 42 };
    const exit = await runExit(
      HttpResponseSerializationMiddleware.prototype.serialize(context as never, {
        status: 201,
        model: Model,
      }),
    );
    expect(exit._tag).toBe("Failure");
  });
});
