import { Config, Schema } from "effect";

const port = (name: string, fallback: number) =>
  Config.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65535 })), name).pipe(
    Config.withDefault(fallback),
  );

export const protocols = Config.all({
  socketIoPort: port("SOCKETIO_PORT", 3003),
  trpcPort: port("TRPC_PORT", 3001),
});

export type ProtocolsSettings = Config.Success<typeof protocols>;
