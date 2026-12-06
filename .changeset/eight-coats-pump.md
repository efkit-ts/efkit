---
"@efkit/file-storage": minor
"@efkit/rpc-grpc": major
"@efkit/http": patch
"@efkit/schema": patch
---

Add scoped file storage and client-streaming gRPC. Replace `GrpcMethod.unary`
with `stream`; unary methods default to `false`.
