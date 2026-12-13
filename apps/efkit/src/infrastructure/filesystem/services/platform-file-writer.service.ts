import type { FileSystem, Path } from "effect";
import { createTwoFilesPatch } from "diff";
import { Effect } from "effect";
import { FileWriter } from "../../../contracts/abstracts/file-writer.abstract.js";

/** Reads and writes through the platform's `FileSystem`, so the runtime is the application's choice. */
export class PlatformFileWriter extends FileWriter {
  constructor(
    private readonly fs: FileSystem.FileSystem,
    private readonly path: Path.Path,
  ) {
    super();
  }

  read(path: string) {
    return this.fs.readFileString(path).pipe(Effect.runPromise);
  }

  exists(path: string) {
    return this.fs.stat(path).pipe(
      Effect.as(true),
      // Only an absent path reads as missing; a permission failure still rejects.
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(false),
      ),
      Effect.runPromise,
    );
  }

  list(path: string) {
    return this.fs.readDirectory(path).pipe(Effect.runPromise);
  }

  async create(path: string, content: string, force: boolean) {
    await this.fs
      .makeDirectory(this.path.dirname(path), { recursive: true })
      .pipe(Effect.runPromise);
    await this.fs
      .writeFileString(path, content, { flag: force ? "w" : "wx" })
      .pipe(Effect.runPromise);
    console.log(`created ${path}`);
  }

  async patch(path: string, content: string) {
    const old = await this.read(path);
    if (old === content) {
      console.log(`unchanged ${path}`);
      return;
    }
    console.log(createTwoFilesPatch(path, path, old, content));
    await this.fs.writeFileString(path, content).pipe(Effect.runPromise);
  }
}
