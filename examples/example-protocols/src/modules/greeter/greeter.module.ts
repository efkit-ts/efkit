import { Module, UseLayer, createToken } from "@efkit/core";
import { UseMessaging } from "@efkit/messaging";
import { socketio } from "@efkit/messaging-socketio";
import { UseTrpc } from "@efkit/rpc-trpc";
import { Server as SocketIoServer } from "socket.io";
import { SocketHelloHandler } from "./presentation/handlers/socket-hello.handlers.js";
import { TrpcHelloHandler } from "./presentation/handlers/trpc-hello.handlers.js";

export interface GreeterSettings {
  readonly port: number;
}

export function createGreeterModule(settings: GreeterSettings) {
  const socketConnection = createToken<SocketIoServer>("socketio");

  @Module()
  @UseLayer(socketConnection, new SocketIoServer())
  @UseTrpc({ handlers: [TrpcHelloHandler] })
  @UseMessaging({
    adapter: socketio({ connection: socketConnection, port: settings.port, events: ["hello"] }),
    handlers: [SocketHelloHandler],
  })
  class GreeterModule {}
  return GreeterModule;
}
