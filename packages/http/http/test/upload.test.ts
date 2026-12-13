import { NodeServices } from "@effect/platform-node";
import * as storage from "@efkit/storage";
import { Cause, Deferred, Effect, Exit, Fiber, Stream } from "effect";
import { HttpServerRequest } from "effect/http";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LocalFileStorage, MultipartUploads, type UploadLimits } from "../src/index.js";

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
  const directory = await mkdtemp(join(tmpdir(), "efkit-upload-test-"));
  directories.push(directory);
  return { directory, storage: new LocalFileStorage(directory), uploads: new MultipartUploads() };
}

async function request(form: FormData, chunkSize?: number) {
  const encoded = new Request("http://localhost/upload", { method: "POST", body: form });
  const body = await encoded.arrayBuffer();
  const contentType = encoded.headers.get("content-type")!;
  if (chunkSize !== undefined) {
    const bytes = new Uint8Array(body);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < bytes.length; offset += chunkSize) {
          controller.enqueue(bytes.subarray(offset, offset + chunkSize));
        }
        controller.close();
      },
    });
    const options: RequestInit & { duplex: "half" } = {
      method: "POST",
      body: stream,
      duplex: "half",
      headers: { "content-type": contentType },
    };
    return HttpServerRequest.fromWeb(new Request("http://localhost/upload", options));
  }
  return HttpServerRequest.fromWeb(
    new Request("http://localhost/upload", {
      method: "POST",
      body,
      headers: { "content-type": contentType },
    }),
  );
}

describe("multipart uploads", () => {
  it("re-exports the same storage classes as the storage package", () => {
    expect(LocalFileStorage).toBe(storage.LocalFileStorage);
    expect(new LocalFileStorage(".")).toBeInstanceOf(storage.FileStorage);
  });

  it("streams a multipart file through a custom storage implementation", async () => {
    const chunks: Uint8Array[] = [];
    class CustomStorage extends storage.FileStorage {
      save(stream: Stream.Stream<Uint8Array, unknown>) {
        return Stream.runForEach(stream, (chunk) =>
          Effect.sync(() => {
            chunks.push(chunk);
          }),
        ).pipe(Effect.as("custom-key"));
      }
    }
    const form = new FormData();
    form.append("file", new Blob([png]), "picture.png");
    const incoming = await request(form, 3);
    const result = await Effect.runPromise(
      new MultipartUploads().process({
        parts: incoming.multipartStream,
        storage: new CustomStorage(),
      }),
    );
    expect(result.files[0]?.key).toBe("custom-key");
    expect(Buffer.concat(chunks)).toEqual(Buffer.from(png));
  });
  it("rolls back local storage when its enclosing scope fails", async () => {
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
  it("streams files with detected MIME and preserves repeated fields", async () => {
    const { directory, storage, uploads } = await setup();
    const form = new FormData();
    form.append("tag", "one");
    form.append("file", new Blob([png], { type: "application/octet-stream" }), "../picture.txt");
    form.append("tag", "two");
    const incoming = await request(form, 3);
    const result = await Effect.runPromise(
      uploads
        .process({
          parts: incoming.multipartStream,
          storage,
          limits: { maxFiles: 1, maxFileSize: png.length, allowedMimeTypes: ["image/png"] },
        })
        .pipe(Effect.provide(NodeServices.layer)),
    );
    expect(result.fields).toEqual({ tag: ["one", "two"] });
    expect(result.files).toHaveLength(1);
    const file = result.files[0];
    expect(file).toMatchObject({
      field: "file",
      contentType: "application/octet-stream",
      detectedMimeType: "image/png",
    });
    expect(file?.key.startsWith(directory)).toBe(true);
    expect(await readFile(file!.key)).toEqual(Buffer.from(png));
    expect(await readdir(directory)).toHaveLength(1);
  });

  it("rolls back earlier files when a later MIME check or count limit fails", async () => {
    const { directory, storage, uploads } = await setup();
    const rejections: [UploadLimits, string][] = [
      [{ allowedMimeTypes: ["image/png"] }, "Upload file type is not allowed"],
      [{ maxFiles: 1 }, "Upload exceeds maximum file count"],
    ];
    for (const [limits, message] of rejections) {
      const form = new FormData();
      form.append("file", new Blob([png]), "first.png");
      form.append("file", new Blob(["not an image"], { type: "image/png" }), "second.png");
      const incoming = await request(form);
      const exit = await Effect.runPromise(
        uploads
          .process({ parts: incoming.multipartStream, storage, limits })
          .pipe(Effect.provide(NodeServices.layer), Effect.exit),
      );
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        expect(Cause.squash(exit.cause)).toMatchObject({ _tag: "UploadRejected", message });
      }
      expect(await readdir(directory)).toEqual([]);
    }
  });

  it("removes a partially written file when a streaming limit is exceeded", async () => {
    const { directory, storage, uploads } = await setup();
    const form = new FormData();
    form.append("file", new Blob([png]), "large.png");
    const incoming = await request(form);
    const exit = await Effect.runPromise(
      uploads
        .process({
          parts: incoming.multipartStream,
          storage,
          limits: { maxFileSize: png.length - 1 },
        })
        .pipe(Effect.provide(NodeServices.layer), Effect.exit),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Cause.squash(exit.cause)).toMatchObject({
        _tag: "UploadRejected",
        message: "Upload exceeds maximum file size",
      });
    }
    expect(await readdir(directory)).toEqual([]);
  });

  it("rolls back uploaded files when processing is interrupted", async () => {
    const { directory, uploads } = await setup();
    const form = new FormData();
    form.append("file", new Blob([png]), "first.png");
    const incoming = await request(form);
    await Effect.runPromise(
      Effect.gen(function* () {
        const saved = yield* Deferred.make<void>();
        class SignallingStorage extends LocalFileStorage {
          override save(stream: Stream.Stream<Uint8Array, unknown>) {
            return super.save(stream).pipe(Effect.tap(() => Deferred.succeed(saved, undefined)));
          }
        }
        const fiber = yield* uploads
          .process({
            parts: Stream.concat(incoming.multipartStream, Stream.never),
            storage: new SignallingStorage(directory),
          })
          .pipe(Effect.forkChild);
        yield* Deferred.await(saved);
        yield* Fiber.interrupt(fiber);
      }).pipe(Effect.provide(NodeServices.layer)),
    );
    expect(await readdir(directory)).toEqual([]);
  });
});
