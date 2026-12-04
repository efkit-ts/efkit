import { Module } from "@efkit/core";
import { UseGrpc } from "@efkit/rpc-grpc";
import { ServerCredentials } from "@grpc/grpc-js";
import { SayHelloHandler } from "./presentation/handlers/say-hello.handlers.js";

export interface GreeterSettings {
  readonly port: number;
}

export function createGreeterModule(settings: GreeterSettings) {
  @Module()
  @UseGrpc({
    address: `127.0.0.1:${settings.port}`,
    credentials: ServerCredentials.createInsecure(),
    handlers: [SayHelloHandler],
  })
  class GreeterModule {}
  return GreeterModule;
}
