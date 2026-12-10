# @efkit/file-storage

## 2.0.1

- fix(docs): restore version links in legacy snapshots (#87)

## 2.0.0

- feat(docs): version alpha snapshots by major instead of next (#84)

## 1.0.2

- fix(ci): deploy documentation from a separate job (#76)
- fix(docs): assemble archives with the hydrated version selector (#75)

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

- 70260c0: Add scoped file storage and client-streaming gRPC. Replace `GrpcMethod.unary`
  with `stream`; unary methods default to `false`.
