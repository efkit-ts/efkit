# @efkit/create

## 3.2.0-alpha.15

- feat(ui)!: unify UI services and add WebSocket and EventSource (#151)

## 3.2.0-alpha.14

- feat(ui)!: add UI feature suite, event bus and API clients (#149)
- refactor(ui)!: remove Effect Atom from UI packages (#148)
- perf(docs): narrow per-entry TypeDoc projects (#146)

## 3.2.0-alpha.12

- fix!: resolve SonarQube findings across the workspace (#144)

## 3.2.0-alpha.11

- feat(ui)!: add React as a second runtime for Efkit UI (#143)

## 3.2.0-alpha.10

- fix(ui): fix the Effect.tryPromise catch smell at its cause (#142)

## 3.2.0-alpha.9

- fix(ui): close a slot page without a request, and keep the example's .tsrx files type-checked (#140)

## 3.2.0-alpha.8

- feat(ui)!: mount pages as handlers of their modules, and dispatch actions from components (#137)

## 3.2.0-alpha.7

- feat(ui)!: payload endpoint, validators, cancel, refresh, prefetch, and one-object href (#136)

## 3.2.0-alpha.6

- feat(ui)!: name slots, render a page as a slot, and keep what a navigation did not change (#135)

## 3.2.0-alpha.5

- feat(ui)!: load less on a navigation, and scope what a layout is given (#134)

## 3.2.0-alpha.4

- feat(ui): add typed routing and Ripple tooling (#133)

## 3.2.0-alpha.3

- fix(docs): find a tagged package's manifest by its name, not its folder (#132)
- feat(ui): typed router, import aliases, assets and src/shared for Efkit UI (#131)
- feat(ui): run and build UI applications with @efkit/vite (#129)
- docs(site): publish llms.txt for language models (#130)
- docs(ui): write the Efkit UI guide (#127)

## 3.2.0-alpha.2

- feat(docs): list a later alpha beside the latest stable in the version selector (#120)

## 3.2.0-alpha.1

- docs(roadmap): clear the Efkit UI and JSON-RPC items (#119)
- docs(ui): add the Efkit UI plan and Ripple proof of concept (#116)
- feat(rpc-jsonrpc): serve JSON-RPC 2.0 with an OpenRPC document (#115)
- fix(ci): unblock stable release checks (#111)
- feat(release)!: prepare stable v3 (#110)
- docs: add the MIT license (#108)
- feat(docs): label the stable version menu by major and channel (#105)
- fix(docs): restore version links in legacy snapshots (#87)
- feat(docs): version alpha snapshots by major instead of next (#84)
- fix(ci): deploy documentation from a separate job (#76)
- fix(docs): assemble archives with the hydrated version selector (#75)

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

No changes in this release.
