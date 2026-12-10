import type { EventErrorContext } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import { Module, UseModule } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { Get, HttpRequestLifecycle, OnHttpError, Post, UseHttp } from "@efkit/http";
import { Payload } from "@efkit/schema/http";
import { Effect, Schema, Stream } from "effect";
import {
  HttpClientError,
  HttpClientRequest,
  HttpClientResponse,
  HttpServerError,
  HttpServerResponse,
} from "effect/http";
import { describe, expect, it } from "vitest";
import { ServerTest } from "./server.test-helper.js";

describe("HTTP request errors", () => {
  it.each(["startup", "body", "shutdown", "dispose"] as const)(
    "fails on a %s error and releases the root module",
    async (phase) => {
      const failure = new Error(phase);
      let disposed = 0;
      @Module()
      class Root extends ServerTest {
        onStartupStart() {
          if (phase === "startup") {
            throw failure;
          }
        }
        onShutdownStop() {
          if (phase === "shutdown") {
            return Effect.fail(failure);
          }
        }
        onShutdownDispose() {
          disposed++;
          if (phase === "dispose") {
            throw failure;
          }
        }
      }
      await expect(
        ServerTest.withServer(Root, async (_url, module) => {
          expect(module.module).toBe(Root);
          if (phase === "body") {
            throw failure;
          }
        }),
      ).rejects.toBe(failure);
      expect(disposed).toBe(1);
    },
  );

  it("fails when a root never executes the test body", async () => {
    @Module()
    class Root {}
    let executed = false;
    await expect(
      ServerTest.withServer(Root, async () => {
        executed = true;
      }),
    ).rejects.toThrow("Application stopped before the test completed");
    expect(executed).toBe(false);
  });

  it("uses the matched feature, or the root for a miss; never reports successful statuses", async () => {
    const calls: string[] = [];
    @OnHttpError(404)
    class RootMissing {
      handle(context: EventErrorContext) {
        expect(context.module).toBe(Root);
        expect(context.event.type).toMatch(/^com\.[a-z_-]+\.http\./);
        expect(context.input).toBeInstanceOf(HttpServerError.HttpServerError);
        calls.push(`root:${context.step}`);
        return HttpServerResponse.text("root 404", { status: 404 });
      }
    }
    @OnHttpError(404)
    class FeatureMissing {
      handle(context: EventErrorContext) {
        expect(context.module).toBe(Feature);
        calls.push("specific");
        return HttpServerResponse.text("feature 404", { status: 404 });
      }
    }
    @OnHttpError()
    class HttpFailure {
      handle() {
        calls.push("http");
        return HttpServerResponse.empty({ status: 502 });
      }
    }
    class GenericError {
      handle() {
        calls.push("generic");
        return HttpServerResponse.empty({ status: 503 });
      }
    }
    @Get("/test/:kind")
    class Route {
      handle(context: HttpEventContext) {
        const request = HttpClientRequest.get("https://upstream.example");
        switch (context.request.url.split("/").pop()) {
          case "404":
            return HttpServerResponse.text("ordinary", { status: 404 });
          case "upstream":
            return Effect.fail(
              new HttpClientError.HttpClientError({
                reason: new HttpClientError.StatusCodeError({
                  request,
                  response: HttpClientResponse.fromWeb(
                    request,
                    new Response(null, { status: 404 }),
                  ),
                }),
              }),
            );
          case "transport":
            return Effect.fail(
              new HttpClientError.HttpClientError({
                reason: new HttpClientError.TransportError({ request }),
              }),
            );
          case "serve":
            return Effect.fail(new HttpServerError.ServeError({ cause: new Error() }));
          case "error":
            throw Object.assign(new Error("not an HTTP error"), { status: 404 });
          default:
            return Effect.fail({ status: 404, _tag: "HttpServerError" });
        }
      }
    }
    @Module()
    @UseHttp({
      handlers: [Route],
      errorHandlers: [FeatureMissing, HttpFailure, GenericError],
    })
    class Feature {}
    @Middleware()
    class RootPolicy {
      @OnStage(HttpRequestLifecycle, "request")
      authorize(context: HttpEventContext) {
        if (context.request.url === "/test/blocked") {
          calls.push("policy");
          return Effect.fail(
            new HttpServerError.HttpServerError({
              reason: new HttpServerError.RouteNotFound({ request: context.request }),
            }),
          );
        }
      }
    }
    @Module()
    @UseModule(Feature)
    @UseHttp({ handlers: [], errorHandlers: [RootMissing] })
    class Root extends ServerTest {}
    // Combined lifecycle: request-wide policies are app-wide.
    await ServerTest.withServer(
      Root,
      async (url) => {
        const missing = await fetch(`${url}/missing`);
        expect(missing.status).toBe(404);
        expect(await missing.text()).toBe("root 404");
        const blocked = await fetch(`${url}/test/blocked`);
        expect(blocked.status).toBe(404);
        expect(await blocked.text()).toBe("root 404");
        for (const [kind, status, body] of [
          ["404", 404, "ordinary"],
          ["upstream", 404, "feature 404"],
          ["transport", 502, ""],
          ["serve", 502, ""],
          ["error", 503, ""],
          ["plain", 503, ""],
        ] as const) {
          const response = await fetch(`${url}/test/${kind}`);
          expect(response.status).toBe(status);
          expect(await response.text()).toBe(body);
        }
        expect(calls).toEqual([
          "root:route",
          "policy",
          "root:route",
          "specific",
          "http",
          "http",
          "generic",
          "generic",
        ]);
      },
      [RootPolicy],
    );
  });

  it("keeps protocol defaults and isolates an uncaught throw and a failing reporter", async () => {
    let reports = 0;
    @Get("/notfound")
    class NotFound {
      handle(context: HttpEventContext) {
        throw new HttpServerError.HttpServerError({
          reason: new HttpServerError.RouteNotFound({ request: context.request }),
        });
      }
    }
    @Get("/throw")
    class Crash {
      handle() {
        throw new Error("private application error");
      }
    }
    @Post("/validate")
    @Payload({ body: Schema.Struct({ name: Schema.String }) })
    class Validate {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @OnHttpError(404)
    class Broken {
      handle() {
        ++reports;
        throw new Error("private reporter error");
      }
    }
    @Module()
    @UseHttp({ handlers: [Crash, Validate] })
    class Feature {}
    @Module()
    @UseModule(Feature)
    @UseHttp({ handlers: [NotFound], errorHandlers: [Broken] })
    class Root extends ServerTest {}
    await ServerTest.withServer(Root, async (url) => {
      for (const path of ["/throw", "/notfound", "/throw"]) {
        const response = await fetch(url + path);
        expect(response.status).toBe(500);
        expect(await response.text()).toBe("");
      }
      const missing = await fetch(`${url}/missing`);
      expect(missing.status).toBe(500);
      expect(await missing.text()).toBe("");
      const invalid = await fetch(`${url}/validate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      expect(invalid.status).toBe(400);
      expect(reports).toBe(2);
    });
  });

  it("reports uWS write and request cleanup failures once, replacing only an unsent response", async () => {
    const steps: string[] = [];
    class Recover {
      handle(context: EventErrorContext) {
        expect(context.module).toBe(Feature);
        steps.push(context.step);
        return HttpServerResponse.text("replacement", { status: 502 });
      }
    }
    @Get("/invalid-head")
    class InvalidHead {
      handle() {
        return HttpServerResponse.empty({ headers: { "invalid name": "x" } });
      }
    }
    @Get("/stream")
    class BrokenStream {
      handle() {
        return HttpServerResponse.stream(
          Stream.concat(
            Stream.succeed(new Uint8Array([1])),
            Stream.fromEffect(Effect.sleep("10 millis").pipe(Effect.andThen(Effect.die("stream")))),
          ),
        );
      }
    }
    @Get("/invalid-result")
    class InvalidResult {
      handle() {
        return "not a response";
      }
    }
    @Get("/event-cleanup")
    class EventCleanup {
      handle() {
        return Effect.addFinalizer(() => Effect.die(new Error("event finalizer"))).pipe(
          Effect.as(HttpServerResponse.text("not sent")),
        );
      }
    }
    @Module()
    @UseHttp({
      handlers: [InvalidHead, BrokenStream, InvalidResult, EventCleanup],
      errorHandlers: [Recover],
    })
    class Feature {}
    @Module()
    @UseModule(Feature)
    class Root extends ServerTest {}
    await ServerTest.withServer(Root, async (url) => {
      expect((await fetch(`${url}/unowned`)).status).toBe(404);
      for (const path of ["/invalid-result", "/event-cleanup"]) {
        const response = await fetch(url + path);
        expect(response.status).toBe(502);
        expect(await response.text()).toBe("replacement");
      }
      const head = await fetch(`${url}/invalid-head`);
      expect(head.status).toBe(502);
      expect(await head.text()).toBe("replacement");
      const stream = await fetch(`${url}/stream`);
      expect(stream.status).toBe(200);
      await expect(stream.arrayBuffer()).rejects.toThrow();
      expect(steps).toEqual(["dispatch", "dispatch", "write", "write"]);
    });
  });
});
