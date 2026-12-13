import { Module, UseLayer, serviceKey } from "@efkit/core";
import { FileSystem, Path } from "effect";
import { CapabilitySelector } from "../../contracts/abstracts/capability-selector.abstract.js";
import { ConnectionCatalog } from "../../contracts/abstracts/connection-catalog.abstract.js";
import { FileWriter } from "../../contracts/abstracts/file-writer.abstract.js";
import { Installer } from "../../contracts/abstracts/installer.abstract.js";
import { ModuleScaffolder } from "../../contracts/abstracts/module-scaffolder.abstract.js";
import { PathResolver } from "../../contracts/abstracts/path-resolver.abstract.js";
import { Prompter } from "../../contracts/abstracts/prompter.abstract.js";
import { SchemaSource } from "../../contracts/abstracts/schema-source.abstract.js";
import { TemplateRenderer } from "../../contracts/abstracts/template-renderer.abstract.js";
import { TypeGenerator } from "../../contracts/abstracts/type-generator.abstract.js";
import { TerminalCapabilitySelector } from "../prompts/services/capability-selector.service.js";
import { TerminalPrompter } from "../prompts/services/choose.service.js";
import { SourceConnectionCatalog } from "../scaffolding/services/connection-catalog.service.js";
import { TemplateModuleScaffolder } from "../scaffolding/services/module-scaffolder.service.js";
import { DefaultTypeGenerator } from "../schemas/services/default-type-generator.service.js";
import { PlatformSchemaSource } from "../schemas/services/platform-schema-source.service.js";
import { PlopRenderer } from "../templates/services/plop-renderer.service.js";
import { PackageInstaller } from "./services/package-installer.service.js";
import { PlatformFileWriter } from "./services/platform-file-writer.service.js";
import { PlatformPathResolver } from "./services/platform-path-resolver.service.js";

@Module({ visibility: "global" })
@UseLayer({
  token: FileWriter,
  *use() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return new PlatformFileWriter(fs, path);
  },
})
@UseLayer({
  token: PathResolver,
  *use() {
    return new PlatformPathResolver(yield* Path.Path);
  },
})
@UseLayer({
  token: TemplateRenderer,
  *use() {
    return new PlopRenderer(yield* FileSystem.FileSystem, yield* Path.Path);
  },
})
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
    const paths = yield* serviceKey(PathResolver);
    const templates = yield* serviceKey(TemplateRenderer);
    const installer = yield* serviceKey(Installer);
    return new TemplateModuleScaffolder(files, paths, templates, installer);
  },
})
@UseLayer({
  token: ConnectionCatalog,
  *use() {
    const files = yield* serviceKey(FileWriter);
    const paths = yield* serviceKey(PathResolver);
    return new SourceConnectionCatalog(files, paths);
  },
})
@UseLayer({
  token: SchemaSource,
  *use() {
    return new PlatformSchemaSource(yield* FileSystem.FileSystem);
  },
})
@UseLayer({
  token: TypeGenerator,
  *use() {
    const source = yield* serviceKey(SchemaSource);
    const files = yield* serviceKey(FileWriter);
    return new DefaultTypeGenerator(source, files, yield* Path.Path);
  },
})
export class FilesystemModule {}
