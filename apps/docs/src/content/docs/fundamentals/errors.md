---
title: Errors and troubleshooting
description: Locate failures and register error handlers.
---

Failures during startup or execution reach the host running the application.
The host decides how to report them. A missing provider, an inaccessible
module, or a provider cycle fails during application preparation or
acquisition. Check that the provider is registered and visible to the module
that reads it. See [module visibility](/fundamentals/modules/#visibility).

For event failures, register error handlers in the capability's
`errorHandlers` list. Efkit tries the failing module's list first, then the
root module's list. The first matching handler in each list wins. An unmarked
handler is a catch-all, so put it after more specific handlers.

An unexpected uncaught HTTP error returns status `500` without sending the
exception to the client. A validation failure in the
[HTTP tutorial](/get-started/first-http/) returns `400`. A deliberately
returned error response is not an escaped failure.

If a `serviceKey` read fails unexpectedly, check that the application build
uses `efkitCompiler()` and that the provider is visible. The CLI configures
the compiler when it scaffolds a project. If you use a custom build, see
[Compiler and builds](/tooling/compiler/).

See the [event error handling tests](https://github.com/efkit-ts/efkit/tree/main/packages/core/events/test)
and [HTTP error handling tests](https://github.com/efkit-ts/efkit/tree/main/packages/http/http/test).
The [middleware example](/guides/middleware-errors/) reports an error and
observes the original failure at the caller.
