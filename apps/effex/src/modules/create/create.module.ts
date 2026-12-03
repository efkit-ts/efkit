import { UseCli } from "@effex/cli";
import { Module, UseLayer } from "@effex/core";
import { FileWriter } from "../../contracts/abstracts/file-writer.abstract.js";
import { TemplateRenderer } from "../../contracts/abstracts/template-renderer.abstract.js";
import { commandErrorHandler } from "../../infrastructure/errors/handlers/command-error.handlers.js";
import { CreateService } from "./application/services/create.service.js";
import { CreateHandler } from "./presentation/handlers/create.handlers.js";

@Module()
@UseLayer({
  token: CreateService,
  inject: [FileWriter, TemplateRenderer],
  useFactory: (files: FileWriter, templates: TemplateRenderer) =>
    new CreateService(files, templates),
})
@UseCli({ handlers: [CreateHandler], errorHandlers: [commandErrorHandler()] })
export class CreateModule {}
