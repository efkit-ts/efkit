import type { S3Client } from "@aws-sdk/client-s3";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { FileStorage } from "@efkit/storage";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { randomUUID } from "node:crypto";
import type { StorageClient, StoragePutOptions } from "../types/storage.js";

function printable(name: string): string {
  let text = "";
  for (const character of name) {
    const point = character.codePointAt(0)!;
    if (point > 0x1f && point !== 0x7f) {
      text += character;
    }
  }
  return text;
}

function safeName(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
  const cleaned = printable(base)
    .trim()
    .replace(/[. ]+$/g, "");
  return cleaned.slice(0, 200) || "file";
}

function collect(stream: Stream.Stream<Uint8Array, unknown>): Effect.Effect<Uint8Array, unknown> {
  return Effect.gen(function* () {
    const chunks: Uint8Array[] = [];
    yield* Stream.runForEach(stream, (chunk) =>
      Effect.sync(() => {
        chunks.push(chunk);
      }),
    );
    const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  });
}

async function responseBytes(body: unknown): Promise<Uint8Array> {
  if (!body || typeof body !== "object") {
    return new Uint8Array();
  }
  const readable = body as {
    readonly transformToByteArray?: () => Promise<Uint8Array>;
    readonly [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array>;
  };
  if (typeof readable.transformToByteArray === "function") {
    return readable.transformToByteArray();
  }
  const chunks: Uint8Array[] = [];
  if (typeof readable[Symbol.asyncIterator] === "function") {
    for await (const chunk of body as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
    }
  }
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** S3-compatible object storage, suitable for AWS S3 and local RustFS. */
export class S3Storage extends FileStorage<never> implements StorageClient {
  readonly #prefix: string;

  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    prefix = "",
  ) {
    super();
    if (!bucket) {
      throw new TypeError("S3 storage bucket must not be empty");
    }
    this.#prefix = prefix ? (prefix.endsWith("/") ? prefix : `${prefix}/`) : "";
  }

  ensureBucket() {
    const command = new CreateBucketCommand({ Bucket: this.bucket });
    return Effect.catch(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.tryPromise({
        try: () => this.client.send(command),
        catch: (error) => error,
      }),
      (error) => {
        const name = error && typeof error === "object" ? Reflect.get(error, "name") : undefined;
        if (name === "BucketAlreadyOwnedByYou" || name === "BucketAlreadyExists") {
          return Effect.void;
        }
        return Effect.fail(error);
      },
    );
  }

  save(stream: Stream.Stream<Uint8Array, unknown>) {
    return Effect.flatMap(collect(stream), (bytes) =>
      this.put(`${this.#prefix}${randomUUID()}`, bytes),
    );
  }

  saveNamed(stream: Stream.Stream<Uint8Array, unknown>, name: string) {
    return Effect.flatMap(collect(stream), (bytes) =>
      this.put(`${this.#prefix}${randomUUID()}/${safeName(name)}`, bytes),
    );
  }

  put(key: string, body: Uint8Array | string, options: StoragePutOptions = {}) {
    const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: bytes,
      ContentLength: bytes.byteLength,
      ...(options.contentType === undefined ? {} : { ContentType: options.contentType }),
      ...(options.cacheControl === undefined ? {} : { CacheControl: options.cacheControl }),
    });
    return Effect.as(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.tryPromise({
        try: () => this.client.send(command),
        catch: (error) => error,
      }),
      key,
    );
  }

  get(key: string) {
    const command = new GetObjectCommand({ Bucket: this.bucket, Key: key });
    return Effect.flatMap(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.tryPromise({
        try: () => this.client.send(command),
        catch: (error) => error,
      }),
      (response) =>
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        Effect.tryPromise({
          try: () => responseBytes(response.Body),
          catch: (error) => error,
        }),
    );
  }

  delete(key: string) {
    const command = new DeleteObjectCommand({ Bucket: this.bucket, Key: key });
    return Effect.asVoid(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.tryPromise({
        try: () => this.client.send(command),
        catch: (error) => error,
      }),
    );
  }
}
