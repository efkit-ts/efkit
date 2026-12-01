import { Module } from "@effex/core";
import { UseMessaging } from "@effex/messaging";
import { JsonCodec, UseWS, ws } from "@effex/messaging-ws";
import { EchoHandler } from "./presentation/handlers/echo.handlers.js";

@Module()
@UseMessaging({
  adapter: ws({ server: { url: "/ws" }, codec: JsonCodec }),
  handlers: [EchoHandler],
})
@UseWS({ server: { url: "/ws-short" }, codec: JsonCodec, handlers: [EchoHandler] })
export class SocketModule {}
