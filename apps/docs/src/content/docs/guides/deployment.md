---
title: Deploy and shut down an application
description: Give the host control of the server and shutdown.
---

Build the application with `efkitCompiler()` before deploying it. The
[HTTP tutorial](/get-started/first-http/) shows a Node host with uWebSockets.js
and a Bun host with `BunHttpServer`. Each supplies its server layer and runs
the application with its runtime.

Choose a listen address and port for your environment. The tutorial binds to
`127.0.0.1`; an external proxy or a different explicit host configuration is
needed for traffic outside that machine. Set `PORT` to change the tutorial's
port.

Send SIGINT or SIGTERM to the Node process to interrupt the application.
Efkit stops and drains modules and closes scoped resources. The host owns the
process and reports failures. `app.shutdown.timeout` limits module stop and
drain hooks but does not cut resource finalizers.

See [application lifecycle](/fundamentals/lifecycle/) for stage order and
the [uWebSockets example](https://github.com/efkit-ts/efkit/tree/main/examples/example-uws)
for a larger app with streaming HTTP and WebSocket routes.
