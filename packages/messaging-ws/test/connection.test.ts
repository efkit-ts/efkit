import type { EventErrorContext } from "@effex/events";
import { createModuleApplication } from "@effex/app";
import { Module, UseModule } from "@effex/core";
import { CurrentLifecycleContext } from "@effex/core/runtime";
import {
  EventBus,
  EventModule,
  MessageLifecycle,
  Middleware,
  On,
  OnError,
  OnStage,
  UseMiddleware,
} from "@effex/events";
import { Cause, Deferred, Effect, Exit } from "effect";
import { HttpServer, HttpServerRequest } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import * as Socket from "effect/socket/Socket";
import { expect, it, vi } from "vitest";
import type { WsEventContext } from "../src/index.js";
import { dispatchConnection } from "../src/events/dispatch-connection.js";
import { UseWS } from "../src/index.js";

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
      EventModule.configure(() => ({
        handlers: [Handler],
        lifecycle: MessageLifecycle,
        defaultErrorHandler: Report,
      })),
    )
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
          const app = yield* createModuleApplication(Owner);
          const exit = yield* Effect.exit(
            dispatchConnection([Handler], {
              decode(frame) {
                expect(frame).toBe("raw");
                calls.push("decode");
                return { eventName: "decoded" };
              },
              encode(value) {
                expect(value).toBe("logical!");
                calls.push("encode");
                return `encoded:${String(value)}`;
              },
            })(request, app.get(EventBus), Owner),
          );
          expect(Exit.isFailure(exit)).toBe(cleanupFails);
          if (Exit.isFailure(exit)) {
            expect(Cause.squash(exit.cause)).toBe(failure);
          }
        }),
      ),
    );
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
