import { Module, UseLayer, createToken } from "@effex/core";
import { UseMessaging } from "@effex/messaging";
import { socketio } from "@effex/messaging-socketio";
import { UseTrpc } from "@effex/rpc-trpc";
import { Server as HttpServer } from "node:http";
import { Server as SocketIoServer } from "socket.io";
import { SocketHelloHandler } from "./presentation/handlers/socket-hello.handlers.js";
import { TrpcHelloHandler } from "./presentation/handlers/trpc-hello.handlers.js";

const trpcConnection = createToken<HttpServer>("trpc-http");
const socketConnection = createToken<SocketIoServer>("socketio");
const trpcPort = createToken<number>("trpc-port");
const socketPort = Number(process.env["SOCKETIO_PORT"] ?? 3003);

@Module()
@UseLayer(trpcConnection, new HttpServer())
@UseLayer({ token: trpcPort, useFactory: () => Number(process.env["TRPC_PORT"] ?? 3001) })
@UseLayer(socketConnection, new SocketIoServer())
@UseTrpc({
  handlers: [TrpcHelloHandler],
  inject: [trpcConnection, trpcPort],
  useFactory: (connection, port) => ({ connection, port }),
})
@UseMessaging({
  adapter: socketio({ connection: socketConnection, port: socketPort, events: ["hello"] }),
  handlers: [SocketHelloHandler],
})
export class GreeterModule {}
