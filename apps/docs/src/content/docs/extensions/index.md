---
title: Extensions
description: Add standalone modules composed from Efkit capabilities.
---

Extensions are optional modules and outbound integrations composed from Efkit's
core mechanisms. Install only the packages an application uses:

- [Write your extension](/extensions/write-your-extension/) shows how a module
  composes layers, events, and adapters.
- [REST resources](/extensions/rest/) add schema-backed CRUD route decorators.
- [File uploads](/extensions/upload/) stream multipart files into storage.
- [Change tracker](/extensions/change-tracker/) records changes to objects and
  notifies the handlers that wait for them.
- [State machine](/extensions/state-machine/) runs guarded commands on a
  tracked copy and notifies the handlers of each transition.
- [Feature flags](/extensions/feature/) read the branch one adapter selects
  for an event, with adapters for a database,
  [LaunchDarkly](/extensions/feature-launchdarkly/) and
  [Unleash](/extensions/feature-unleash/).
- [Database integrations](/extensions/databases/) manage MikroORM, Drizzle and
  TypeORM connections.
- [API documents](/extensions/api-documents/) serve generated OpenAPI and
  AsyncAPI documents.
- [Renderer](/extensions/renderer/), the
  [JSX renderer](/extensions/renderer-jsx/) and
  [Email components](/extensions/email/) add injectable HTML and email rendering.
- [Outbound clients](/extensions/client/) add HTTP, gRPC, Kafka, and mail
  facades.
- [Schema generation](/extensions/schema-generation/) writes protocol
  documents from application declarations.

Use API documents when clients should fetch a live description over HTTP.
Use schema generation to write files for review, publication, or client type
generation without starting your application's transports.

Core capabilities do not import extensions. Shared contracts used on both
sides of a boundary live in core packages such as `@efkit/schema` and
`@efkit/utils`.
