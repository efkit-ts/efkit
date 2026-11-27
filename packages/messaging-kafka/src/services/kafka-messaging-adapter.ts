import type {
  MessageBytes,
  MessageHeaders,
  MessagingAdapter,
  MessagingErrorReporter,
  MessagingPublication,
  MessagingRecord,
} from "@effex/messaging";
import type { Consumer, Producer, IHeaders } from "kafkajs";
import { Deferred, Effect, Exit } from "effect";
import { Kafka } from "kafkajs";
import { Buffer } from "node:buffer";
import type { KafkaMessagingOptions, KafkaMessagingRecord } from "../types/kafka.js";
import type { KafkaConsumerOptions } from "./kafka-consumer.js";

function bytes(value: MessageBytes): string | Buffer | null {
  return value instanceof Uint8Array ? Buffer.from(value) : value;
}

function headers(values: MessageHeaders): IHeaders {
  const result: IHeaders = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || typeof value === "string") {
      result[key] = value;
    } else if (value instanceof Uint8Array) {
      result[key] = Buffer.from(value);
    } else {
      result[key] = value.map((item) => (typeof item === "string" ? item : Buffer.from(item)));
    }
  }
  return result;
}

export class KafkaMessagingAdapter implements MessagingAdapter {
  #started = false;

  private constructor(
    private readonly producer: Producer | undefined,
    private readonly consumer: Consumer,
    private readonly options: Pick<KafkaMessagingOptions, "topics" | "fromBeginning">,
  ) {}

  static make(options: KafkaMessagingOptions) {
    return Effect.gen(function* () {
      if (!options.topics.length) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new TypeError("Kafka topics must not be empty"));
      }
      const kafka = new Kafka(options.kafka);
      const producer = kafka.producer(options.producer);
      yield* Effect.acquireRelease(
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        Effect.tryPromise({ try: () => producer.connect(), catch: (error) => error }),
        () =>
          Effect.orDie(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({ try: () => producer.disconnect(), catch: (error) => error }),
          ),
      );
      const consumer = kafka.consumer({
        ...options.consumer,
        retry: { ...options.consumer.retry, restartOnFailure: () => Promise.resolve(false) },
      });
      yield* Effect.acquireRelease(
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        Effect.tryPromise({ try: () => consumer.connect(), catch: (error) => error }),
        () =>
          Effect.orDie(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({ try: () => consumer.disconnect(), catch: (error) => error }),
          ),
      );
      return new KafkaMessagingAdapter(producer, consumer, options);
    });
  }

  static makeConsumer(kafka: Kafka, options: KafkaConsumerOptions) {
    return Effect.gen(function* () {
      if (!(kafka instanceof Kafka)) {
        return yield* Effect.fail(
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          new TypeError("Kafka connection must be a Kafka driver instance"),
        );
      }
      const consumer = kafka.consumer({
        ...options.consumer,
        groupId: options.groupId,
        retry: { ...options.consumer?.retry, restartOnFailure: () => Promise.resolve(false) },
      });
      yield* Effect.acquireRelease(Effect.succeed(consumer), (child) =>
        Effect.orDie(
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          Effect.tryPromise({ try: () => child.disconnect(), catch: (error) => error }),
        ),
      );
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      yield* Effect.tryPromise({ try: () => consumer.connect(), catch: (error) => error });
      const adapter = new KafkaMessagingAdapter(undefined, consumer, options);
      return { consume: adapter.consume.bind(adapter) };
    });
  }

  publish(message: Omit<MessagingPublication, "payload"> & { readonly value: MessageBytes }) {
    const producer = this.producer;
    if (!producer) {
      return Effect.die(new TypeError("Consumer does not provide publication"));
    }
    return Effect.asVoid(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.tryPromise({
        try: () =>
          producer.send({
            topic: message.destination,
            messages: [
              {
                value: bytes(message.value),
                ...(message.key === undefined ? {} : { key: bytes(message.key) }),
                ...(message.headers === undefined ? {} : { headers: headers(message.headers) }),
              },
            ],
          }),
        catch: (error) => error,
      }),
    );
  }

  consume(
    dispatch: (record: MessagingRecord) => Effect.Effect<void, unknown>,
    reportError?: MessagingErrorReporter,
  ) {
    return Effect.gen({ self: this }, function* () {
      if (this.#started) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new Error("Kafka consumer is already started"));
      }
      this.#started = true;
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
      const removeCrash = this.consumer.on(this.consumer.events.CRASH, ({ payload }) => {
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
            Effect.tryPromise({ try: () => this.consumer.stop(), catch: (error) => error }),
          ),
        ),
      );
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      yield* Effect.tryPromise({
        try: () =>
          this.consumer.subscribe({
            topics: [...this.options.topics],
            ...(this.options.fromBeginning === undefined
              ? {}
              : { fromBeginning: this.options.fromBeginning }),
          }),
        catch: (error) => error,
      });
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      yield* Effect.tryPromise({
        try: () =>
          this.consumer.run({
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
                    this.consumer.commitOffsets([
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
