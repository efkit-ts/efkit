import { Module, UseLayer, createToken } from "@effex/core";
import { UseMessaging } from "@effex/messaging";
import { socketio } from "@effex/messaging-socketio";
import { UseTrpc } from "@effex/rpc-trpc";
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
