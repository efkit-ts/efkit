import { createModuleApplication } from "@effex/app";
import { Module, UseModule, createToken } from "@effex/core";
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
import { Cause, Effect, Exit } from "effect";
import { expect, it, vi } from "vitest";
import { JsonMessageCodec } from "../src/index.js";
import { dispatchMessage } from "../src/events/dispatch-message.js";
import type { EventErrorContext } from "@effex/events";
import type {
  MessagingAdapter,
  MessagingClient,
  MessagingDeliveryContext,
  MessagingEventContext,
} from "../src/index.js";

it.each([false, true])(
  "dispatches one child with inherited delivery identity and a fresh scope (outer cleanup fails: %s)",
  async (cleanupFails) => {
    const calls: string[] = [];
    const children: MessagingEventContext[] = [];
    const reports: EventErrorContext[] = [];
    const failure = new Error("outer cleanup failed");
    const marker = {};
    const attemptValue = createToken<number>("attempt-value");
    const Adapter = createToken<MessagingAdapter>("adapter");
    const Client = createToken<MessagingClient>("client");
    let parent: MessagingDeliveryContext | undefined;
    let attempts = 0;
    @Middleware()
    class Stages {
      @OnStage(MessageLifecycle, "validate")
      validate(context: MessagingEventContext) {
        expect(context.parent).toBe(parent);
        expect(context.record).toBe(parent!.record);
        expect(context.store).not.toBe(parent!.store);
        expect(context.store.has(attemptValue)).toBe(false);
        expect(context.metadata).not.toBe(parent!.metadata);
        expect(context.metadata.causationId).toBe(parent!.metadata.invocationId);
        expect(context.metadata.correlationId).toBe(parent!.metadata.invocationId);
        expect(Reflect.get(context, "marker")).toBe(marker);
        expect(Object.hasOwn(context, "marker")).toBe(false);
        expect(context.input).toEqual({ eventName: "message" });
        expect(context.payload).toBe(context.message);
        expect(context.result).toBeUndefined();
        children.push(context);
        context.store.set(attemptValue, children.length);
        calls.push("validate");
      }

      @OnStage(MessageLifecycle, "result")
      result(context: MessagingEventContext) {
        calls.push("result");
        context.result = `${String(context.result)}!`;
      }
    }
    @On("message")
    @UseMiddleware(Stages)
    class Handler {
      handle(context: MessagingEventContext) {
        return Effect.gen(function* () {
          expect(yield* CurrentLifecycleContext).toBe(context);
          const attempt = ++attempts;
          calls.push(`handle:${attempt}`);
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              calls.push(`inner.cleanup:${attempt}`);
            }),
          );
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
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Owner);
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
                            parent = context as MessagingDeliveryContext;
                            Object.assign(context, { marker });
                            calls.push("parse");
                            yield* Effect.addFinalizer(() =>
                              Effect.suspend(() => {
                                calls.push("outer.cleanup");
                                return cleanupFails ? Effect.die(failure) : Effect.void;
                              }),
                            );
                          }),
                        ...stage.hooks,
                      ],
                    }
                  : stage,
              ),
            }),
          );
          try {
            const decode = vi.fn((value: Uint8Array | null) => {
              calls.push("decode");
              return JsonMessageCodec.decode(value);
            });
            const dispatch = dispatchMessage(app.get(EventBus), Owner, {
              handlers: [Handler],
              adapter: Adapter,
              client: Client,
              codec: { encode: (value) => JsonMessageCodec.encode(value), decode },
            });
            const record = {
              destination: "topic",
              value: new TextEncoder().encode('{"eventName":"message"}'),
            };
            const exit = yield* Effect.exit(
              dispatch(record).pipe(
                Effect.tap(() =>
                  Effect.sync(() => {
                    calls.push("ack");
                  }),
                ),
              ),
            );
            expect(Exit.isFailure(exit)).toBe(cleanupFails);
            if (Exit.isFailure(exit)) {
              expect(Cause.squash(exit.cause)).toBe(failure);
            }
            expect(parent!.input).toBe(record);
            expect(parent!.result).toBe("logical!");
            expect(decode).toHaveBeenCalledOnce();
            expect(children).toHaveLength(1);
            expect(attempts).toBe(1);
          } finally {
            spy.mockRestore();
          }
        }),
      ),
    );
    expect(calls).toEqual([
      "parse",
      "decode",
      "validate",
      "handle:1",
      "result",
      "inner.cleanup:1",
      "outer.cleanup",
      ...(cleanupFails ? [] : ["ack"]),
    ]);
    expect(reports.map((report) => [report.input, report.step, report.metadata.module])).toEqual(
      cleanupFails ? [[failure, "message.dispatch", Owner]] : [],
    );
  },
);
