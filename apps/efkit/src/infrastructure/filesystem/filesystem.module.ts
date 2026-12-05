import { Module, UseLayer, serviceKey } from "@efkit/core";
import { CapabilitySelector } from "../../contracts/abstracts/capability-selector.abstract.js";
import { ConnectionCatalog } from "../../contracts/abstracts/connection-catalog.abstract.js";
import { FileWriter } from "../../contracts/abstracts/file-writer.abstract.js";
import { Installer } from "../../contracts/abstracts/installer.abstract.js";
import { ModuleScaffolder } from "../../contracts/abstracts/module-scaffolder.abstract.js";
import { Prompter } from "../../contracts/abstracts/prompter.abstract.js";
import { SchemaSource } from "../../contracts/abstracts/schema-source.abstract.js";
import { TemplateRenderer } from "../../contracts/abstracts/template-renderer.abstract.js";
import { TypeGenerator } from "../../contracts/abstracts/type-generator.abstract.js";
import { TerminalCapabilitySelector } from "../prompts/services/capability-selector.service.js";
import { TerminalPrompter } from "../prompts/services/choose.service.js";
import { SourceConnectionCatalog } from "../scaffolding/services/connection-catalog.service.js";
import { TemplateModuleScaffolder } from "../scaffolding/services/module-scaffolder.service.js";
import { DefaultTypeGenerator } from "../schemas/services/default-type-generator.service.js";
import { NodeSchemaSource } from "../schemas/services/node-schema-source.service.js";
import { PlopRenderer } from "../templates/services/plop-renderer.service.js";
import { NodeFileWriter } from "./services/node-file-writer.service.js";
import { PackageInstaller } from "./services/package-installer.service.js";

@Module({ visibility: "global" })
@UseLayer({ token: FileWriter, use: NodeFileWriter })
@UseLayer({ token: TemplateRenderer, use: PlopRenderer })
@UseLayer({ token: Installer, use: PackageInstaller })
@UseLayer({ token: Prompter, use: TerminalPrompter })
@UseLayer({
  token: CapabilitySelector,
  *use() {
    return new TerminalCapabilitySelector(yield* serviceKey(Prompter));
  },
})
@UseLayer({
  token: ModuleScaffolder,
  *use() {
    const files = yield* serviceKey(FileWriter);
    const templates = yield* serviceKey(TemplateRenderer);
    const installer = yield* serviceKey(Installer);
    return new TemplateModuleScaffolder(files, templates, installer);
  },
})
@UseLayer({
  token: ConnectionCatalog,
  *use() {
    const files = yield* serviceKey(FileWriter);
    return new SourceConnectionCatalog(files);
  },
})
@UseLayer({
  token: SchemaSource,
  *use() {
    return new NodeSchemaSource();
  },
})
@UseLayer({
  token: TypeGenerator,
  *use() {
    const source = yield* serviceKey(SchemaSource);
    const files = yield* serviceKey(FileWriter);
    return new DefaultTypeGenerator(source, files);
  },
})
export class FilesystemModule {}
