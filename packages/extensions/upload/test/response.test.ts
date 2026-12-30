import { Module } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { Response } from "@efkit/schema/http";
import { Effect, Schema, Stream } from "effect";
import { HttpServerResponse } from "effect/http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { platformServices } from "#test-platform";
import type { UploadContext } from "../src/index.js";
import { UploadLifecycle, UseUpload } from "../src/index.js";
import { json } from "./support/response-json.js";
import { sendHandled } from "./support/send-handled.js";
import { send } from "./support/send.js";
import { withHttp } from "./support/with-http.js";

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

async function directory() {
  const path = await mkdtemp(join(tmpdir(), "efkit-use-upload-response-"));
  directories.push(path);
  return path;
}

const file = (name: string) => new File(["abc"], name, { type: "text/plain" });

function form(...names: readonly string[]) {
  const data = new FormData();
  for (const name of names) {
    data.append("files", file(name));
  }
  return data;
}

const text = (response: HttpServerResponse.HttpServerResponse) =>
  Effect.promise(() => HttpServerResponse.toWeb(response).text());

describe("UseUpload responses", () => {
  it("applies the response the module declares below the decorator", async () => {
    const path = await directory();

    @Module()
    @UseUpload("/uploads", { directory: path })
    @Response(Schema.Struct({ files: Schema.Array(Schema.Struct({ name: Schema.String })) }), {
      status: 202,
    })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const response = yield* send(app, "/uploads", form("a.txt"));
          expect(response.status).toBe(202);
          expect(yield* json(response)).toEqual({ files: [{ name: "a.txt" }] });
        }),
      platformServices(),
    );
  });

  it("hands the other multipart fields to a declared model", async () => {
    const path = await directory();

    @Module()
    @UseUpload("/uploads", { directory: path })
    @Response(
      Schema.Struct({
        files: Schema.Array(Schema.Struct({ name: Schema.String })),
        fields: Schema.Record(Schema.String, Schema.String),
      }),
      { status: 201 },
    )
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const data = form("a.txt");
          data.append("caption", "holiday");
          const response = yield* send(app, "/uploads", data);
          expect(yield* json(response)).toEqual({
            files: [{ name: "a.txt" }],
            fields: { caption: "holiday" },
          });
        }),
      platformServices(),
    );
  });

  it("writes a response entry as it is when the declared content type is not JSON", async () => {
    const path = await directory();

    @Middleware()
    class Echo {
      @OnStage(UploadLifecycle, "response")
      name(context: UploadContext) {
        context.files[0]!.response = context.files[0]!.name;
      }
    }

    @Module()
    @UseUpload("/uploads", { directory: path, middleware: [Echo] })
    @Response(Schema.String, { contentType: "text/plain" })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const response = yield* send(app, "/uploads", form("a.txt"));
          expect(response.status).toBe(200);
          expect(response.headers["content-type"]).toBe("text/plain");
          expect(yield* text(response)).toBe("a.txt");
        }),
      platformServices(),
    );
  });

  it("streams a response entry without JSON serialization", async () => {
    const path = await directory();

    @Middleware()
    class Bytes {
      @OnStage(UploadLifecycle, "response")
      content(context: UploadContext) {
        context.files[0]!.response = Stream.make(new Uint8Array([1]), new Uint8Array([2, 3]));
      }
    }

    @Module()
    @UseUpload("/uploads", { directory: path, middleware: [Bytes] })
    @Response(Schema.Uint8Array, { status: 201, contentType: "application/octet-stream" })
    class Root {}

    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const response = yield* send(app, "/uploads", form("a.txt"));
          expect(response.status).toBe(201);
          expect(response.headers["content-type"]).toBe("application/octet-stream");
          const buffer = yield* Effect.promise(() =>
            HttpServerResponse.toWeb(response).arrayBuffer(),
          );
          expect([...new Uint8Array(buffer)]).toEqual([1, 2, 3]);
          const several = yield* sendHandled(app, "/uploads", form("a.txt", "b.txt"));
          expect(several.status).toBe(500);
        }),
      platformServices(),
    );
  });

  it("fails startup when the response is declared above the decorator", async () => {
    const path = await directory();

    @Module()
    @Response(Schema.Struct({ files: Schema.Array(Schema.String) }), { status: 202 })
    @UseUpload("/uploads", { directory: path })
    class Root {}

    await expect(withHttp(Root, () => Effect.void)).rejects.toThrow(/declare @Response below it/);
  });
});
