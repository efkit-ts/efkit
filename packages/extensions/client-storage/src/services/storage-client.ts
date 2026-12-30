import type { ClientAdapter, ClientIntercept } from "@efkit/client";
import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition, LazyOptions } from "@efkit/core/extension";
import { S3Client } from "@aws-sdk/client-s3";
import { createToken, lazy } from "@efkit/core/extension";
import * as Effect from "effect/Effect";
import type { StorageClient, StorageClientOptions } from "../types/storage.js";
import { S3Storage } from "./s3-storage.js";

function changedOperation(): Effect.Effect<never, unknown> {
  return Effect.die(new TypeError("Storage middleware changed the request operation"));
}

function intercept(storage: StorageClient, call: ClientIntercept): StorageClient {
  return {
    save: (stream) =>
      call({ operation: "save", stream }, (request) =>
        request.operation === "save" ? storage.save(request.stream) : changedOperation(),
      ),
    saveNamed: (stream, name) =>
      call({ operation: "saveNamed", stream, name }, (request) =>
        request.operation === "saveNamed"
          ? storage.saveNamed(request.stream, request.name)
          : changedOperation(),
      ),
    put: (key, body, options) =>
      call({ operation: "put", key, body, options }, (request) =>
        request.operation === "put"
          ? storage.put(request.key, request.body, request.options)
          : changedOperation(),
      ),
    get: (key) =>
      call({ operation: "get", key }, (request) =>
        request.operation === "get" ? storage.get(request.key) : changedOperation(),
      ),
    delete: (key) =>
      call({ operation: "delete", key }, (request) =>
        request.operation === "delete" ? storage.delete(request.key) : changedOperation(),
      ),
  };
}

/**
 * An S3-compatible storage adapter: `UseClient({ token, adapter: storageClient(options) })`.
 * The S3 target also works with RustFS by setting `endpoint` and `forcePathStyle`.
 */
export function storageClient(
  options: LazyOptions<StorageClientOptions>,
  token: Token<ClientAdapter<StorageClient>> = createToken<ClientAdapter<StorageClient>>(
    "client/storage",
  ),
): AdapterDefinition<ClientAdapter<StorageClient>> {
  return {
    token,
    provider: {
      token,
      *use() {
        const resolved = yield* lazy(options);
        const ownsClient = resolved.client === undefined;
        const client = yield* Effect.acquireRelease(
          Effect.sync(
            () =>
              resolved.client ??
              new S3Client({
                region: resolved.region ?? "us-east-1",
                ...(resolved.endpoint === undefined ? {} : { endpoint: resolved.endpoint }),
                ...(resolved.forcePathStyle === undefined && resolved.endpoint === undefined
                  ? {}
                  : { forcePathStyle: resolved.forcePathStyle ?? true }),
                ...(resolved.credentials === undefined
                  ? {}
                  : { credentials: resolved.credentials }),
              }),
          ),
          (instance) => (ownsClient ? Effect.sync(() => instance.destroy()) : Effect.void),
        );
        const storage = new S3Storage(client, resolved.bucket, resolved.prefix);
        if (resolved.createBucket) {
          yield* storage.ensureBucket();
        }
        return {
          client: storage,
          intercept: (call: ClientIntercept) => intercept(storage, call),
        };
      },
    },
  };
}
