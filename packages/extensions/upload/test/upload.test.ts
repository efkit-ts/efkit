import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { FileStorage } from "@efkit/storage";
import { Deferred, Effect, Fiber, Stream } from "effect";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { platformServices } from "#test-platform";
import type { UploadContext } from "../src/index.js";
import type { UploadStorage } from "../src/index.js";
import { UploadLifecycle, UseUpload } from "../src/index.js";
import { json } from "./support/response-json.js";
import { sendHandled } from "./support/send-handled.js";
import { send } from "./support/send.js";
import { withHttp } from "./support/with-http.js";

const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=",
    "base64",
  ),
);

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

async function directory() {
  const path = await mkdtemp(join(tmpdir(), "efkit-use-upload-"));
  directories.push(path);
  return path;
}

/** What a host provides to a request: the local storage reaches Effect's `FileSystem` and `Path` through it. */
const host = platformServices();

type Entry = readonly [field: string, value: string | readonly File[]];

function form(...entries: readonly Entry[]) {
  const data = new FormData();
  for (const [field, value] of entries) {
    for (const item of typeof value === "string" ? [value] : value) {
      data.append(field, item);
    }
  }
  return data;
}

const file = (name: string, content: string | Uint8Array, type = "text/plain") =>
  new File([content as string | Blob], name, { type });

const picture = () => file("picture.png", png, "image/png");

/** The files stored under a directory of `LocalUploadStorage`, each upload in its own subdirectory. */
function stored(path: string) {
  return Effect.promise(async () => (await readdir(path, { recursive: true })).filter(isFile));
}

const isFile = (name: string) => name.includes(sep);

function contents(path: string) {
  return Effect.promise(async () => {
    const files = (await readdir(path, { recursive: true })).filter(isFile);
    return Promise.all(files.map((name) => readFile(join(path, name), "utf8")));
  });
}

function text(stream: Stream.Stream<Uint8Array, unknown>) {
  return Stream.mkString(Stream.decodeText(stream));
}

describe("UseUpload", () => {
  it("streams each file of the field into local storage and answers 201 without the storage key", async () => {
    const path = await directory();

    @Module()
    @UseUpload("/uploads", { directory: path })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const response = yield* send(
            app,
            "/uploads",
            form(
              ["caption", "holiday"],
              ["files", [file("notes.txt", "hello")]],
              ["files", [picture()]],
            ),
          );
          expect(response.status).toBe(201);
          expect(response.headers["content-type"]).toBe("application/json");
          const data = yield* json(response);
          expect(JSON.stringify(data)).not.toContain(path);
          expect(data).toEqual({
            files: [
              { name: "notes.txt", contentType: "text/plain", size: 5 },
              { name: "picture.png", contentType: "image/png", size: png.length },
            ],
          });
          // The request stores both files at once, so the directory order is not fixed.
          const files = yield* stored(path);
          expect(files).toHaveLength(2);
          expect(files).toEqual(
            expect.arrayContaining([
              expect.stringMatching(/notes\.txt$/),
              expect.stringMatching(/picture\.png$/),
            ]),
          );
        }),
      host,
    );
  });

  it("reads only the configured field and rejects a request without it", async () => {
    const path = await directory();

    @Module()
    @UseUpload("/uploads", { directory: path, field: "documents" })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const kept = yield* send(
            app,
            "/uploads",
            form(["files", [file("skipped.txt", "no")]], ["documents", [file("kept.txt", "yes")]]),
          );
          expect(kept.status).toBe(201);
          expect((yield* stored(path)).map((name) => name.split(sep).at(-1))).toEqual(["kept.txt"]);
          const missing = yield* send(app, "/uploads", form(["files", [file("a.txt", "a")]]));
          expect(missing.status).toBe(400);
          expect(yield* json(missing)).toEqual({
            error: { name: "UploadRejected", message: 'No file in field "documents"' },
          });
        }),
      host,
    );
  });

  it("runs UploadLifecycle in order and lets file-name middleware rename the file", async () => {
    const path = await directory();
    const order: string[] = [];

    @Middleware()
    class UploadMiddleware {
      @OnStage(UploadLifecycle, "file-name")
      name(context: UploadContext) {
        order.push(`file-name:${context.files.map((file) => file.name).join(",")}`);
        for (const file of context.files) {
          file.name = "renamed.txt";
        }
      }

      @OnStage(UploadLifecycle, "uploaded")
      uploaded(context: UploadContext) {
        order.push(`uploaded:${context.files.map((file) => file.name).join(",")}`);
      }

      @OnStage(UploadLifecycle, "response")
      response(context: UploadContext) {
        order.push("response");
        for (const file of context.files) {
          file.response = { stored: file.name };
        }
      }
    }

    @Module()
    @UseUpload("/uploads", { directory: path, middleware: [UploadMiddleware] })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const response = yield* send(
            app,
            "/uploads",
            form(["files", [file("original.txt", "abc")]]),
          );
          expect(order).toEqual(["file-name:original.txt", "uploaded:renamed.txt", "response"]);
          expect(yield* json(response)).toEqual({ files: [{ stored: "renamed.txt" }] });
          expect((yield* stored(path)).map((name) => name.split(sep).at(-1))).toEqual([
            "renamed.txt",
          ]);
          expect(yield* contents(path)).toEqual(["abc"]);
        }),
      host,
    );
  });

  it("runs every stage once for a multi-file request with fields and lets response shape every file", async () => {
    const path = await directory();
    const seen: string[] = [];

    @Middleware()
    class MultiFile {
      @OnStage(UploadLifecycle, "file-name")
      name(context: UploadContext) {
        seen.push(`file-name:${context.files.length}`);
        for (const file of context.files) {
          file.name = `stored-${file.name}`;
        }
      }

      @OnStage(UploadLifecycle, "uploaded")
      uploaded(context: UploadContext) {
        seen.push(`uploaded:${context.files.map((file) => file.name).join(",")}`);
        seen.push(`caption:${String(context.fields.caption)}`);
        for (const file of context.files) {
          expect(file.key).toBeTruthy();
        }
      }

      @OnStage(UploadLifecycle, "response")
      response(context: UploadContext) {
        seen.push(`response:${context.files.length}`);
        context.files.forEach((file, index) => {
          file.response = { name: file.name, index };
        });
      }
    }

    @Module()
    @UseUpload("/uploads", { directory: path, middleware: [MultiFile] })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const response = yield* send(
            app,
            "/uploads",
            form(["caption", "holiday"], ["files", [file("a.txt", "a"), file("b.txt", "b")]]),
          );
          expect(response.status).toBe(201);
          expect(seen).toEqual([
            "file-name:2",
            "uploaded:stored-a.txt,stored-b.txt",
            "caption:holiday",
            "response:2",
          ]);
          expect(yield* json(response)).toEqual({
            files: [
              { name: "stored-a.txt", index: 0 },
              { name: "stored-b.txt", index: 1 },
            ],
          });
        }),
      host,
    );
  });

  it("resolves the adapter token in the declaring module and passes it the selected name", async () => {
    const saved: [name: string, content: string][] = [];
    const Settings = createToken<{ prefix: string }>("upload/settings");

    class MemoryStorage extends FileStorage implements UploadStorage {
      constructor(private readonly prefix: string) {
        super();
      }

      save(stream: Stream.Stream<Uint8Array, unknown>) {
        return this.saveNamed(stream, "unnamed");
      }

      saveNamed(stream: Stream.Stream<Uint8Array, unknown>, name: string) {
        return Effect.map(text(stream), (content) => {
          saved.push([name, content]);
          return `${this.prefix}/${name}`;
        });
      }
    }

    class PlainStorage extends FileStorage {
      save(stream: Stream.Stream<Uint8Array, unknown>) {
        return Effect.map(text(stream), (content) => {
          saved.push(["(no name)", content]);
          return "plain";
        });
      }
    }

    @Middleware()
    class Rename {
      @OnStage(UploadLifecycle, "file-name")
      name(context: UploadContext) {
        context.files[0]!.name = "chosen.txt";
      }
    }

    @Module()
    @UseUpload("/plain", { adapter: PlainStorage })
    @UseUpload("/named", { adapter: MemoryStorage, middleware: [Rename] })
    @UseLayer(Settings, { prefix: "memory" })
    @UseLayer({
      token: MemoryStorage,
      *use() {
        return new MemoryStorage((yield* serviceKey(Settings)).prefix);
      },
    })
    @UseLayer(PlainStorage)
    class Root {}

    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const named = yield* send(app, "/named", form(["files", [file("a.txt", "A")]]));
        expect(yield* json(named)).toEqual({
          files: [{ name: "chosen.txt", contentType: "text/plain", size: 1 }],
        });
        const plain = yield* send(app, "/plain", form(["files", [file("b.txt", "B")]]));
        expect(plain.status).toBe(201);
        expect(saved).toEqual([
          ["chosen.txt", "A"],
          ["(no name)", "B"],
        ]);
      }),
    );
  });

  it("answers 413 for a file over maxFileSize and rolls back the earlier files", async () => {
    const path = await directory();

    @Module()
    @UseUpload("/uploads", { directory: path, maxFileSize: 3 })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const response = yield* send(
            app,
            "/uploads",
            form(["files", [file("small.txt", "abc")]], ["files", [file("large.txt", "abcd")]]),
          );
          expect(response.status).toBe(413);
          expect(yield* json(response)).toEqual({
            error: { name: "UploadRejected", message: "Upload exceeds maximum file size" },
          });
          expect(yield* stored(path)).toEqual([]);
        }),
      host,
    );
  });

  it("detects file types only for an allowlist and answers 415 for another type", async () => {
    const path = await directory();

    @Module()
    @UseUpload("/any", { directory: path })
    @UseUpload("/limited", { directory: path, allowedMimeTypes: ["image/png"] })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const accepted = yield* send(app, "/limited", form(["files", [picture()]]));
          expect(yield* json(accepted)).toEqual({
            files: [
              {
                name: "picture.png",
                contentType: "image/png",
                size: png.length,
                detectedMimeType: "image/png",
              },
            ],
          });
          const rejected = yield* send(
            app,
            "/limited",
            form(["files", [file("notes.txt", "text")]]),
          );
          expect(rejected.status).toBe(415);
          expect(yield* json(rejected)).toEqual({
            error: { name: "UploadRejected", message: "Upload file type is not allowed" },
          });
          const unrestricted = yield* send(
            app,
            "/any",
            form(["files", [file("notes.txt", "text")]]),
          );
          expect(yield* json(unrestricted)).toEqual({
            files: [{ name: "notes.txt", contentType: "text/plain", size: 4 }],
          });
        }),
      host,
    );
  });

  it("rolls the request back when the uploaded or the response stage fails", async () => {
    for (const stage of ["uploaded", "response"] as const) {
      const path = await directory();
      const outcomes: string[] = [];

      @Middleware()
      class Failing {
        @OnStage(UploadLifecycle, "uploaded")
        uploaded() {
          if (stage !== "uploaded") {
            return;
          }
          outcomes.push("uploaded");
          return Effect.fail("uploaded failed");
        }

        @OnStage(UploadLifecycle, "response")
        response() {
          if (stage !== "response") {
            return;
          }
          outcomes.push("response");
          return Effect.fail("response failed");
        }
      }

      @Module()
      @UseUpload("/uploads", { directory: path, middleware: [Failing] })
      class Root {}

      await withHttp(
        Root,
        (app) =>
          Effect.gen(function* () {
            const response = yield* sendHandled(
              app,
              "/uploads",
              form(["files", [file("a.txt", "a"), file("b.txt", "b")]]),
            );
            expect(response.status).toBe(500);
            expect(outcomes).toEqual([stage]);
            expect(yield* stored(path)).toEqual([]);
          }),
        host,
      );
    }
  });

  it("rolls the request back when it is interrupted", async () => {
    const path = await directory();
    const saved = await Effect.runPromise(Deferred.make<void>());

    @Middleware()
    class Blocking {
      @OnStage(UploadLifecycle, "uploaded")
      block() {
        return Effect.andThen(Deferred.succeed(saved, undefined), Effect.never);
      }
    }

    @Module()
    @UseUpload("/uploads", { directory: path, middleware: [Blocking] })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const request = yield* Effect.forkScoped(
            send(app, "/uploads", form(["files", [file("a.txt", "a")]])),
          );
          yield* Deferred.await(saved);
          yield* Fiber.interrupt(request);
          expect(yield* stored(path)).toEqual([]);
        }),
      host,
    );
  });
});
