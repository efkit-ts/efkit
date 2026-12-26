import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { FileStorage } from "../contracts/abstracts/file-storage.js";

export class LocalFileStorage extends FileStorage<FileSystem.FileSystem | Path.Path> {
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
        fs.makeTempDirectory({ directory, prefix: "efkit-upload-" }),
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
