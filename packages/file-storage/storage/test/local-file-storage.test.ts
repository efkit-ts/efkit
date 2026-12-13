import { NodeServices } from "@effect/platform-node";
import { LocalFileStorage } from "@efkit/storage";
import { Cause, Effect, Exit, Stream } from "effect";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const directories: string[] = [];
const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=",
    "base64",
  ),
);

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "efkit-storage-test-"));
  directories.push(directory);
  return { directory, storage: new LocalFileStorage(directory) };
}

describe("LocalFileStorage", () => {
  it("rejects an empty directory", () => {
    expect(() => new LocalFileStorage("")).toThrow("Upload directory must not be empty");
  });

  it("streams a file into a private subdirectory and keeps it on success", async () => {
    const { directory, storage } = await setup();
    const key = await Effect.runPromise(
      Effect.scoped(storage.save(Stream.make(png.subarray(0, 20), png.subarray(20)))).pipe(
        Effect.provide(NodeServices.layer),
      ),
    );
    expect(await readFile(key)).toEqual(Buffer.from(png));
    const entries = await readdir(directory);
    expect(entries).toHaveLength(1);
    expect(key.startsWith(join(directory, entries[0]!))).toBe(true);
  });

  it("removes the file and its directory when the enclosing scope fails", async () => {
    const { directory, storage } = await setup();
    const exits: string[] = [];
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* Effect.addFinalizer((exit) =>
            Effect.sync(() => {
              exits.push(exit._tag);
            }),
          );
          yield* storage.save(Stream.succeed(png));
          return yield* Effect.fail("failed");
        }),
      ).pipe(Effect.provide(NodeServices.layer), Effect.exit),
    );
    expect(Exit.isFailure(result)).toBe(true);
    if (Exit.isFailure(result)) {
      expect(Cause.squash(result.cause)).toBe("failed");
    }
    expect(exits).toEqual(["Failure"]);
    expect(await readdir(directory)).toEqual([]);
  });

  it("removes a partially written file when the stream fails", async () => {
    const { directory, storage } = await setup();
    const failure = new Error("stream failed");
    const exit = await Effect.runPromise(
      storage
        .save(
          Stream.make(png.subarray(0, 20), png.subarray(20)).pipe(
            Stream.concat(Stream.fail(failure)),
          ),
        )
        .pipe(Effect.scoped, Effect.provide(NodeServices.layer), Effect.exit),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Cause.squash(exit.cause)).toBe(failure);
    }
    expect(await readdir(directory)).toEqual([]);
  });
});
