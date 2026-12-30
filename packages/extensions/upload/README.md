# @efkit/upload

[![npm](https://img.shields.io/npm/v/@efkit/upload/alpha)](https://www.npmjs.com/package/@efkit/upload)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/upload)

`UseUpload` registers a POST route that streams multipart files into storage.
One upload request runs one `UploadLifecycle`; every stage works on the
request's `context.files` array (a single file is an array of one), so
middleware names, reacts to and shapes all files together.

Only local storage ships with this package. For another backend, write an
adapter; see [Storage adapters](#storage-adapters).

```ts
import { Module } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { UseUpload, UploadLifecycle, type UploadContext } from "@efkit/upload";

@Middleware()
class UploadMiddleware {
  @OnStage(UploadLifecycle, "file-name")
  nameFiles(context: UploadContext) {
    for (const file of context.files) {
      file.name = `image-${Date.now()}-${file.name}`;
    }
  }

  @OnStage(UploadLifecycle, "uploaded")
  uploaded(context: UploadContext) {
    // context.files holds every saved file, including its storage key and size.
    // context.fields holds the other multipart fields.
    for (const file of context.files) {
      file.response = { name: file.name, key: file.key };
    }
  }

  @OnStage(UploadLifecycle, "response")
  respond(context: UploadContext) {
    // Set file.response for each file; the default entry omits the storage key.
  }
}

@Module()
@UseUpload("/uploads", {
  directory: "./uploads",
  middleware: [UploadMiddleware],
})
class UploadsModule {}
```

`UseUpload(path, options?)` composes `UseHttp`, `MultipartUploads` and file
storage, so the route runs after the HTTP guards. Send it a multipart body:

```sh
curl -i http://localhost:3000/uploads -F 'files=@photo.png'
```

It answers `201` with the stored files and never with a storage key:

```json
{ "files": [{ "name": "photo.png", "contentType": "image/png", "size": 68 }] }
```

## Options

The options are a value, or a generator that reads what it needs.

| Option             | Default  | Effect                                                                                          |
| ------------------ | -------- | ----------------------------------------------------------------------------------------------- |
| `field`            | `files`  | The multipart field that carries the files. Files in other fields are skipped.                  |
| `maxFileSize`      | `10 MiB` | The largest accepted file, in bytes. A larger file answers `413`.                               |
| `allowedMimeTypes` | `[]`     | The MIME types detected from the content. Empty accepts every file; another type answers `415`. |
| `adapter`          | none     | A token the module binds to a `FileStorage`.                                                    |
| `directory`        | none     | An existing, trusted directory for the built-in local storage.                                  |
| `middleware`       | `[]`     | Middleware for `UploadLifecycle`. Read when the module is decorated.                            |
| `errorHandlers`    | `[]`     | Handlers for failed upload requests. Read when the module is decorated.                         |

Pass `adapter` or `directory`, not both. A request without a file in the
selected field answers `400`. `middleware` and `errorHandlers` must be plain
options: a generator cannot supply them.

Signature detection reads a bounded prefix of the content. An unrestricted
upload does not establish that a file is safe; configure an allowlist where the
application needs one.

## The upload lifecycle

One upload request is one event; every stage processes the request's files array:

| Stage       | Runs                                                                                               |
| ----------- | -------------------------------------------------------------------------------------------------- |
| `file-name` | Hooks that choose names: assign `file.name` for each file in `context.files`.                      |
| `handle`    | The storage handler saves every file under its selected name and sets `file.key` and `file.size`.  |
| `uploaded`  | Hooks that react to `context.files` and `context.fields`; assign `file.response` to shape entries. |
| `response`  | Hooks that shape each file's entry in the response via `file.response`.                            |

The storage key is local to the saved file: the default response entry leaves
it out. A `file.response` that holds an `HttpServerResponse` decides that
entry itself. A failure in any stage, a rejected limit or an interruption rolls
back every file the request saved.

## The response

Without a declaration the route answers `201` with `{ files }`. Declare the
response below the decorator to change it; decorators apply bottom-up, so the
route reads the declaration:

```ts
import { Response } from "@efkit/schema/http";
import { Schema } from "effect";

@Module()
@UseUpload("/uploads", { directory: "./uploads" })
@Response(Schema.Struct({ files: Schema.Array(Schema.Struct({ name: Schema.String })) }), {
  status: 202,
})
class UploadsModule {}
```

The route hands the declaration `{ files, fields }`: the response entries and
the other multipart fields. A content type that is not JSON writes the single
file's response entry as it is, without JSON serialization:

```ts
@Response(Schema.Uint8Array, { contentType: "application/octet-stream" })
```

Such a route requires exactly one file.

## Cleanup

The files of one request share a scope. A failure in any stage, a rejected
limit, or an interruption rolls back every file the request saved. Files stay
stored once the route answers, and a failure in later HTTP middleware does not
remove them.

## Storage adapters

`LocalUploadStorage(directory)` is the built-in adapter. It writes each upload
to its own subdirectory of a trusted directory, so equal names never collide,
and reduces an untrusted name to a plain file name. Its key is a local path.
It needs Effect's `FileSystem` and `Path` services, such as `NodeServices.layer`.

For another backend, add a `saveNamed` method to a `FileStorage`:

```ts
import { FileStorage } from "@efkit/storage";
import { Effect, Stream } from "effect";

class BucketStorage extends FileStorage {
  save(stream: Stream.Stream<Uint8Array, unknown>) {
    return this.saveNamed(stream, "unnamed");
  }

  saveNamed(stream: Stream.Stream<Uint8Array, unknown>, name: string) {
    // Stream the bytes into the bucket under `name` and return its key.
    return Effect.succeed(`objects/${name}`);
  }
}
```

`saveNamed` receives the selected name as untrusted input, never as a
filesystem path. Bind the adapter and select its token:

```ts
import { UseLayer } from "@efkit/core";

@Module()
@UseLayer(BucketStorage)
@UseUpload("/uploads", { adapter: BucketStorage })
class UploadsModule {}
```

A `FileStorage` without `saveNamed` also works; the upload then stores without
the selected name.

See the [`@efkit/upload` reference](/api/upload/) and
[File storage](/capabilities/file-storage/).
