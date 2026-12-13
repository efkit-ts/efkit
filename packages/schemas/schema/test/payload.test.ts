import { metadata } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import { Effect, Schema, Stream } from "effect";
import { HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { HttpResponseSerializationMiddleware } from "../src/events/http/response-serialization-middleware.js";
import { Response } from "../src/events/http/response.js";
import { MessagingPayloadMiddleware } from "../src/events/messaging/payload-middleware.js";
import { WsPayloadMiddleware } from "../src/events/ws/payload-middleware.js";
import { schemaMetadata } from "../src/index.js";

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

describe("@efkit/schema transport payload middleware", () => {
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

function serializes(target: abstract new (...args: never[]) => unknown) {
  const registration = EventModule.getMiddleware(target as never)[0];
  if (!registration) {
    throw new Error("The handler carries no serialization middleware");
  }
  return (result: unknown) => {
    const context = { ...fakeContext(undefined), result } as { result: unknown };
    const effect = HttpResponseSerializationMiddleware.prototype.serialize(
      context as never,
      {
        ...(registration.parameters as object),
      } as never,
    );
    return run(effect).then(() => context.result as HttpServerResponse.HttpServerResponse);
  };
}

const bodyBytes = (response: HttpServerResponse.HttpServerResponse) =>
  Effect.runPromise(Effect.promise(() => HttpServerResponse.toWeb(response).arrayBuffer())).then(
    (buffer) => new Uint8Array(buffer),
  );

const bodyText = async (response: HttpServerResponse.HttpServerResponse) =>
  Buffer.from(await bodyBytes(response)).toString("utf8");

describe("@Response(Model, { status, contentType })", () => {
  it("validates JSON results against the model and keeps the status and content type", async () => {
    class Created {
      handle() {}
    }
    Response(Model, { status: 202, contentType: "application/problem+json" })(Created as never);
    const response = await serializes(Created)({ name: "Ada", extra: true });
    expect(response.status).toBe(202);
    expect(response.headers["content-type"]).toBe("application/problem+json");
    expect(JSON.parse(await bodyText(response))).toEqual({ name: "Ada" });
  });

  it("defaults to 200 application/json", async () => {
    class Shown {
      handle() {}
    }
    Response(Model)(Shown as never);
    const response = await serializes(Shown)({ name: "Ada" });
    expect(response.status).toBe(200);
    expect(JSON.parse(await bodyText(response))).toEqual({ name: "Ada" });
  });

  it("writes text, bytes and byte streams without JSON serialization", async () => {
    class Text {
      handle() {}
    }
    class Bytes {
      handle() {}
    }
    class Streamed {
      handle() {}
    }
    Response(Schema.String, { status: 201, contentType: "text/csv" })(Text as never);
    Response(Schema.Uint8Array, { contentType: "application/octet-stream" })(Bytes as never);
    Response(Schema.Uint8Array, { contentType: "application/octet-stream" })(Streamed as never);
    const text = await serializes(Text)('name\n"Ada"');
    expect(text.status).toBe(201);
    expect(text.headers["content-type"]).toBe("text/csv");
    expect(await bodyText(text)).toBe('name\n"Ada"');
    const bytes = await serializes(Bytes)(new Uint8Array([0, 1, 2]));
    expect([...(await bodyBytes(bytes))]).toEqual([0, 1, 2]);
    const streamed = await serializes(Streamed)(
      Stream.make(new Uint8Array([3]), new Uint8Array([4])),
    );
    expect([...(await bodyBytes(streamed))]).toEqual([3, 4]);
  });

  it("fails when a non-JSON response has no raw content to write", async () => {
    class Invalid {
      handle() {}
    }
    Response(Schema.String, { contentType: "text/plain" })(Invalid as never);
    const registration = EventModule.getMiddleware(Invalid as never)[0];
    if (!registration) {
      throw new Error("The handler carries no serialization middleware");
    }
    const context = fakeContext(undefined);
    context.result = { name: 42 };
    const exit = await runExit(
      HttpResponseSerializationMiddleware.prototype.serialize(
        context as never,
        {
          ...(registration.parameters as object),
        } as never,
      ),
    );
    expect(exit._tag).toBe("Failure");
  });

  it("declares the response on a module without attaching handler middleware", () => {
    class UploadsModule {}
    Response(Model, { status: 201 })(UploadsModule as never);
    expect(metadata.get(schemaMetadata.responses, UploadsModule)).toEqual([
      { status: 201, model: Model },
    ]);
    expect(EventModule.getMiddleware(UploadsModule as never)).toEqual([]);
  });

  it("rejects an invalid status or content type", () => {
    class Target {}
    expect(() => Response(Model, { status: 99 })(Target as never)).toThrow(TypeError);
    expect(() => Response(Model, { contentType: " " })(Target as never)).toThrow(TypeError);
  });
});
