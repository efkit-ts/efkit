import { UseCli } from "@efkit/cli";
import { Module, UseLayer } from "@efkit/core";
import { commandErrorHandler } from "../../infrastructure/errors/handlers/command-error.handlers.js";
import { ModuleAddHandler } from "./presentation/handlers/module-add.handlers.js";
import { ResolveDatabaseOptions } from "./presentation/handlers/resolve-database-options.handlers.js";
import { ResolveModuleOptions } from "./presentation/handlers/resolve-module-options.handlers.js";
import { ScaffoldModule } from "./presentation/handlers/scaffold-module.handlers.js";

@Module()
@UseLayer(ResolveModuleOptions)
@UseLayer(ResolveDatabaseOptions)
@UseLayer(ScaffoldModule)
@UseCli({ handlers: [ModuleAddHandler], errorHandlers: [commandErrorHandler()] })
export class ModuleAddModule {}
