# @efkit/rpc-trpc

## 1.0.0-alpha.0

### Minor Changes

- 6b27daf: BREAKING: `@efkit/rpc-trpc` replaces `TrpcProcedure({ name, type, input, output })` with `Procedure(name, type)`. Declare a procedure's schemas with the new `Payload` and `Response` decorators from `@efkit/schema/trpc`; `TrpcProcedure.declaration` is now `trpcDeclarations.procedure`.

  BREAKING: `@efkit/rpc-grpc` removes `doc` from `GrpcMethod`. Document an RPC with `Operation` from `@efkit/schema`; its `summary` and `description` become the RPC comment in the exported proto.

- 579e851: BREAKING: `@efkit/cli` removes the `Doc` decorator. Document a command with `Operation` from `@efkit/schema`; its help shows the operation's `description` or, when absent, its `summary`.

  BREAKING: `Operation` in `@efkit/schema` accepts only the OpenAPI operation fields that do not define the operation's type: `tags`, `summary`, `description`, `externalDocs`, `operationId`, `deprecated`, `security`, `servers` and `x-*` extensions. `parameters`, `requestBody`, `responses` and `callbacks` are no longer accepted.

  `@efkit/schema-cli` merges the declared operation metadata into HTTP and tRPC OpenAPI operations and keeps a declared `operationId`. tRPC OpenAPI operations and AsyncAPI operations now carry the declared `summary` and `description`.

### Patch Changes

- Updated dependencies [70260c0]
- Updated dependencies [e24052f]
  - @efkit/http@1.0.0-alpha.0
  - @efkit/core@1.0.0-alpha.0
  - @efkit/events@1.0.0-alpha.0
  - @efkit/rpc@1.0.0-alpha.0
