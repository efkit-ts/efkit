import type { ModuleContext } from "@efkit/core";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createApplication } from "@efkit/app";
import { ClientLifecycle, UseClient } from "@efkit/client";
import { Module, UseLayer, createToken, serviceKey } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { Effect, Stream } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StorageCallContext, StorageClient } from "../src/index.js";
import { storageClient } from "../src/index.js";

const Files = createToken<StorageClient>("files");
const OtherFiles = createToken<StorageClient>("other-files");

function s3() {
  const commands: unknown[] = [];
  const send = vi.spyOn(S3Client.prototype, "send").mockImplementation(async (command: unknown) => {
    commands.push(command);
    if (command instanceof GetObjectCommand) {
      return { Body: { transformToByteArray: async () => new TextEncoder().encode("stored") } };
    }
    return {};
  });
  const destroy = vi.spyOn(S3Client.prototype, "destroy").mockReturnValue();
  return { commands, send, destroy };
}

const bytes = (...chunks: string[]) =>
  Stream.fromIterable(chunks.map((chunk) => new TextEncoder().encode(chunk)));

afterEach(() => vi.restoreAllMocks());

describe("S3 storage client", () => {
  it("stores, reads and deletes objects through the configured bucket and prefix", async () => {
    const { commands, destroy } = s3();
    @Module()
    @UseClient({
      token: Files,
      adapter: storageClient({
        bucket: "dashpage",
        prefix: "assets",
        endpoint: "http://localhost:9000",
        forcePathStyle: true,
        credentials: { accessKeyId: "dashpage", secretAccessKey: "secret" },
      }),
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          const files = module.get(Files);
          expect(yield* files.put("reports/a.txt", "hello", { contentType: "text/plain" })).toBe(
            "reports/a.txt",
          );
          const generated = yield* files.save(bytes("ab", "cd"));
          expect(generated).toMatch(/^assets\/[0-9a-f-]+$/);
          const named = yield* files.saveNamed(bytes("x"), "../photo.png");
          expect(named).toMatch(/^assets\/[0-9a-f-]+\/photo\.png$/);
          expect(new TextDecoder().decode(yield* files.get("reports/a.txt"))).toBe("stored");
          yield* files.delete("reports/a.txt");
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(destroy).toHaveBeenCalledOnce();
    expect(commands).toHaveLength(5);
    expect(commands[0]).toBeInstanceOf(PutObjectCommand);
    expect((commands[0] as PutObjectCommand).input).toMatchObject({
      Bucket: "dashpage",
      Key: "reports/a.txt",
      ContentType: "text/plain",
      ContentLength: 5,
    });
    expect(
      new TextDecoder().decode((commands[0] as PutObjectCommand).input.Body as Uint8Array),
    ).toBe("hello");
    expect((commands[1] as PutObjectCommand).input.Key).toMatch(/^assets\/[0-9a-f-]+$/);
    expect(
      new TextDecoder().decode((commands[1] as PutObjectCommand).input.Body as Uint8Array),
    ).toBe("abcd");
    expect((commands[2] as PutObjectCommand).input.Key).toMatch(/^assets\/[0-9a-f-]+\/photo\.png$/);
    expect(commands[3]).toBeInstanceOf(GetObjectCommand);
    expect(commands[4]).toBeInstanceOf(DeleteObjectCommand);
  });

  it("shares one adapter and leaves an injected S3 client alive", async () => {
    const { destroy } = s3();
    const client = new S3Client({
      region: "us-east-1",
      credentials: { accessKeyId: "test", secretAccessKey: "test" },
    });
    const Settings = createToken<{ bucket: string }>("storage-settings");
    const adapter = storageClient(function* () {
      return { bucket: (yield* serviceKey(Settings)).bucket, client };
    });
    @Module()
    @UseLayer(Settings, { bucket: "shared" })
    @UseClient({ token: Files, adapter })
    @UseClient({ token: OtherFiles, adapter: adapter.token })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          expect(module.get(Files)).toBe(module.get(OtherFiles));
          expect(yield* module.get(Files).put("k", "v")).toBe("k");
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(destroy).not.toHaveBeenCalled();
  });

  it("runs outbound middleware and sends the rewritten key", async () => {
    const { commands } = s3();
    @Middleware()
    class PrefixKey {
      @OnStage(ClientLifecycle, "auth")
      auth(context: StorageCallContext) {
        if (context.request.operation === "put") {
          context.request = { ...context.request, key: `prefixed/${context.request.key}` };
        }
      }
    }
    @Module()
    @UseClient({
      token: Files,
      adapter: storageClient({ bucket: "dashpage", client: new S3Client({ region: "us-east-1" }) }),
      middleware: [PrefixKey],
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return module.get(Files).put("key", "body");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect((commands[0] as PutObjectCommand).input.Key).toBe("prefixed/key");
  });

  it("creates the bucket during startup when requested and tolerates an existing bucket", async () => {
    const { commands, send } = s3();
    @Module()
    @UseClient({
      token: Files,
      adapter: storageClient({
        bucket: "dashpage",
        createBucket: true,
        client: new S3Client({ region: "us-east-1" }),
      }),
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return module.get(Files).put("key", "body");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(commands[0]).toBeInstanceOf(CreateBucketCommand);
    expect((commands[0] as CreateBucketCommand).input.Bucket).toBe("dashpage");

    send.mockRejectedValueOnce(
      Object.assign(new Error("bucket exists"), { name: "BucketAlreadyOwnedByYou" }),
    );
    @Module()
    @UseClient({
      token: Files,
      adapter: storageClient({
        bucket: "dashpage",
        createBucket: true,
        client: new S3Client({ region: "us-east-1" }),
      }),
    })
    class Existing {
      onApplicationExecute(module: ModuleContext) {
        return Effect.sync(() => {
          module.get(Files);
        });
      }
    }
    await Effect.runPromise(createApplication(Existing));
  });

  it("propagates the original S3 failure and rejects an empty bucket", async () => {
    const failure = new Error("S3 unavailable");
    vi.spyOn(S3Client.prototype, "send").mockRejectedValueOnce(failure);
    @Module()
    @UseClient({
      token: Files,
      adapter: storageClient({ bucket: "dashpage", client: new S3Client({ region: "us-east-1" }) }),
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          expect(yield* Effect.flip(module.get(Files).put("key", "body"))).toBe(failure);
        });
      }
    }
    await Effect.runPromise(createApplication(Root));

    @Module()
    @UseClient({
      token: Files,
      adapter: storageClient({ bucket: "", client: new S3Client({ region: "us-east-1" }) }),
    })
    class Invalid {
      onApplicationExecute(module: ModuleContext) {
        return module.get(Files);
      }
    }
    await expect(Effect.runPromise(createApplication(Invalid))).rejects.toThrow(
      "S3 storage bucket must not be empty",
    );
  });
});
