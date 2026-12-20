import type { DatabaseOrm } from "../../../contracts/dtos/scaffold.dto.js";
import { ConnectionCatalog } from "../../../contracts/abstracts/connection-catalog.abstract.js";
import { FileWriter } from "../../../contracts/abstracts/file-writer.abstract.js";
import { PathResolver } from "../../../contracts/abstracts/path-resolver.abstract.js";
import { fromPromise } from "../../../lib/promise.lib.js";

/** A connection marker the scaffolder writes above each connection decorator. */
const marker = /^[ \t]*\/\/ efkit:connection (\S+) (\S+)[ \t]*\r?$/gm;

export class SourceConnectionCatalog extends ConnectionCatalog {
  constructor(
    private readonly files: FileWriter,
    private readonly paths: PathResolver,
  ) {
    super();
  }

  override list(orm: DatabaseOrm) {
    return fromPromise(async () => {
      const module = this.paths.resolve("src/infrastructure/database/database.module.ts");
      if (!(await this.files.exists(module))) {
        return [];
      }
      const names: string[] = [];
      // The marker reads `// efkit:connection <orm> <name>`.
      for (const match of (await this.files.read(module)).matchAll(marker)) {
        if (match[1] === orm) {
          names.push(match[2]!);
        }
      }
      return names;
    });
  }
}
