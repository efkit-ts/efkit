import type { ClientAdapter, MessagingClient } from "@efkit/client";
import type { MessagingAdapter, MessagingErrorReporter, MessagingRecord } from "@efkit/messaging";
import type { MessagingCodec } from "@efkit/utils";
import type { Kafka } from "kafkajs";
import { KafkaClientAdapter } from "@efkit/client-kafka";
import { Deferred, Effect, Exit } from "effect";
import type { KafkaAdapterOptions, KafkaMessagingRecord } from "../types/kafka.js";

/**
 * One Kafka connection offering both sides: it consumes (`MessagingAdapter`) and publishes
 * (`ClientAdapter`, through `KafkaClientAdapter` from `@efkit/client-kafka`). Each side connects on
 * first use and shares this adapter's lifetime, so an app that only publishes never opens a
 * consumer, and `cli` mode connects neither.
 */
export class KafkaAdapter implements MessagingAdapter, ClientAdapter<MessagingClient> {
  #started = false;

  private constructor(
    private readonly kafka: Kafka,
    private readonly options: KafkaAdapterOptions,
    private readonly publisher: KafkaClientAdapter,
  ) {}

  get codec(): MessagingCodec {
    return this.publisher.codec;
  }

  get client(): MessagingClient {
    return this.publisher.client;
  }

  static make(kafka: Kafka, options: KafkaAdapterOptions = {}) {
    return Effect.map(
      KafkaClientAdapter.make(kafka, options),
      (publisher) => new KafkaAdapter(kafka, options, publisher),
    );
  }

  #consumer(groupId: string) {
    return this.kafka.consumer({
      ...this.options.consumer,
      groupId,
      retry: { ...this.options.consumer?.retry, restartOnFailure: () => Promise.resolve(false) },
    });
  }

  consume(
    dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>,
    reportError?: MessagingErrorReporter,
  ) {
    return Effect.gen({ self: this }, function* () {
      const { groupId, topics } = this.options;
      if (!groupId || !topics?.length) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new TypeError("Kafka consuming requires a groupId and topics"));
      }
      if (this.#started) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new Error("Kafka consumer is already started"));
      }
      this.#started = true;
      const consumer = this.#consumer(groupId);
      yield* Effect.acquireRelease(
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        Effect.tryPromise({
          try: () =>
            consumer.connect().catch(async (error: unknown) => {
              await consumer.disconnect().catch(() => undefined);
              throw error;
            }),
          catch: (error) => error,
        }),
        () =>
          Effect.orDie(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({ try: () => consumer.disconnect(), catch: (error) => error }),
          ),
      );
      const environment = yield* Effect.context<never>();
      const failure = Deferred.makeUnsafe<never, unknown>();
      const active = new Set<AbortController>();
      let closing = false;
      const onMessageExit = (exit: Exit.Exit<unknown, unknown>) =>
        Effect.sync(() => {
          if (!closing && Exit.isFailure(exit)) {
            Deferred.doneUnsafe(failure, Effect.failCause(exit.cause));
          }
        });
      const removeCrash = consumer.on(consumer.events.CRASH, ({ payload }) => {
        if (!closing) {
          Deferred.doneUnsafe(failure, Effect.fail(payload.error));
        }
      });
      yield* Effect.addFinalizer(() =>
        Effect.andThen(
          Effect.sync(() => {
            closing = true;
            for (const controller of active) {
              controller.abort();
            }
            removeCrash();
          }),
          Effect.orDie(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({ try: () => consumer.stop(), catch: (error) => error }),
          ),
        ),
      );
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      yield* Effect.tryPromise({
        try: () =>
          consumer.subscribe({
            topics: [...topics],
            ...(this.options.fromBeginning === undefined
              ? {}
              : { fromBeginning: this.options.fromBeginning }),
          }),
        catch: (error) => error,
      });
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      yield* Effect.tryPromise({
        try: () =>
          consumer.run({
            autoCommit: false,
            eachMessage: async (payload) => {
              const { topic, partition, message } = payload;
              const controller = new AbortController();
              active.add(controller);
              const record: KafkaMessagingRecord = {
                destination: topic,
                topic,
                partition,
                offset: message.offset,
                timestamp: message.timestamp,
                value: message.value,
                key: message.key,
                ...(message.headers === undefined ? {} : { headers: message.headers }),
                // @effect-diagnostics-next-line unknownInEffectCatch:off
                heartbeat: Effect.tryPromise({
                  try: () => payload.heartbeat(),
                  catch: (error) => error,
                }),
              };
              const process = Effect.andThen(
                dispatch(record),
                // @effect-diagnostics-next-line unknownInEffectCatch:off
                Effect.tryPromise({
                  try: () =>
                    consumer.commitOffsets([
                      {
                        topic,
                        partition,
                        offset: (BigInt(message.offset) + 1n).toString(),
                      },
                    ]),
                  catch: (error) => error,
                }).pipe(
                  Effect.catchCause((cause) =>
                    reportError ? reportError(cause, "message.commit") : Effect.failCause(cause),
                  ),
                ),
              ).pipe(Effect.onExit(onMessageExit));
              try {
                // KafkaJS invokes its message handler outside the Effect runtime.
                await Effect.runPromise(process.pipe(Effect.provideContext(environment)), {
                  signal: controller.signal,
                });
              } finally {
                active.delete(controller);
              }
            },
          }),
        catch: (error) => error,
      });
      return Deferred.await(failure);
    });
  }
}
