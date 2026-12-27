import type * as Stream from "effect/Stream";
import { FileStorage } from "@efkit/storage";
import type { UploadStorage } from "../types/upload-storage.js";

/** A `FileStorage` without `saveNamed`: it stores under a name of its own choosing. */
class UnnamedStorage extends FileStorage<unknown> {
  constructor(private readonly files: FileStorage<unknown>) {
    super();
  }

  save(stream: Stream.Stream<Uint8Array, unknown>) {
    return this.files.save(stream);
  }

  saveNamed(stream: Stream.Stream<Uint8Array, unknown>) {
    return this.files.save(stream);
  }
}

/** An adapter as the upload uses it: one with `saveNamed` stores under the selected name, any other stores without it. */
export function uploadStorage(adapter: FileStorage<unknown>): UploadStorage<unknown> {
  return typeof (adapter as Partial<UploadStorage>).saveNamed === "function"
    ? (adapter as UploadStorage<unknown>)
    : new UnnamedStorage(adapter);
}
