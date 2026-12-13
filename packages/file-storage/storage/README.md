# @efkit/storage

[![npm](https://img.shields.io/npm/v/@efkit/storage/alpha)](https://www.npmjs.com/package/@efkit/storage)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/file-storage/storage)

Streams uploaded bytes into a storage implementation. `FileStorage` is the
adapter contract; `LocalFileStorage` is the local filesystem implementation.

`FileStorage.save(stream)` consumes a byte stream within a scope and returns
its storage key. Implementations remove partial and completed uploads when
that scope fails or is interrupted; `LocalFileStorage` does this automatically.

`LocalFileStorage(directory)` writes each upload to a uniquely named subdirectory of
`directory` as a `file` entry with mode `0o600`, and returns its path. The
directory must exist and be trusted. `save` needs Effect's `FileSystem` and
`Path` services, for example from `NodeServices.layer`. The returned key is a
local path and should not be exposed to untrusted clients.

```ts
import { LocalFileStorage } from "@efkit/storage";
import { Effect, Stream } from "effect";

const storage = new LocalFileStorage("./uploads");
const source = Stream.succeed(new TextEncoder().encode("example"));
const program = Effect.scoped(
  Effect.gen(function* () {
    const key = yield* storage.save(source);
    return key;
  }),
);
```

An application registers the service with `UseLayer` from `@efkit/core`.
[`@efkit/http`](../../http/http/README.md#multipart-uploads) re-exports both names and
passes multipart file parts to the selected storage.
