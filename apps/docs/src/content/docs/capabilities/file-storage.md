---
title: File storage
description: Stream bytes into scoped storage implementations.
---

`@efkit/file-storage` provides the `UploadStorage` contract and a local
`FileStorage` implementation. `save(stream)` consumes an Effect byte stream
inside a scope and returns its storage key.

```ts
import { FileStorage } from "@efkit/file-storage";
import { Effect, Stream } from "effect";

const storage = new FileStorage("./uploads");
const source = Stream.succeed(new TextEncoder().encode("example"));

const program = Effect.scoped(storage.save(source));
```

`FileStorage` writes each upload into a uniquely named subdirectory with mode
`0o600`. The directory must already exist and be trusted. The returned key is a
local path and must not be exposed to untrusted clients.

The local implementation needs Effect `FileSystem` and `Path` services, such as
those in `NodeServices.layer`. It removes partial and completed uploads when
their scope fails or is interrupted. Custom storage adapters implement
`UploadStorage`.

Register storage with `UseLayer`. `@efkit/http` re-exports both names for its
multipart upload integration.

See the [`@efkit/file-storage` reference](/api/file-storage/) and
[HTTP file uploads](/capabilities/http/#file-uploads).
