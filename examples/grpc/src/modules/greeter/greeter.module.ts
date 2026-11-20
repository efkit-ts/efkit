import { Module } from "@effex/core";
import { UseGrpc } from "@effex/grpc";
import { SayHelloHandler } from "./presentation/handlers/say-hello.handlers.js";

@Module()
@UseGrpc({ handlers: [SayHelloHandler] })
export class GreeterModule {}
