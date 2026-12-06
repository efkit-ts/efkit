---
title: Effect in Efkit
description: Understand how Efkit runs modules and manages resources.
---

Efkit uses Effect for dependency acquisition, execution, and resource
lifetimes. Modules and decorators describe an application. Efkit turns those
declarations into scoped Effect execution.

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
service-key bindings, see the [compiler guide](/tooling/compiler/).
