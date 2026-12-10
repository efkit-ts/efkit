# @efkit/cli

## 2.0.0-alpha.2

- fix(docs): keep the site square except shadcn components (#78)
- fix(docs): give each extension package its own sidebar page (#77)

## 2.0.0-alpha.1

- fix(docs): serve a page without the version selector as built (#74)

## 2.0.0-alpha.0

- feat!: milestone 3 (configuration adapter, CloudEvents, unique modules, extensions, docs UI) (#71)

## 1.1.0-alpha.0

- feat: add typed event dispatch and string utilities (#60)
- fix(ci): wait for npm registry propagation (#48)
- fix(ci): restore npm token publishing (#47)
- docs: remove CI/CD redesign roadmap (#45)
- feat: automate releases and version documentation (#40)
- docs(releasing): the docs site deploys on its own, not with a release
- fix(docs): serve the site from its GitHub Pages sub-path, and deploy it on its own
- docs(releasing): walk through a release step by step

## 1.0.1

- fix(ci): wait for npm registry propagation (#48)

## 1.0.0

- fix(ci): restore npm token publishing (#47)
- docs: remove CI/CD redesign roadmap (#45)
- feat: automate releases and version documentation (#40)
- docs(releasing): the docs site deploys on its own, not with a release
- fix(docs): serve the site from its GitHub Pages sub-path, and deploy it on its own
- docs(releasing): walk through a release step by step

## 1.0.0-alpha.0

### Minor Changes

- 579e851: BREAKING: `@efkit/cli` removes the `Doc` decorator. Document a command with `Operation` from `@efkit/schema`; its help shows the operation's `description` or, when absent, its `summary`.

  BREAKING: `Operation` in `@efkit/schema` accepts only the OpenAPI operation fields that do not define the operation's type: `tags`, `summary`, `description`, `externalDocs`, `operationId`, `deprecated`, `security`, `servers` and `x-*` extensions. `parameters`, `requestBody`, `responses` and `callbacks` are no longer accepted.

  `@efkit/schema-cli` merges the declared operation metadata into HTTP and tRPC OpenAPI operations and keeps a declared `operationId`. tRPC OpenAPI operations and AsyncAPI operations now carry the declared `summary` and `description`.

### Patch Changes

- Updated dependencies [e24052f]
  - @efkit/core@1.0.0-alpha.0
  - @efkit/events@1.0.0-alpha.0
