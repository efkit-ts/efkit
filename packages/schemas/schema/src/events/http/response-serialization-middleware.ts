import type { HttpEventContext } from "@efkit/http";
import { Middleware, OnStage } from "@efkit/events";
import { HttpRequestLifecycle } from "@efkit/http";
import * as Effect from "effect/Effect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Stream from "effect/Stream";
import type { HttpResponseSettings } from "../../types/http-response.js";
import { decodeCompiled } from "../../runtime/decode.js";

const json = "application/json";

type Written = { readonly response: HttpServerResponse.HttpServerResponse };

function isJson(contentType: string): boolean {
  const media = contentType.split(";")[0]!.trim().toLowerCase();
  return media === json || media.endsWith("+json");
}

function settings(options: HttpResponseSettings) {
  return {
    status: options.status,
    ...(options.contentType === json ? {} : { contentType: options.contentType }),
  };
}

/** Text, bytes and byte streams are written as they are: no validation, no JSON encoding. */
function writeRaw(data: unknown, options: HttpResponseSettings): Effect.Effect<Written, unknown> {
  if (typeof data === "string") {
    return Effect.succeed({ response: HttpServerResponse.text(data, settings(options)) });
  }
  if (data instanceof Uint8Array) {
    return Effect.succeed({ response: HttpServerResponse.uint8Array(data, settings(options)) });
  }
  if (Stream.isStream(data)) {
    return Effect.succeed({
      response: HttpServerResponse.stream(
        data as Stream.Stream<Uint8Array, unknown>,
        settings(options),
      ),
    });
  }
  const error = new TypeError(
    `A ${options.contentType} response requires a string, bytes or a byte stream`,
  );
  return Effect.fail(error);
}

function writeJson(
  data: unknown,
  options: HttpResponseSettings,
): Effect.Effect<Written, unknown, unknown> {
  const parsed = decodeCompiled(options.model, data);
  return Effect.flatMap(parsed, (value) => {
    const response =
      options.status === 204
        ? Effect.succeed(HttpServerResponse.empty({ status: 204 }))
        : HttpServerResponse.json(value, settings(options));
    return Effect.map(response, (response) => ({ response }));
  });
}

@Middleware()
export class HttpResponseSerializationMiddleware {
  @OnStage(HttpRequestLifecycle, "result")
  serialize(
    context: HttpEventContext,
    declared: HttpResponseSettings,
  ): Effect.Effect<void, unknown, unknown> {
    const data = context.result;
    if (HttpServerResponse.isHttpServerResponse(data)) {
      return Effect.void;
    }
    const options = { ...declared, contentType: declared.contentType ?? json };
    return Effect.map(
      isJson(options.contentType) ? writeJson(data, options) : writeRaw(data, options),
      ({ response }) => {
        context.result = response;
      },
    );
  }
}
