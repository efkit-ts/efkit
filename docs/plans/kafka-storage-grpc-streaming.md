# Plan: File storage and gRPC request streaming

This plan covers file storage and gRPC request streaming. The examples below are proposed APIs.
Implementation starts from the committed worktree base; reconcile any later
changes on the target branch before integrating.

## Scope and dependencies

Storage extraction and gRPC request streaming can be implemented independently.

- Move the existing `UploadStorage` contract and local `FileStorage` service
  to a file-storage package. Keep HTTP multipart usage and behavior unchanged.
- Add `@Stream(...)` for client-streaming gRPC requests with one response.
  Keep unary RPCs unchanged.
- There is no new file-storage module or gRPC upload service in this scope.
  An application may consume a gRPC stream and write it with `FileStorage`.
  Server-streaming and bidirectional RPCs are separate work.

## 19. Storage extraction

### Package and compatibility

1. Create `@efkit/file-storage` with the existing `UploadStorage` contract and
   local filesystem `FileStorage` implementation. It needs no Efkit module:
   applications register the service using the existing `UseLayer` mechanism.
   `UploadStorage` remains the adapter contract for custom implementations.
2. Make `@efkit/http` depend on the new package and re-export the same
   `UploadStorage` and `FileStorage` values. Point its existing types at the
   shared contract. This one-way dependency preserves existing imports,
   subclassing, DI token identity and `MultipartUploads.process` calls; the
   storage package does not depend on HTTP.
3. Preserve the existing `save(stream)` contract, generated local path,
   filesystem permissions, required host filesystem/path services, and
   failure/interruption cleanup. Keep multipart validation, fields and return
   shape in HTTP unchanged. No new path-template, collision, file CRUD or
   metadata API is needed for this extraction.
4. Register the package in workspace builds, package boundaries, public
   exports, release configuration and documentation. Add changesets for the
   affected publishable packages. Re-evaluate the Effect adoption table's
   `unhelpful` rows for the new package and refresh the table as required.

### Verification

- Preserve the existing HTTP upload tests, including earlier-file rollback,
  size/MIME rejection and interruption. Add a compatibility test showing that
  the old HTTP exports and new package exports have identical class/token
  identity, and that custom `UploadStorage` implementations still work.
- Test storage independently of HTTP, including a failed or interrupted
  streamed write and scoped cleanup. Run affected tests, type-checking and
  the workspace gate.

## 19. Client-streaming gRPC

### Proposed handler contract

`@Stream` declares a client-streaming method with a single response.
`@Payload` declares the type of **each** incoming protobuf message, and
`context.payload.data` is a lazy Effect stream of decoded messages. The
existing gRPC call metadata remains available as `context.payload.metadata`.
For example, an application could declare a message containing one `bytes`
field and consume it as follows:

```ts
@Stream({ service: "files.v1.Files", rpc: "Upload", stream: true })
@Payload(UploadChunk)
@Response(UploadReply)
class UploadHandler {
  *handle(context: GrpcStreamContext<typeof UploadChunk>) {
    const storage = yield* serviceKey(FileStorage);
    const bytes = context.payload.data.pipe(EffectStream.map((chunk) => chunk.data));
    const key = yield* Effect.scoped(storage.save(bytes));
    return { key };
  }
}
```

`UploadChunk` declares a `bytes` field called `data`; `UploadReply` declares a
string field called `key`. The host supplies filesystem and path services and
the application registers `FileStorage` with `UseLayer`. The stream decorator,
context type and imports in this example are proposed. This example does not
add automatic file validation or a file-upload protocol to gRPC.

### Implementation

1. Extend gRPC declaration and compiled-plan metadata to distinguish unary
   from client-streaming handlers while retaining existing event identity,
   module ownership and duplicate-route checks. Reuse the existing `@Unary`,
   `@Payload`, `@Response`, and `RpcLifecycle` machinery; reject conflicting or
   incomplete declarations during bootstrap.
2. Extend the protobuf generator and descriptor together: emit
   `rpc Upload(stream UploadChunk) returns (UploadReply)` and mark the request
   as streaming in the descriptor and gRPC method definition. Keep unary
   descriptors and output unchanged. The existing scalar `bytes` message is
   sufficient; nested messages and `oneof` support are not prerequisites.
3. Adapt the native gRPC client-streaming call to a demand-driven Effect
   stream, decoding each protobuf message lazily. Do not collect the request or
   introduce an unbounded queue. Extend gRPC payload typing and validation so
   `@Payload` supports both unary and streaming contexts without weakening
   existing unary type checks.
4. Run one existing RPC lifecycle for the call: readiness and guards before
   reading the stream, then validate, handle and result. Propagate decoding
   errors while the stream is consumed, report them through the existing
   boundary and return the appropriate gRPC status. Propagate cancellation,
   handler errors and shutdown to the stream; release listeners and resources,
   including when a handler returns without consuming the entire request.
   Respond at most once.
5. Document the streaming handler and exported proto. The existing
   `@efkit/client-grpc` remains unary; use a native gRPC client to exercise the
   new server API.

### Verification

- Test decorator and context type inference, invalid or conflicting
  declarations, mixed unary and streaming services, generated proto and
  descriptor flags, and unchanged unary behavior.
- Use a real local gRPC client/server to send multiple chunks and verify the
  exact saved bytes. Demonstrate incremental consumption and backpressure
  without assuming chunk boundaries or buffering the entire file.
- Cover malformed messages, empty and early-ended streams, client
  cancellation, handler failure, early handler return, response encoding
  failure, shutdown and partial-file cleanup. Verify lifecycle ordering,
  error reporting, a single response, and no leaked calls or listeners.
- Run affected gRPC, schema generation and HTTP storage tests, type-checking,
  the workspace gate and the gate benchmark if startup or dispatch paths
  change.

## Effect and release checks

Reuse `Effect`, `Scope`, `Stream`, `FileSystem`, `Path`, and the existing
protobuf modules, all already in use. Follow the Effect adoption tracker
process before introducing another Effect module or dependency. Update package
READMEs and examples, run `pnpm changeset` for publishable changes, and verify
documentation links.
