---
title: File storage
description: Stream bytes into scoped storage implementations.
---

`@efkit/storage` provides the `FileStorage` contract and a local
`LocalFileStorage` implementation. `save(stream)` consumes an Effect byte stream
inside a scope and returns its storage key.

```ts
import { LocalFileStorage } from "@efkit/storage";
import { Effect, Stream } from "effect";

const storage = new LocalFileStorage("./uploads");
const source = Stream.succeed(new TextEncoder().encode("example"));

const program = Effect.scoped(storage.save(source));
```

`LocalFileStorage` writes each upload into a uniquely named subdirectory with mode
`0o600`. The directory must already exist and be trusted. The returned key is a
local path and must not be exposed to untrusted clients.

The local implementation needs Effect `FileSystem` and `Path` services, such as
those in `NodeServices.layer`. It removes partial and completed uploads when
their scope fails or is interrupted.

## A custom adapter

A storage adapter implements `FileStorage`:

```ts
import type { Effect, Scope, Stream } from "effect";
import { FileStorage } from "@efkit/storage";

abstract class FileStorage<R = never> {
  abstract save(stream: Stream.Stream<Uint8Array>): Effect.Effect<string, Scope.Scope | R>;
}
```

```ts
import { FileStorage } from "@efkit/storage";
import { Effect, Stream } from "effect";

class S3FileStorage extends FileStorage {
  save(stream: Stream.Stream<Uint8Array>) {
    return Effect.gen(function* () {
      // ... stream the bytes into the bucket and return its key ...
      return "objects/example";
    });
  }
}
```

Register it with `UseLayer`. `@efkit/http` re-exports both names for its
multipart upload integration. For a complete upload route with a per-file
lifecycle, see [File uploads](/extensions/upload/).

See the [`@efkit/storage` reference](/api/storage/),
[HTTP file uploads](/capabilities/http/#file-uploads), and
[Write your extension](/extensions/write-your-extension/).
