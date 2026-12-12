import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { FileStorage } from "@efkit/storage";
import { Effect } from "effect";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  LocalUploadStorage,
  UploadLifecycle,
  UseUpload,
  type UseUploadOptions,
} from "../src/index.js";
import { send } from "./support/send.js";
import { withHttp } from "./support/with-http.js";

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

function upload(options: UseUploadOptions) {
  const target = class {};
  UseUpload("/uploads", options)(target);
  return target;
}

describe("UseUpload options", () => {
  it("rejects a route that is not a literal absolute path", () => {
    for (const path of ["uploads", "//uploads", "/up:loads", "/uploads/{id}", "/a/../b"]) {
      expect(() => UseUpload(path, { directory: "." })).toThrow("literal absolute path");
    }
  });

  it("rejects invalid options when the module is decorated", () => {
    const invalid: UseUploadOptions[] = [
      {},
      { directory: "" },
      { adapter: FileStorage, directory: "." },
      { adapter: FileStorage, field: "" },
      { adapter: FileStorage, maxFileSize: 0 },
      { adapter: FileStorage, maxFileSize: 1.5 },
      { adapter: FileStorage, allowedMimeTypes: [""] },
      { adapter: FileStorage, allowedMimeTypes: "image/png" } as never,
    ];
    for (const options of invalid) {
      expect(() => upload(options)).toThrow(TypeError);
    }
    expect(() => upload({ directory: "." })).not.toThrow();
    expect(() => upload({ adapter: LocalUploadStorage })).not.toThrow();
  });

  it("resolves generator options in the declaring module", async () => {
    const path = await mkdtemp(join(tmpdir(), "efkit-use-upload-options-"));
    directories.push(path);
    const Settings = createToken<{ directory: string }>("upload/settings");

    @Module()
    @UseUpload("/uploads", function* () {
      return { directory: (yield* serviceKey(Settings)).directory };
    })
    @UseLayer(Settings, { directory: path })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const data = new FormData();
          data.append("files", new File(["abc"], "a.txt", { type: "text/plain" }));
          const response = yield* send(app, "/uploads", data);
          expect(response.status).toBe(201);
          expect(yield* Effect.promise(() => readdir(path, { recursive: true }))).toHaveLength(2);
        }),
      NodeServices.layer,
    );
  });

  it("rejects middleware or error handlers that arrive through generator options", async () => {
    @Module()
    @UseUpload("/uploads", function* () {
      return { directory: ".", middleware: [] };
    })
    class Root {}

    const failure = await Effect.runPromise(createApplication(Root)).catch(
      (error: unknown) => error,
    );
    expect(String((failure as { cause?: unknown }).cause)).toMatch(/pass them in plain options/);
  });

  it("names the stages of the upload lifecycle", () => {
    expect(UploadLifecycle).toEqual({
      before: ["file-name"],
      after: ["uploaded", "response"],
    });
  });
});
