# @efkit/client-storage

[![npm](https://img.shields.io/npm/v/@efkit/client-storage/alpha)](https://www.npmjs.com/package/@efkit/client-storage)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/client-storage)

Store and retrieve bytes through an S3-compatible client with [`@efkit/client`](../client/README.md).
Install `@efkit/client`, `@efkit/client-storage`, `@efkit/core`, `@efkit/storage`, `effect`, and
`@aws-sdk/client-s3`.

```ts
import { UseClient } from "@efkit/client";
import { storageClient, type StorageClient } from "@efkit/client-storage";
import { createToken, Module, serviceKey } from "@efkit/core";

const Files = createToken<StorageClient>("files");

@Module()
@UseClient({
  token: Files,
  adapter: storageClient({
    bucket: "uploads",
    region: "us-east-1",
    endpoint: "http://localhost:9000",
    forcePathStyle: true,
    credentials: { accessKeyId: "dashpage", secretAccessKey: "dashpage-secret" },
  }),
})
class StorageModule {}

function* upload(bytes: Uint8Array) {
  const files = yield* serviceKey(Files);
  return yield* files.put("reports/page.pdf", bytes, { contentType: "application/pdf" });
}
```

`endpoint` and `forcePathStyle: true` point the S3 client at a local RustFS server; omit them for
AWS S3. The adapter owns and destroys the S3 client it creates; pass an existing `client` to inject
one instead. Options can be a generator that reads module-visible settings.

`StorageClient` implements `FileStorage` and provides `save`, `saveNamed`, `put`, `get` and
`delete`. Set `createBucket: true` to create the bucket during startup if it does not exist yet. `save` and `saveNamed` generate keys under the optional `prefix`; `put`, `get` and
`delete` use the exact object key. `saveNamed` sanitizes the untrusted name and keeps it under a
unique generated prefix. Pass the same token to `@UseUpload` as its `adapter` to stream multipart
uploads into S3.

Pass `middleware` to `UseClient` to run the outbound `ClientLifecycle`. `StorageCallContext`
exposes the storage request as `context.request`; the result is `context.result`. Each call goes
through middleware with the request's `operation` (`save`, `saveNamed`, `put`, `get` or `delete`).
