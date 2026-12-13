# @efkit/rpc-grpc

## 3.0.0-alpha.0

- refactor(mikro-orm)!: scope repositories by module (#109)
- feat(docs): label the version selector by major and channel (#103)
- docs(effect-adoption): leave out modules missing from the installed Effect (#104)
- refactor(renderer-jsx)!: name a CSS file in UseEmailRenderer (#107)
- feat(feature): add feature flags with database, LaunchDarkly and Unleash adapters (#101)
- feat(renderer-jsx)!: render Kita JSX and email documents (#99)
- refactor(state-machine)!: register one machine per decorator (#97)
- refactor(client-mailer)!: send through a configured Nodemailer transport (#96)
- docs(roadmap): plan milestones 4 to 6 (#94)
- docs(roadmap): remove thumbnail generator (#92)
- refactor(storage)!: rename the file storage package and classes (#91)
- docs(site): expand the extension guides and render architecture (#88)

## 1.0.0-alpha.0

### Major Changes

- 70260c0: Add scoped file storage and client-streaming gRPC. Replace `GrpcMethod.unary`
  with `stream`; unary methods default to `false`.

### Minor Changes

- 6b27daf: BREAKING: `@efkit/rpc-trpc` replaces `TrpcProcedure({ name, type, input, output })` with `Procedure(name, type)`. Declare a procedure's schemas with the new `Payload` and `Response` decorators from `@efkit/schema/trpc`; `TrpcProcedure.declaration` is now `trpcDeclarations.procedure`.

  BREAKING: `@efkit/rpc-grpc` removes `doc` from `GrpcMethod`. Document an RPC with `Operation` from `@efkit/schema`; its `summary` and `description` become the RPC comment in the exported proto.

### Patch Changes

- Updated dependencies [e24052f]
  - @efkit/core@1.0.0-alpha.0
  - @efkit/events@1.0.0-alpha.0
  - @efkit/rpc@1.0.0-alpha.0
