import { UseCli } from "@efkit/cli";
import { Module } from "@efkit/core";
import { commandErrorHandler } from "../../infrastructure/errors/handlers/command-error.handlers.js";
import { ModuleAddHandler } from "./presentation/handlers/module-add.handlers.js";

@Module()
@UseCli({ handlers: [ModuleAddHandler], errorHandlers: [commandErrorHandler()] })
export class ModuleAddModule {}
