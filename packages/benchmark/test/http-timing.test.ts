import { createModuleApplication } from "@effex/app";
import { Module } from "@effex/core";
import { Payload, Post, UseHttp } from "@effex/http";
import { layer } from "@effex/http-uws";
import { Context, Effect, Layer, Logger, Schema } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

it("attributes native POST body, parser and schema outcomes without reading undeclared bodies", async () => {
  vi.stubEnv("EFFEX_TRACE_TIMING", "1");
  @Post("/body")
  @Payload({ body: Schema.Struct({ name: Schema.String }) })
  class Body {
    handle() {
      return HttpServerResponse.empty();
    }
  }
  @Post("/query")
  @Payload({ query: Schema.Struct({ q: Schema.String }) })
  class Query extends Body {}
  @Module()
  @UseHttp({ handlers: [Body, Query] })
  class Root {}
  const phases: [unknown, unknown, unknown][] = [];
  const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
  const logger = Logger.layer([
    Logger.make((options) => {
      const { annotations, message } = Logger.formatStructured.log(options);
      records.push(Logger.formatStructured.log(options));
      if (annotations.phase !== undefined) {
        expect(annotations.stage).toBe("validate");
        expect(annotations.durationMs).toEqual(expect.any(Number));
        phases.push([annotations.phase, annotations.location, message]);
      }
    }),
  ]);
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(layer({ host: "127.0.0.1", port: 0 }));
        const server = Context.get(services, HttpServer.HttpServer);
        yield* createModuleApplication(Root, { config: { logger: { level: "Debug" } } }).pipe(
          Effect.provideService(HttpServer.HttpServer, server),
        );
        const origin = HttpServer.formatAddress(server.address);
        const send = async (path: string, body: string) => {
          const response = await fetch(origin + path, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body,
          });
          await response.arrayBuffer();
          return response.status;
        };
        expect(yield* Effect.promise(() => send("/body", '{"name":"Ada"}'))).toBe(204);
        expect(phases.splice(0)).toEqual([
          ["body.read", undefined, "Lifecycle phase completed"],
          ["body.parse", undefined, "Lifecycle phase completed"],
          ["schema.decode", "body", "Lifecycle phase completed"],
        ]);
        expect(yield* Effect.promise(() => send("/body", "{"))).toBe(400);
        expect(phases.splice(0)).toEqual([
          ["body.read", undefined, "Lifecycle phase completed"],
          ["body.parse", undefined, "Lifecycle phase failed"],
        ]);
        expect(yield* Effect.promise(() => send("/body", "{}"))).toBe(400);
        expect(phases.splice(0).at(-1)).toEqual([
          "schema.decode",
          "body",
          "Lifecycle phase failed",
        ]);
        expect(yield* Effect.promise(() => send("/query?q=yes", "{"))).toBe(204);
        expect(phases).toEqual([["schema.decode", "query", "Lifecycle phase completed"]]);
      }),
    ).pipe(Effect.provide(logger)),
  );
  const totals = records.filter(
    (record) =>
      (record.message === "Event total completed" || record.message === "Event total failed") &&
      record.annotations.eventKind === "request",
  );
  expect(totals).toHaveLength(4);
  for (const { annotations } of totals) {
    expect(annotations.durationMs).toEqual(expect.any(Number));
    const request = records.filter((record) => record.annotations.eventId === annotations.eventId);
    for (const step of [
      "http.parse",
      "http.ready",
      "http.route",
      "http.write",
      "http.cleanup",
      "event.cleanup",
    ]) {
      expect(
        request.some(
          (record) =>
            record.annotations.step === step && typeof record.annotations.durationMs === "number",
        ),
      ).toBe(true);
    }
  }
  expect(
    records.filter(
      (record) => record.message === "Lifecycle completed" && record.annotations.stage === "result",
    ),
  ).toHaveLength(2);
});
