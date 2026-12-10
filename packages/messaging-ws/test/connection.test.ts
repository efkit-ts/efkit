import type { ModuleContext } from "@efkit/core";
import type { EventErrorContext } from "@efkit/events";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { CurrentLifecycleContext } from "@efkit/core/runtime";
import {
  EventBus,
  EventModule,
  MessageLifecycle,
  Middleware,
  On,
  OnError,
  OnStage,
  UseMiddleware,
} from "@efkit/events";
import { Cause, Deferred, Effect, Exit } from "effect";
import { HttpServer, HttpServerRequest } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import * as Socket from "effect/socket/Socket";
import { expect, it, vi } from "vitest";
import type { WsEventContext } from "../src/index.js";
import { dispatchConnection } from "../src/events/dispatch-connection.js";
import { UseWS } from "../src/index.js";
import { runUntilDone } from "./run-until-done.js";

it("propagates startup and shutdown failures from the application fiber", async () => {
  const startup = new Error("startup failed");
  const startupExit = await Effect.runPromiseExit(
    runUntilDone(Effect.fail(startup), Deferred.makeUnsafe<void>()),
  );
  expect(Exit.isFailure(startupExit) && Cause.squash(startupExit.cause)).toBe(startup);

  const shutdown = new Error("shutdown failed");
  const done = Deferred.makeUnsafe<void>();
  const shutdownExit = await Effect.runPromiseExit(
    runUntilDone(
      Effect.andThen(Deferred.succeed(done, undefined), Effect.never).pipe(
        Effect.ensuring(Effect.die(shutdown)),
      ),
      done,
    ),
  );
  expect(
    Exit.isFailure(shutdownExit) &&
      shutdownExit.cause.reasons.some(
        (reason) => Cause.isDieReason(reason) && reason.defect === shutdown,
      ),
  ).toBe(true);
});

it.each([false, true])(
  "runs one flat frame event per message and releases its scope before writing (cleanup fails: %s)",
  async (cleanupFails) => {
    const calls: string[] = [];
    const failure = new Error("inner cleanup failed");
    const reports: EventErrorContext[] = [];
    let message: WsEventContext | undefined;
    const messages: WsEventContext[] = [];
    @Middleware()
    class Stages {
      @OnStage(MessageLifecycle, "validate")
      validate(context: WsEventContext) {
        // Flat topology: no parent frame context, one invocation per frame.
        expect(context.parent).toBeUndefined();
        expect(context.payload).toBe(context.message);
        expect(context.store).not.toBe(messages[0]?.store);
        message = context;
        messages.push(context);
        calls.push("validate");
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
          yield* Effect.addFinalizer(() =>
            Effect.suspend(() => {
              calls.push("inner.cleanup");
              return cleanupFails ? Effect.die(failure) : Effect.void;
            }),
          );
          return "logical";
        });
      }
    }
    class Report {
      handle(context: EventErrorContext) {
        expect(calls.at(-1)).toBe("inner.cleanup");
        reports.push(context);
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: MessageLifecycle,
        errorHandlers: [Report],
      }),
    )
    class Owner {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          const exit = yield* Effect.exit(
            dispatchConnection([Handler], {
              decode(frame) {
                expect(frame).toBe("raw");
                calls.push("decode");
                return {
                  specversion: "1.0",
                  id: "frame-1",
                  source: "client:test",
                  type: "com.efkit.ws.decoded",
                  time: "2026-12-09T08:42:00.000Z",
                  data: {},
                };
              },
              encode(value) {
                // The reply is a CloudEvents envelope around the handler's result.
                expect(value).toMatchObject({
                  type: "com.efkit.ws.decoded.reply",
                  correlationid: "frame-1",
                  data: "logical!",
                });
                calls.push("encode");
                return `encoded:${String((value as { data: unknown }).data)}`;
              },
            })(request, module.get(EventBus), Owner),
          );
          expect(Exit.isFailure(exit)).toBe(cleanupFails);
          if (Exit.isFailure(exit)) {
            expect(Cause.squash(exit.cause)).toBe(failure);
          }
        });
      }
    }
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
    await Effect.runPromise(createApplication(Owner));
    const lifecycle = ["decode", "validate", "handle", "result", "inner.cleanup", "encode"];
    expect(calls).toEqual(
      cleanupFails
        ? [...lifecycle.slice(0, -1), "close"]
        : [...lifecycle, "write:encoded:logical!", ...lifecycle, "write:encoded:logical!"],
    );
    if (!cleanupFails) {
      expect(messages).toHaveLength(2);
      expect(messages.map((context) => context.parent)).toEqual([undefined, undefined]);
      expect(messages[0]?.store).not.toBe(messages[1]?.store);
    }
    expect(reports.map((report) => [report.input, report.step, report.metadata.module])).toEqual(
      cleanupFails ? [[failure, "ws.dispatch", Owner]] : [],
    );
    if (cleanupFails) {
      expect(write).toHaveBeenCalledExactlyOnceWith(new Socket.CloseEvent(1011));
    }
  },
);

it("reports an abnormal peer close and independent release defect without reporting either twice", async () => {
  const close = new Socket.SocketError({ reason: new Socket.SocketCloseError({ code: 1006 }) });
  const cleanup = new Error("reader release failed");
  const reports: EventErrorContext[] = [];
  @OnError(Error)
  class Report {
    handle(context: EventErrorContext) {
      reports.push(context);
    }
  }
  @Module()
  @UseWS({ server: { url: "/ws" }, handlers: [], errorHandlers: [Report] })
  class Owner {
    onApplicationExecute() {
      return Effect.gen(function* () {
        outcome = yield* Deferred.await(result);
        yield* Deferred.succeed(done, undefined);
      });
    }
  }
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
  const done = Deferred.makeUnsafe<void>();
  let outcome: Exit.Exit<unknown, unknown> | undefined;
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
  await Effect.runPromise(
    runUntilDone(
      createApplication(Owner).pipe(Effect.provideService(HttpServer.HttpServer, server)),
      done,
    ),
  );
  // Effect retains both values as defects when release dies during a failed use.
  expect(
    outcome &&
      Exit.isFailure(outcome) &&
      outcome.cause.reasons.filter(Cause.isDieReason).map((reason) => reason.defect),
  ).toEqual([close, cleanup]);
  expect(reports.map(({ input, step }) => [input, step])).toEqual([
    [close, "ws.read"],
    [cleanup, "ws.cleanup"],
  ]);
});
