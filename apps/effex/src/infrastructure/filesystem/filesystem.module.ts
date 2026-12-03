import { Module, UseLayer } from "@effex/core";
import { CapabilitySelector } from "../../contracts/abstracts/capability-selector.abstract.js";
import { FileWriter } from "../../contracts/abstracts/file-writer.abstract.js";
import { Installer } from "../../contracts/abstracts/installer.abstract.js";
import { ModuleScaffolder } from "../../contracts/abstracts/module-scaffolder.abstract.js";
import { Prompter } from "../../contracts/abstracts/prompter.abstract.js";
import { SchemaSource } from "../../contracts/abstracts/schema-source.abstract.js";
import { TemplateRenderer } from "../../contracts/abstracts/template-renderer.abstract.js";
import { TypeGenerator } from "../../contracts/abstracts/type-generator.abstract.js";
import { TerminalCapabilitySelector } from "../prompts/services/capability-selector.service.js";
import { TerminalPrompter } from "../prompts/services/choose.service.js";
import { TemplateModuleScaffolder } from "../scaffolding/services/module-scaffolder.service.js";
import { DefaultTypeGenerator } from "../schemas/services/default-type-generator.service.js";
import { NodeSchemaSource } from "../schemas/services/node-schema-source.service.js";
import { PlopRenderer } from "../templates/services/plop-renderer.service.js";
import { NodeFileWriter } from "./services/node-file-writer.service.js";
import { PackageInstaller } from "./services/package-installer.service.js";

@Module({ visibility: "global" })
@UseLayer({ token: FileWriter, useClass: NodeFileWriter })
@UseLayer({ token: TemplateRenderer, useClass: PlopRenderer })
@UseLayer({ token: Installer, useClass: PackageInstaller })
@UseLayer({ token: Prompter, useClass: TerminalPrompter })
@UseLayer({
  token: CapabilitySelector,
  inject: [Prompter],
  useFactory: (prompter: Prompter) => new TerminalCapabilitySelector(prompter),
})
@UseLayer({
  token: ModuleScaffolder,
  inject: [FileWriter, TemplateRenderer, Installer],
  useFactory: (files: FileWriter, templates: TemplateRenderer, installer: Installer) =>
    new TemplateModuleScaffolder(files, templates, installer),
})
@UseLayer({ token: SchemaSource, useFactory: () => new NodeSchemaSource() })
@UseLayer({
  token: TypeGenerator,
  inject: [SchemaSource, FileWriter],
  useFactory: (source: SchemaSource, files: FileWriter) => new DefaultTypeGenerator(source, files),
})
export class FilesystemModule {}
