import { UseCli } from "@effex/cli";
import { Module } from "@effex/core";
import { commandErrorHandler } from "../../infrastructure/errors/handlers/command-error.handlers.js";
import { ModuleAddHandler } from "./presentation/handlers/module-add.handlers.js";

@Module()
@UseCli({ handlers: [ModuleAddHandler], errorHandlers: [commandErrorHandler()] })
export class ModuleAddModule {}
