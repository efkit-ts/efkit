import { Effect, Exit, FileSystem, Path, Stream } from "effect";
import { UploadStorage } from "../contracts/abstracts/upload-storage.js";

export class FileStorage extends UploadStorage<FileSystem.FileSystem | Path.Path> {
  constructor(private readonly directory: string) {
    super();
    if (!directory) {
      throw new TypeError("Upload directory must not be empty");
    }
  }

  save(stream: Stream.Stream<Uint8Array, unknown>) {
    const root = this.directory;
    return Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = path.resolve(root);
      const uploadDirectory = yield* Effect.acquireRelease(
        fs.makeTempDirectory({ directory, prefix: "effex-upload-" }),
        (name, exit) =>
          Exit.isFailure(exit)
            ? Effect.gen(function* () {
                yield* fs.remove(path.join(name, "file"), { force: true });
                yield* fs.remove(name, { recursive: true });
              }).pipe(Effect.orDie)
            : Effect.void,
      );
      const file = path.join(uploadDirectory, "file");
      yield* Stream.run(stream, fs.sink(file, { mode: 0o600 }));
      return file;
    });
  }
}
