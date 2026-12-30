---
title: Storage client
description: Store and retrieve bytes in S3-compatible object storage through an outbound client.
---

Install `@efkit/client-storage` with `@efkit/client`, `@efkit/core`, `@efkit/storage`,
`effect`, and `@aws-sdk/client-s3`. Register `storageClient` with `UseClient` and give it
the S3 bucket and connection options. The S3 target also works with RustFS by setting
`endpoint` and `forcePathStyle`.

```ts
import { UseClient } from "@efkit/client";
import { storageClient, type StorageClient } from "@efkit/client-storage";
import { createToken, Module, serviceKey } from "@efkit/core";

const Files = createToken<StorageClient>("files");

@Module()
@UseClient({
  token: Files,
  adapter: storageClient({
    bucket: "dashpage",
    region: "us-east-1",
    endpoint: "http://localhost:9000",
    forcePathStyle: true,
    credentials: { accessKeyId: "dashpage", secretAccessKey: "dashpage-secret" },
  }),
})
class StorageModule {}

function* saveReport(bytes: Uint8Array) {
  const files = yield* serviceKey(Files);
  return yield* files.put("reports/page.pdf", bytes, { contentType: "application/pdf" });
}
```

Omit `endpoint` and `forcePathStyle` for AWS S3. `credentials` takes the AWS SDK credential
provider or static keys. The adapter owns and destroys the S3 client it creates; pass an existing
`client` to inject one instead. Options can be a generator that reads module-visible settings, and
the adapter can be shared by registering its token with another `UseClient`.

`StorageClient` implements `FileStorage` and provides `save`, `saveNamed`, `put`, `get` and
`delete`. Set `createBucket: true` to create the bucket during startup if it does not exist yet. `save` and `saveNamed` generate keys under the optional `prefix`; `put`, `get` and
`delete` use the exact object key. `saveNamed` reduces the untrusted name to a safe file name and
keeps it under a unique generated prefix. Pass the same token to `@UseUpload` as its `adapter` to
stream multipart uploads into S3.

Pass `middleware` to `UseClient` to run the outbound `ClientLifecycle`. `StorageCallContext`
exposes the storage request as `context.request`; the result is `context.result`. Each call goes
through middleware with the request's `operation` (`save`, `saveNamed`, `put`, `get` or `delete`).

See the [`@efkit/client-storage` reference](/api/client-storage/).
