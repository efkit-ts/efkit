import { UseCli } from "@efkit/cli";
import { Module, UseModule } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { commandErrorHandler } from "./infrastructure/errors/handlers/command-error.handlers.js";
import { FilesystemModule } from "./infrastructure/filesystem/filesystem.module.js";
import { LoggingModule } from "./infrastructure/logging/logging.module.js";
import { CreateModule } from "./modules/create/create.module.js";
import { FeatureAddModule } from "./modules/feature-add/feature-add.module.js";
import { ModuleAddModule } from "./modules/module-add/module-add.module.js";
import { TypeGenerateModule } from "./modules/type-generate/type-generate.module.js";

@Module()
@UseLogger({ adapter: LoggingModule.adapter })
@UseCli({ handlers: [], errorHandlers: [commandErrorHandler()] })
@UseModule(LoggingModule)
@UseModule(FilesystemModule)
@UseModule(CreateModule)
@UseModule(ModuleAddModule)
@UseModule(FeatureAddModule)
@UseModule(TypeGenerateModule)
export class AppModule {}
