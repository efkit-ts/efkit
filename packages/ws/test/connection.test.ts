import { createModuleApplication } from "@effex/app";
import { Module, UseModule } from "@effex/core";
import { LifecycleRunner } from "@effex/core/contracts";
import { CurrentLifecycleContext } from "@effex/core/runtime";
import {
  EventBus,
  EventModule,
  MessageLifecycle,
  Middleware,
  On,
  OnStage,
  UseMiddleware,
} from "@effex/events";
import { Cause, Deferred, Effect, Exit, Logger, References } from "effect";
import { HttpServer, HttpServerRequest } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import * as Socket from "effect/socket/Socket";
import { afterEach, expect, it, vi } from "vitest";
import { UseWS } from "../src/index.js";
import { dispatchConnection } from "../src/events/dispatch-connection.js";
import type { EventErrorContext } from "@effex/events";
import type { WsEventContext, WsFrameContext } from "../src/index.js";

afterEach(() => vi.unstubAllEnvs());

it.each(["none", "inner", "outer"] as const)(
  "inherits frame identity and releases both event scopes before writing (%s cleanup failure)",
  async (failedCleanup) => {
    vi.stubEnv("EFFEX_TRACE_TIMING", "1");
    const calls: string[] = [];
    const failure = new Error(`${failedCleanup} cleanup failed`);
    const reports: EventErrorContext[] = [];
    const marker = {};
    let parent: WsFrameContext | undefined;
    let message: WsEventContext | undefined;
    const parents: WsFrameContext[] = [];
    const messages: WsEventContext[] = [];
    const release = (scope: "inner" | "outer") =>
      Effect.suspend(() => {
        calls.push(`${scope}.cleanup`);
        return failedCleanup === scope ? Effect.die(failure) : Effect.void;
      });
    @Middleware()
    class Stages {
      @OnStage(MessageLifecycle, "validate")
      validate(context: WsEventContext) {
        calls.push("validate");
        expect(context.parent).toBe(parent);
        expect(context.payload).toBeUndefined();
        expect(context.timings).toBe(parent!.timings);
        expect(context.store).not.toBe(parent!.store);
        expect(context.metadata).not.toBe(parent!.metadata);
        expect(context.metadata.causationId).toBe(parent!.metadata.invocationId);
        expect(context.metadata.correlationId).toBe(parent!.metadata.invocationId);
        expect(context.request).toBe(parent!.request);
        expect(context.socket).toBe(parent!.socket);
        expect(context.rawMessage).toBe(parent!.rawMessage);
        expect(Reflect.get(context, "marker")).toBe(marker);
        expect(Object.hasOwn(context, "marker")).toBe(false);
        for (const field of ["input", "result", "metadata", "store"]) {
          expect(Object.hasOwn(context, field)).toBe(true);
        }
        message = context;
        messages.push(context);
      }

      @OnStage(MessageLifecycle, "result")
      result(context: WsEventContext) {
        calls.push("result");
        context.result = `${String(context.result)}!`;
      }
    }
    @On("decoded")
    @UseMiddleware(Stages)
    class Handler {
      handle(context: WsEventContext) {
        return Effect.gen(function* () {
          expect(yield* CurrentLifecycleContext).toBe(context);
          expect(context).toBe(message);
          calls.push("handle");
          yield* Effect.addFinalizer(() => release("inner"));
          return "logical";
        });
      }
    }
    class Report {
      handle(context: EventErrorContext) {
        expect(calls.at(-1)).toBe("outer.cleanup");
        reports.push(context);
      }
    }
    @Module()
    @UseModule(EventModule, {
      handlers: [Handler],
      lifecycle: MessageLifecycle,
      defaultErrorHandler: Report,
    })
    class Owner {}
    let pulled = false;
    const write = vi.fn((frame: unknown) =>
      Effect.sync(() => {
        calls.push(frame instanceof Socket.CloseEvent ? "close" : `write:${String(frame)}`);
      }),
    );
    const socket = Socket.make({
      reader: Effect.succeed({
        upgrade: Socket.SocketUpgradeError.unsupported,
        pull: Effect.suspend(() => {
          if (pulled) {
            return Effect.fail(
              new Socket.SocketError({ reason: new Socket.SocketCloseError({ code: 1000 }) }),
            );
          }
          pulled = true;
          return Effect.succeed(["raw", "raw"]);
        }),
      }),
      writer: Effect.succeed({ write, writeAll: () => Effect.void }),
    });
    const request = HttpServerRequest.fromWeb(new Request("http://localhost/ws"));
    vi.spyOn(request, "upgrade", "get").mockReturnValue(Effect.succeed(socket));
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Owner, {
            config: { logger: { level: "Debug" } },
          });
          const runner = app.get(LifecycleRunner);
          const compile = runner.compile.bind(runner);
          const spy = vi.spyOn(runner, "compile").mockImplementation((definition) =>
            compile({
              ...definition,
              stages: definition.stages.map((stage) =>
                stage.name === "parse"
                  ? {
                      ...stage,
                      hooks: [
                        (context) =>
                          Effect.gen(function* () {
                            expect(yield* CurrentLifecycleContext).toBe(context);
                            parent = context as WsFrameContext;
                            parents.push(parent);
                            Object.assign(context, { marker });
                            calls.push("parse");
                            yield* Effect.addFinalizer(() => release("outer"));
                          }),
                        ...stage.hooks,
                      ],
                    }
                  : stage,
              ),
            }),
          );
          try {
            const exit = yield* Effect.exit(
              dispatchConnection([Handler], {
                decode(frame) {
                  expect(frame).toBe("raw");
                  calls.push("decode");
                  return "decoded";
                },
                encode(value) {
                  expect(value).toBe("logical!");
                  calls.push("encode");
                  return `encoded:${String(value)}`;
                },
              })(request, app.get(EventBus), Owner),
            );
            expect(Exit.isFailure(exit)).toBe(failedCleanup !== "none");
            if (Exit.isFailure(exit)) {
              expect(Cause.squash(exit.cause)).toBe(failure);
            }
          } finally {
            spy.mockRestore();
          }
        }),
      ).pipe(
        Effect.provide(Logger.layer([])),
        Effect.provideService(References.MinimumLogLevel, "Debug"),
      ),
    );
    const lifecycle = [
      "parse",
      "decode",
      "validate",
      "handle",
      "result",
      "inner.cleanup",
      ...(failedCleanup === "inner" ? [] : ["encode"]),
      "outer.cleanup",
    ];
    expect(calls).toEqual(
      failedCleanup === "none"
        ? [...lifecycle, "write:encoded:logical!", ...lifecycle, "write:encoded:logical!"]
        : [...lifecycle, "close"],
    );
    if (failedCleanup === "none") {
      expect(parents).toHaveLength(2);
      expect(parents[0]!.timings).not.toBe(parents[1]!.timings);
      for (const context of messages) {
        const timings = context.timings!;
        expect(timings.filter(({ kind }) => kind === "hook").map(({ name }) => name)).toEqual(
          expect.arrayContaining([
            "codec.decode",
            "WsFrame.handle",
            "Handler.handle",
            "codec.encode",
          ]),
        );
        for (const record of timings) {
          expect(timings[record.id]).toBe(record);
        }
      }
    }
    expect(reports.map((report) => [report.input, report.step, report.metadata.module])).toEqual(
      failedCleanup === "none" ? [] : [[failure, "ws.dispatch", Owner]],
    );
    if (failedCleanup !== "none") {
      expect(write).toHaveBeenCalledExactlyOnceWith(new Socket.CloseEvent(1011));
    }
  },
);

it("reports an abnormal peer close and independent release defect without reporting either twice", async () => {
  const close = new Socket.SocketError({ reason: new Socket.SocketCloseError({ code: 1006 }) });
  const cleanup = new Error("reader release failed");
  const reports: EventErrorContext[] = [];
  @On(() => true)
  class Report {
    handle(context: EventErrorContext) {
      reports.push(context);
    }
  }
  @Module()
  @UseWS({ server: { url: "/ws" }, handlers: [], errorHandlers: [Report] })
  class Owner {}
  const socket = Socket.make({
    reader: Effect.acquireRelease(
      Effect.succeed({ pull: Effect.fail(close), upgrade: Socket.SocketUpgradeError.unsupported }),
      () => Effect.die(cleanup),
    ),
    writer: Effect.succeed({ write: vi.fn(() => Effect.void), writeAll: () => Effect.void }),
  });
  const request = HttpServerRequest.fromWeb(new Request("http://localhost/ws"));
  vi.spyOn(request, "upgrade", "get").mockReturnValue(Effect.succeed(socket));
  const result = Deferred.makeUnsafe<Exit.Exit<unknown, unknown>>();
  const server = HttpServer.make({
    address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
    serve: (app) =>
      app.pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, request),
        Effect.scoped,
        Effect.exit,
        Effect.flatMap((exit) => Deferred.succeed(result, exit)),
        Effect.forkScoped,
        Effect.asVoid,
      ),
  });
  const exit = await Effect.runPromise(
    Effect.scoped(
      Effect.andThen(
        createModuleApplication(Owner).pipe(Effect.provideService(HttpServer.HttpServer, server)),
        Deferred.await(result),
      ),
    ),
  );
  // Effect retains both values as defects when release dies during a failed use.
  expect(
    Exit.isFailure(exit) &&
      exit.cause.reasons.filter(Cause.isDieReason).map((reason) => reason.defect),
  ).toEqual([close, cleanup]);
  expect(reports.map(({ input, step }) => [input, step])).toEqual([
    [close, "ws.read"],
    [cleanup, "ws.cleanup"],
  ]);
});
