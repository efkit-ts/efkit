import { Config, Schema } from "effect";

export const grpc = Config.all({
  port: Config.schema(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65535 })),
    "GRPC_PORT",
  ).pipe(Config.withDefault(50051)),
});
