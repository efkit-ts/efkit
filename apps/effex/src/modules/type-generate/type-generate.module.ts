import { UseCli } from "@effex/cli";
import { Module } from "@effex/core";
import { commandErrorHandler } from "../../infrastructure/errors/handlers/command-error.handlers.js";
import { TypeGenerateHandler } from "./presentation/handlers/type-generate.handlers.js";

@Module()
@UseCli({ handlers: [TypeGenerateHandler], errorHandlers: [commandErrorHandler()] })
export class TypeGenerateModule {}
