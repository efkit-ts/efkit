---
title: Effect in Efkit
description: Understand how Efkit runs modules and manages resources.
---

import BuildingBlocks from "../../../components/BuildingBlocks.astro";

Efkit uses Effect for dependency acquisition, execution, and resource
lifetimes. Modules and decorators describe an application. Efkit turns those
declarations into scoped Effect execution.

<BuildingBlocks />

- **Layers** register providers and their lifetimes. A provider is a class, a
  value, or a factory; Effect acquires it in a scope and releases it when the
  scope ends.
- **Events** carry inbound work through a lifecycle: middleware hooks run
  around the handler, and a top-level dispatch is one DI operation.
- **Adapters** stand behind transports and integrations. A module selects its
  adapter by token; a definition registers the provider that builds it.

An application service can be an ordinary synchronous or Promise-returning
class. A handler can return a plain value, a Promise, or an Effect. Prefer
a generator with `yield* serviceKey` when the handler needs an injected
service. See [handler methods](/fundamentals/events/#handler-methods) for
examples of each form.

`createApplication` produces an Effect. The host runs it and provides
platform services such as an HTTP server. The
[first application](/get-started/first-application/) uses
`NodeRuntime.runMain` at that boundary. The
[application lifecycle](/fundamentals/lifecycle/) explains readiness and
cleanup.

For general Effect concepts and examples, see the
[Effect documentation](https://effect.website/docs/). For the generated
service-key bindings, see the [compiler guide](/tooling/compiler/). To
compose the building blocks into a module of your own, see
[Write your extension](/extensions/write-your-extension/).
