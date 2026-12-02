import { Module, UseLayer, createToken } from "@effex/core";
import { UseMessaging } from "@effex/messaging";
import { socketio } from "@effex/messaging-socketio";
import { UseTrpc } from "@effex/rpc-trpc";
import { Server as SocketIoServer } from "socket.io";
import { SocketHelloHandler } from "./presentation/handlers/socket-hello.handlers.js";
import { TrpcHelloHandler } from "./presentation/handlers/trpc-hello.handlers.js";

const socketConnection = createToken<SocketIoServer>("socketio");
const socketPort = Number(process.env["SOCKETIO_PORT"] ?? 3003);

@Module()
@UseLayer(socketConnection, new SocketIoServer())
@UseTrpc({ handlers: [TrpcHelloHandler] })
@UseMessaging({
  adapter: socketio({ connection: socketConnection, port: socketPort, events: ["hello"] }),
  handlers: [SocketHelloHandler],
})
export class GreeterModule {}
