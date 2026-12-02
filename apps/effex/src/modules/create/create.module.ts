import { UseCli } from "@effex/cli";
import { Module, UseLayer } from "@effex/core";
import { commandErrorHandler } from "../../infrastructure/errors/handlers/command-error.handlers.js";
import { CreateService } from "./application/services/create.service.js";
import { CreateHandler } from "./presentation/handlers/create.handlers.js";

@Module()
@UseLayer(CreateService)
@UseCli({ handlers: [CreateHandler], errorHandlers: [commandErrorHandler()] })
export class CreateModule {}
