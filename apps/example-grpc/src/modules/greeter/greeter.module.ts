import { Module } from "@effex/core";
import { UseRpc } from "@effex/rpc";
import { grpcServer } from "@effex/rpc-grpc";
import { SayHelloHandler } from "./presentation/handlers/say-hello.handlers.js";

@Module()
@UseRpc({ namespace: "greeter", server: grpcServer(), handlers: [SayHelloHandler] })
export class GreeterModule {}
