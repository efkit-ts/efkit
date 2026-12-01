import { Module } from "@effex/core";
import { UseGrpc } from "@effex/rpc-grpc";
import { ServerCredentials } from "@grpc/grpc-js";
import { SayHelloHandler } from "./presentation/handlers/say-hello.handlers.js";

@Module()
@UseGrpc({
  address: `127.0.0.1:${process.env["GRPC_PORT"] ?? "50051"}`,
  credentials: ServerCredentials.createInsecure(),
  handlers: [SayHelloHandler],
})
export class GreeterModule {}
