import { UseCli } from "@efkit/cli";
import { Module, UseLayer, serviceKey } from "@efkit/core";
import { FileWriter } from "../../contracts/abstracts/file-writer.abstract.js";
import { PathResolver } from "../../contracts/abstracts/path-resolver.abstract.js";
import { TemplateRenderer } from "../../contracts/abstracts/template-renderer.abstract.js";
import { commandErrorHandler } from "../../infrastructure/errors/handlers/command-error.handlers.js";
import { CreateService } from "./application/services/create.service.js";
import { CreateHandler } from "./presentation/handlers/create.handlers.js";

@Module()
@UseLayer({
  token: CreateService,
  *use() {
    const files = yield* serviceKey(FileWriter);
    const paths = yield* serviceKey(PathResolver);
    const templates = yield* serviceKey(TemplateRenderer);
    return new CreateService(files, paths, templates);
  },
})
@UseCli({ handlers: [CreateHandler], errorHandlers: [commandErrorHandler()] })
export class CreateModule {}
