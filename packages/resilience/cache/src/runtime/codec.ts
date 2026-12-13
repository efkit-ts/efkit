import { Effect, Equal, Schema } from "effect";
import { CacheError } from "../errors/cache-error.js";

export function makeCodec<A>(schema: Schema.Codec<A, unknown>) {
  const codec = Schema.toCodecJson(schema);
  const failure = <B, E, R>(
    operation: "encode" | "decode",
    effect: Effect.Effect<B, E, R>,
  ): Effect.Effect<B, CacheError, R> =>
    Effect.mapError(effect, (cause) => new CacheError({ operation, cause }));
  const parse = (text: string, operation: "encode" | "decode") =>
    Effect.try({
      try: (): unknown => JSON.parse(text),
      catch: (cause) => new CacheError({ operation, cause }),
    });
  const decode = (text: string, operation: "encode" | "decode") =>
    Effect.flatMap(parse(text, operation), (value) =>
      failure(operation, Schema.decodeUnknownEffect(codec)(value)),
    );

  return {
    encode: (value: A): Effect.Effect<string, CacheError> =>
      Effect.gen(function* () {
        const encoded = yield* failure("encode", Schema.encodeEffect(codec)(value));
        const text = yield* Effect.try({
          try: () => {
            const json = JSON.stringify(encoded);
            if (json === undefined) {
              throw new TypeError("Cache value is not JSON representable");
            }
            return json;
          },
          catch: (cause) => new CacheError({ operation: "encode", cause }),
        });
        const decoded = yield* decode(text, "encode");
        const equal = yield* Effect.try({
          try: () => Equal.equals(value, decoded),
          catch: (cause) => new CacheError({ operation: "encode", cause }),
        });
        if (!equal) {
          return yield* new CacheError({
            operation: "encode",
            cause: new TypeError("Cache value does not round-trip through JSON"),
          });
        }
        return text;
      }),
    decode: (text: string): Effect.Effect<A, CacheError> => decode(text, "decode"),
  };
}
