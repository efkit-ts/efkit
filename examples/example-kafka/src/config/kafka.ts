import { Config, Schema } from "effect";
import * as SchemaGetter from "effect/SchemaGetter";

const Brokers = Schema.String.pipe(
  Schema.decodeTo(Schema.Array(Schema.NonEmptyString).check(Schema.isMinLength(1)), {
    decode: SchemaGetter.split(),
    encode: SchemaGetter.transform((brokers) => brokers.join(",")),
  }),
);

export const kafka = Config.all({
  brokers: Config.schema(Brokers, "KAFKA_BROKERS").pipe(Config.withDefault(["127.0.0.1:9092"])),
  group: Config.String("KAFKA_GROUP").pipe(Config.withDefault("efkit-example")),
  directInstance: Config.String("KAFKA_DIRECT_INSTANCE").pipe(
    Config.withDefault(""),
    Config.map((value) => value === "1"),
  ),
});
