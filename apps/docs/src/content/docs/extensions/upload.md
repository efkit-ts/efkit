---
title: File uploads
description: Stream multipart files into storage through a per-file lifecycle.
---

`@efkit/upload` registers a POST route that streams multipart files into
storage. Install it alongside `@efkit/http` and add `UseUpload` to a module of
your [HTTP application](/get-started/first-http/). The package ships local
storage only; for another backend, [write an adapter](#storage-adapters).

## Accept a file

`UseUpload(path, options)` takes a route and where to store the files. The
route runs after the HTTP guards.

```ts
import { Module } from "@efkit/core";
import { UseUpload } from "@efkit/upload";

@Module()
@UseUpload("/uploads", { directory: "./uploads" })
class UploadsModule {}
```

```sh
curl -i http://localhost:3000/uploads -F 'files=@photo.png'
```

The route answers `201` with the stored files. A storage key is never part of
the response.

```json
{ "files": [{ "name": "photo.png", "contentType": "image/png", "size": 68 }] }
```

| Option             | Default  | Effect                                                                                      |
| ------------------ | -------- | ------------------------------------------------------------------------------------------- |
| `field`            | `files`  | The multipart field that carries the files. Files in other fields are skipped.              |
| `maxFileSize`      | `10 MiB` | The largest accepted file, in bytes. A larger file answers `413`.                           |
| `allowedMimeTypes` | `[]`     | MIME types detected from the content. Empty accepts every file; another type answers `415`. |
| `adapter`          | none     | A token the module binds to a `FileStorage`.                                                |
| `directory`        | none     | An existing, trusted directory for the built-in local storage.                              |

Pass `adapter` or `directory`, not both. A request without a file in the
selected field answers `400`. Type detection reads a bounded prefix of the
content, so an unrestricted upload says nothing about whether a file is safe.

Local storage needs Effect's `FileSystem` and `Path` services, which the Node
host provides.

## Name and react to each file

Each file is one event. Middleware selects its stages with `UploadLifecycle`:

```ts
import type { UploadContext } from "@efkit/upload";
import { Middleware, OnStage } from "@efkit/events";
import { UploadLifecycle } from "@efkit/upload";

@Middleware()
class UploadMiddleware {
  @OnStage(UploadLifecycle, "file-name")
  nameFile(context: UploadContext) {
    // Assign the name the file is stored under.
    context.name = "avatar.png";
  }

  @OnStage(UploadLifecycle, "uploaded")
  save(context: UploadContext) {
    // context.result is the saved file, with its storage key.
    return this.records.save(context.result.key);
  }

  @OnStage(UploadLifecycle, "response")
  respond(context: UploadContext) {
    // Assign the file's entry in the response; the default omits the key.
    context.response = { id: this.records.idOf(context.result.key) };
  }
}
```

Pass the middleware in `options.middleware`. It is read when the module is
decorated, so it cannot come from an options generator.

The `file-name` stage runs before storage, `uploaded` after it with the saved
file, and `response` last to shape the entry. A failure in any stage, a
rejected limit or an interruption rolls back every file the request saved.

## Declare the response

Declare `@Response` below `UseUpload`; decorators apply bottom-up, so the route
reads the declaration. The route hands it `{ files, fields }`: the response
entries and the other multipart fields.

```ts
import { Response } from "@efkit/schema/http";
import { Schema } from "effect";

const Stored = Schema.Struct({
  files: Schema.Array(Schema.Struct({ name: Schema.String })),
  fields: Schema.Record(Schema.String, Schema.String),
});

@Module()
@UseUpload("/uploads", { directory: "./uploads" })
@Response(Stored, { status: 202 })
class UploadsModule {}
```

A content type that is not JSON writes the single file's response entry as it
is, without JSON serialization. Such a route takes exactly one file.

```ts
@Response(Schema.Uint8Array, { contentType: "application/octet-stream" })
```

## Storage adapters

`LocalUploadStorage` writes each upload to its own subdirectory of a trusted
directory and reduces an untrusted name to a plain file name. The upload
package provides no other backend: write one by adding `saveNamed` to a
`FileStorage`.

```ts
import { FileStorage } from "@efkit/storage";
import { Effect, Stream } from "effect";

class BucketStorage extends FileStorage {
  save(stream: Stream.Stream<Uint8Array, unknown>) {
    return this.saveNamed(stream, "unnamed");
  }

  saveNamed(stream: Stream.Stream<Uint8Array, unknown>, name: string) {
    // Stream the bytes into the bucket under `name`, then return its key.
    return Effect.succeed(`objects/${name}`);
  }
}
```

`saveNamed` receives the selected name as untrusted input, never as a
filesystem path. Bind the adapter and name its token:

```ts
import { Module, UseLayer } from "@efkit/core";
import { UseUpload } from "@efkit/upload";

@Module()
@UseLayer(BucketStorage)
@UseUpload("/uploads", { adapter: BucketStorage })
class UploadsModule {}
```

A `FileStorage` without `saveNamed` also works; the upload then stores without
the selected name.

See the [`@efkit/upload` reference](/api/upload/) and
[File storage](/capabilities/file-storage/).
