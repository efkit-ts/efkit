import { FileStorage, LocalFileStorage } from "@efkit/storage";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import type { UploadStorage } from "../types/upload-storage.js";
import { fileName } from "../lib/file-name.js";

/**
 * Local storage over a trusted, existing directory. Each upload is written to
 * `LocalFileStorage`'s own subdirectory, so equal names never collide, and is
 * renamed to the selected name reduced to a plain file name. The returned key
 * is a local path.
 */
export class LocalUploadStorage
  extends FileStorage<FileSystem.FileSystem | Path.Path>
  implements UploadStorage<FileSystem.FileSystem | Path.Path>
{
  readonly #files: LocalFileStorage;

  constructor(directory: string) {
    super();
    this.#files = new LocalFileStorage(directory);
  }

  save(stream: Stream.Stream<Uint8Array, unknown>) {
    return this.#files.save(stream);
  }

  saveNamed(stream: Stream.Stream<Uint8Array, unknown>, name: string) {
    const files = this.#files;
    const target = fileName(name);
    return Effect.gen(function* () {
      const file = yield* files.save(stream);
      if (target === "file") {
        return file;
      }
      const path = yield* Path.Path;
      const named = path.join(path.dirname(file), target);
      yield* (yield* FileSystem.FileSystem).rename(file, named);
      return named;
    });
  }
}
