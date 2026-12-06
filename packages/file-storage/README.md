# @efkit/file-storage

Streams uploaded bytes into a storage implementation. `UploadStorage` is the
adapter contract; `FileStorage` is the local filesystem implementation.

`UploadStorage.save(stream)` consumes a byte stream within a scope and returns
its storage key. Implementations remove partial and completed uploads when
that scope fails or is interrupted; `FileStorage` does this automatically.

`FileStorage(directory)` writes each upload to a uniquely named subdirectory of
`directory` as a `file` entry with mode `0o600`, and returns its path. The
directory must exist and be trusted. `save` needs Effect's `FileSystem` and
`Path` services, for example from `NodeServices.layer`. The returned key is a
local path and should not be exposed to untrusted clients.

```ts
import { FileStorage } from "@efkit/file-storage";
import { Effect, Stream } from "effect";

const storage = new FileStorage("./uploads");
const source = Stream.succeed(new TextEncoder().encode("example"));
const program = Effect.scoped(
  Effect.gen(function* () {
    const key = yield* storage.save(source);
    return key;
  }),
);
```

An application registers the service with `UseLayer` from `@efkit/core`.
[`@efkit/http`](../http/README.md#multipart-uploads) re-exports both names and
passes multipart file parts to the selected storage.
