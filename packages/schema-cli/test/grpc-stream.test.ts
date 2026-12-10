import type { GrpcStreamContext, GrpcStreamEventHandler } from "@efkit/rpc-grpc";
import type { ClientWritableStream, ServiceError } from "@grpc/grpc-js";
import { NodeServices } from "@effect/platform-node";
import { Module, serviceKey, UseLayer } from "@efkit/core";
import { UseRpc } from "@efkit/rpc";
import { Stream, Unary, defineMessage, grpcServer } from "@efkit/rpc-grpc";
import { Payload, Response } from "@efkit/schema/grpc";
import { LocalFileStorage } from "@efkit/storage";
import { Client, Metadata, ServerCredentials, credentials, status } from "@grpc/grpc-js";
import { Deferred, Effect, Stream as EffectStream } from "effect";
import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, afterAll, describe, expect, it } from "vitest";
import { protoFilesFromGraph } from "./proto-files.js";
import { protoMethod } from "./proto-method.test-helper.js";
import { runApplication } from "./run-application.test-helper.js";

const Chunk = defineMessage({
  name: "Chunk",
  fields: { data: { number: 1, type: "bytes" } },
});
const Done = defineMessage({
  name: "Done",
  fields: { size: { number: 1, type: "uint32" } },
});
const Upload = { service: "files.v1.Uploader", rpc: "Upload", stream: true } as const;
const path = "/files.v1.Uploader/Upload";
type Method = ReturnType<typeof protoMethod>;
type Call = ClientWritableStream<{ data: Uint8Array }>;

// One definition; each application reads a fresh socket when its provider runs.
const sockets = mkdtempSync(join(tmpdir(), "efkit-grpc-stream-"));
afterAll(() => rmSync(sockets, { recursive: true, force: true }));
let listener = 0;
const server = grpcServer(function* () {
  const address = `unix:${join(sockets, `server-${listener++}.sock`)}`;
  yield* Effect.sync(() => (addresses.push(address), undefined));
  return { address, credentials: ServerCredentials.createInsecure() };
});
const addresses: string[] = [];

type Reply = { reply?: Buffer; error?: ServiceError };

/** Opens the client stream; `done` settles with the single reply. */
function openStream(
  client: Client,
  method: Method,
  done: (error: ServiceError | null, reply?: Buffer) => void,
): Call {
  return client.makeClientStreamRequest(
    path,
    method.requestSerialize as (value: { data: Uint8Array }) => Buffer,
    (bytes: Buffer) => bytes,
    new Metadata(),
    { deadline: Date.now() + 3000 },
    done,
  );
}

/** Opens the client stream, writes every chunk, and settles with the single reply. */
function open(client: Client, method: Method, chunks: readonly Uint8Array[]) {
  let cancel = () => {};
  const result = new Promise<Reply>((resolve) => {
    const call = openStream(client, method, (error, reply) =>
      resolve(error ? { error } : { reply: reply as Buffer }),
    );
    for (const chunk of chunks) {
      call.write({ data: chunk });
    }
    call.end();
    cancel = () => call.cancel();
  });
  return { result, cancel: () => cancel() };
}

const decode = (method: Method, reply?: Buffer) =>
  reply === undefined ? undefined : (method.responseDeserialize(reply) as { size: number });

async function serveWithClient(
  root: Parameters<typeof protoFilesFromGraph>[0],
  run: (client: Client, method: Method) => Promise<void>,
) {
  const method = protoMethod(protoFilesFromGraph(root), Upload.service, Upload.rpc);
  // The host supplies the platform services a handler may read, such as the local file system.
  await Effect.runPromise(
    runApplication(
      root,
      Effect.gen(function* () {
        const client = yield* Effect.acquireRelease(
          Effect.sync(() => new Client(addresses.at(-1)!, credentials.createInsecure())),
          (native) => Effect.sync(() => native.close()),
        );
        yield* Effect.promise(() => run(client, method));
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );
}

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});
async function storageDirectory() {
  const directory = await mkdtemp(join(tmpdir(), "efkit-grpc-stream-storage-"));
  directories.push(directory);
  return directory;
}

describe("client-streaming gRPC", () => {
  it("streams chunks into storage and replies once", async () => {
    const uploadDirectory = await storageDirectory();
    @Stream(Upload)
    @Payload(Chunk)
    @Response(Done)
    class UploadHandler implements GrpcStreamEventHandler<typeof Chunk, typeof Done> {
      constructor(private readonly store: LocalFileStorage) {}
      *handle(context: GrpcStreamContext<typeof Chunk>) {
        const bytes = context.payload.data.pipe(EffectStream.map((chunk) => chunk.data));
        const key = yield* Effect.scoped(this.store.save(bytes));
        const stored = yield* Effect.promise(() => readFile(key));
        return { size: stored.byteLength };
      }
    }
    @Module()
    @UseLayer({
      token: LocalFileStorage,
      *use() {
        return new LocalFileStorage(uploadDirectory);
      },
    })
    @UseLayer({
      token: UploadHandler,
      *use() {
        return new UploadHandler(yield* serviceKey(LocalFileStorage));
      },
    })
    @UseRpc({ adapter: server, handlers: [UploadHandler] })
    class Root {}
    const files = protoFilesFromGraph(Root);
    expect(files[0]!.content).toContain(
      "rpc Upload(stream .files.v1.Chunk) returns (.files.v1.Done);",
    );
    expect(protoMethod(files, Upload.service, Upload.rpc)).toMatchObject({
      requestStream: true,
      responseStream: false,
    });
    await serveWithClient(Root, async (client, method) => {
      const chunks = [Uint8Array.from([1, 2, 3]), Uint8Array.from([4, 5]), Uint8Array.from([6])];
      const { reply, error } = await open(client, method, chunks).result;
      expect(error).toBeUndefined();
      expect(decode(method, reply)).toEqual({ size: 6 });
      const [stored] = await readdir(uploadDirectory);
      expect(await readFile(join(uploadDirectory, stored!, "file"))).toEqual(
        Buffer.from([1, 2, 3, 4, 5, 6]),
      );
    });
  });

  it("rejects a stream without stream: true and a unary method with stream: true", () => {
    expect(() => Stream({ service: "files.v1.Uploader", rpc: "Upload" })).toThrow(
      "Invalid client-streaming gRPC method",
    );
    expect(() => Unary(Upload)).toThrow("Invalid unary gRPC method");
  });

  it("names the missing declarations of a streaming handler", () => {
    @Stream(Upload)
    @Payload(Chunk)
    class MissingResponse {
      handle() {}
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [MissingResponse] })
    class Root {}
    expect(() => protoFilesFromGraph(Root)).toThrow("@Unary or @Stream, @Payload and @Response");
  });

  it("rejects a malformed message with INVALID_ARGUMENT and reads no further", async () => {
    const seen: number[] = [];
    @Stream(Upload)
    @Payload(Chunk)
    @Response(Done)
    class UploadHandler {
      handle(context: GrpcStreamContext<typeof Chunk>) {
        return EffectStream.runForEach(context.payload.data, (chunk) =>
          Effect.sync(() => seen.push(chunk.data.byteLength)),
        ).pipe(Effect.as({ size: seen.length }));
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [UploadHandler] })
    class Root {}
    await serveWithClient(Root, async (client, method) => {
      const result = new Promise<Reply>((resolve) => {
        const call = client.makeClientStreamRequest(
          path,
          (bytes: Buffer) => bytes,
          (bytes: Buffer) => bytes,
          new Metadata(),
          { deadline: Date.now() + 3000 },
          (error, reply) => resolve(error ? { error } : { reply: reply as Buffer }),
        );
        call.write(method.requestSerialize({ data: Uint8Array.from([1, 2, 3]) }));
        call.write(Buffer.from([0x00]));
        call.end();
      });
      expect(await result).toMatchObject({
        error: { code: status.INVALID_ARGUMENT, details: "Invalid protobuf request" },
      });
      expect(seen).toEqual([3]);
    });
  });

  it("preserves every message while a slow handler consumes a larger stream", async () => {
    const seen: number[] = [];
    @Stream(Upload)
    @Payload(Chunk)
    @Response(Done)
    class Slow {
      handle(context: GrpcStreamContext<typeof Chunk>) {
        return EffectStream.runForEach(context.payload.data, (chunk) =>
          Effect.sleep("1 millis").pipe(
            Effect.andThen(Effect.sync(() => seen.push(chunk.data[0]!))),
          ),
        ).pipe(Effect.as({ size: 128 }));
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [Slow] })
    class Root {}
    await serveWithClient(Root, async (client, method) => {
      const chunks = Array.from({ length: 128 }, (_, i) => Uint8Array.of(i));
      const { reply, error } = await open(client, method, chunks).result;
      expect(error).toBeUndefined();
      expect(decode(method, reply)).toEqual({ size: 128 });
      expect(seen).toEqual(chunks.map((chunk) => chunk[0]));
    });
  });

  it("answers an empty stream and fails the call when the handler fails", async () => {
    @Stream(Upload)
    @Payload(Chunk)
    @Response(Done)
    class Count {
      handle(context: GrpcStreamContext<typeof Chunk>) {
        return EffectStream.runCollect(context.payload.data).pipe(
          Effect.map((chunks) => ({ size: chunks.length })),
        );
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [Count] })
    class Empty {}
    @Stream(Upload)
    @Payload(Chunk)
    @Response(Done)
    class Failing {
      handle() {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return Effect.fail(new Error("boom"));
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [Failing] })
    class Broken {}
    await serveWithClient(Empty, async (client, method) => {
      const { reply } = await open(client, method, []).result;
      expect(decode(method, reply)).toEqual({ size: 0 });
      const { reply: counted } = await open(client, method, [
        Uint8Array.from([1]),
        Uint8Array.from([2]),
      ]).result;
      expect(decode(method, counted)).toEqual({ size: 2 });
    });
    await serveWithClient(Broken, async (client, method) => {
      expect(await open(client, method, [Uint8Array.from([1])]).result).toMatchObject({
        error: { code: status.INTERNAL, details: "gRPC request failed" },
      });
    });
  });

  it("interrupts a cancelled call and releases its method scope", async () => {
    const entered = Deferred.makeUnsafe<void>();
    const released = Deferred.makeUnsafe<void>();
    @Stream(Upload)
    @Payload(Chunk)
    @Response(Done)
    class UploadHandler {
      handle(context: GrpcStreamContext<typeof Chunk>) {
        return Effect.acquireRelease(Deferred.succeed(entered, undefined), () =>
          Deferred.succeed(released, undefined),
        ).pipe(Effect.andThen(EffectStream.runDrain(context.payload.data)), Effect.as({ size: 0 }));
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [UploadHandler] })
    class Root {}
    await serveWithClient(Root, async (client, method) => {
      let cancel = () => {};
      const result = new Promise<Reply>((resolve) => {
        const call = openStream(client, method, (error, reply) =>
          resolve(error ? { error } : { reply: reply as Buffer }),
        );
        cancel = () => call.cancel();
      });

      await Effect.runPromise(Deferred.await(entered).pipe(Effect.timeout("2 seconds")));
      cancel();
      expect(await result).toMatchObject({ error: { code: status.CANCELLED } });
      await Effect.runPromise(Deferred.await(released).pipe(Effect.timeout("2 seconds")));
    });
  });

  it("removes a partial local file when the client cancels its request", async () => {
    const uploadDirectory = await storageDirectory();
    const entered = Deferred.makeUnsafe<void>();
    const released = Deferred.makeUnsafe<void>();
    @Stream(Upload)
    @Payload(Chunk)
    @Response(Done)
    class UploadHandler {
      constructor(private readonly store: LocalFileStorage) {}
      handle(context: GrpcStreamContext<typeof Chunk>) {
        const bytes = context.payload.data.pipe(
          EffectStream.tap(() => Deferred.succeed(entered, undefined)),
          EffectStream.map((chunk) => chunk.data),
        );
        return Effect.scoped(this.store.save(bytes)).pipe(
          Effect.ensuring(Deferred.succeed(released, undefined)),
          Effect.as({ size: 0 }),
        );
      }
    }
    @Module()
    @UseLayer({
      token: LocalFileStorage,
      *use() {
        return new LocalFileStorage(uploadDirectory);
      },
    })
    @UseLayer({
      token: UploadHandler,
      *use() {
        return new UploadHandler(yield* serviceKey(LocalFileStorage));
      },
    })
    @UseRpc({ adapter: server, handlers: [UploadHandler] })
    class Root {}
    await serveWithClient(Root, async (client, method) => {
      let cancel = () => {};
      const result = new Promise<Reply>((resolve) => {
        const call = openStream(client, method, (error, reply) =>
          resolve(error ? { error } : { reply: reply as Buffer }),
        );
        call.write({ data: Uint8Array.of(1, 2, 3) });
        cancel = () => call.cancel();
      });
      await Effect.runPromise(Deferred.await(entered).pipe(Effect.timeout("2 seconds")));
      cancel();
      expect(await result).toMatchObject({ error: { code: status.CANCELLED } });
      await Effect.runPromise(Deferred.await(released).pipe(Effect.timeout("2 seconds")));
      expect(await readdir(uploadDirectory)).toEqual([]);
    });
  });
  it("releases the call when the handler returns before the request ends", async () => {
    @Stream(Upload)
    @Payload(Chunk)
    @Response(Done)
    class First {
      handle(context: GrpcStreamContext<typeof Chunk>) {
        return EffectStream.runCollect(context.payload.data.pipe(EffectStream.take(1))).pipe(
          Effect.map(() => ({ size: 1 })),
        );
      }
    }
    @Module()
    @UseRpc({ adapter: server, handlers: [First] })
    class Root {}
    await serveWithClient(Root, async (client, method) => {
      const result = new Promise<Reply>((resolve) => {
        const call = openStream(client, method, (error, reply) =>
          resolve(error ? { error } : { reply: reply as Buffer }),
        );
        call.write({ data: Uint8Array.from([9]) });
        // Keep the request open: the handler must finish without waiting for the end.
        setTimeout(() => call.end(), 200);
      });
      const { reply, error } = await result;
      expect(error).toBeUndefined();
      expect(decode(method, reply)).toEqual({ size: 1 });
    });
  });
});
