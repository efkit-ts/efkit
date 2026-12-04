import { UseCli } from "@efkit/cli";
import { Module } from "@efkit/core";
import { commandErrorHandler } from "../../infrastructure/errors/handlers/command-error.handlers.js";
import { TypeGenerateHandler } from "./presentation/handlers/type-generate.handlers.js";

@Module()
@UseCli({ handlers: [TypeGenerateHandler], errorHandlers: [commandErrorHandler()] })
export class TypeGenerateModule {}
