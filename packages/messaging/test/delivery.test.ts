import type { EventErrorContext } from "@effex/events";
import { createModuleApplication } from "@effex/app";
import { Module, UseModule, createToken } from "@effex/core";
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
import { Effect, Exit } from "effect";
import { expect, it, vi } from "vitest";
import type { MessagingAdapter, MessagingClient, MessagingEventContext } from "../src/index.js";
import { dispatchMessage } from "../src/events/dispatch-message.js";
import { JsonMessageCodec } from "../src/index.js";

it.each([false, true])(
  "dispatches one flat delivery event with a fresh scope (cleanup fails: %s)",
  async (cleanupFails) => {
    const calls: string[] = [];
    const children: MessagingEventContext[] = [];
    const reports: EventErrorContext[] = [];
    const failure = new Error("inner cleanup failed");
    const attemptValue = createToken<number>("attempt-value");
    const Adapter = createToken<MessagingAdapter>("adapter");
    const Client = createToken<MessagingClient>("client");
    let attempts = 0;
    @Middleware()
    class Stages {
      @OnStage(MessageLifecycle, "validate")
      validate(context: MessagingEventContext) {
        // Flat topology: no parent delivery context, one invocation.
        expect(context.parent).toBeUndefined();
        expect(context.input).toEqual({ eventName: "message" });
        expect(context.payload).toBe(context.message);
        expect(context.result).toBeUndefined();
        expect(context.metadata.eventName).toBe("message");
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
            Effect.suspend(() => {
              calls.push(`inner.cleanup:${attempt}`);
              return cleanupFails ? Effect.die(failure) : Effect.void;
            }),
          );
          return "logical";
        });
      }
    }
    class Report {
      handle(context: EventErrorContext) {
        expect(calls.at(-1)).toBe("inner.cleanup:1");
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
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Owner);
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
            expect(exit.cause).toBeDefined();
          }
          expect(decode).toHaveBeenCalledOnce();
          expect(children).toHaveLength(1);
          expect(children[0]!.record).toBe(record);
          expect(attempts).toBe(1);
        }),
      ),
    );
    expect(calls).toEqual([
      "decode",
      "validate",
      "handle:1",
      "result",
      "inner.cleanup:1",
      ...(cleanupFails ? [] : ["ack"]),
    ]);
    expect(reports.map((report) => [report.input, report.step, report.metadata.module])).toEqual(
      cleanupFails ? [[failure, "message.dispatch", Owner]] : [],
    );
  },
);
