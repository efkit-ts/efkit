---
title: Example applications
description: Find runnable Efkit applications in the development workspace.
---

The tutorials use the project from [Installation](/get-started/installation/).
The other examples run from the Efkit development workspace.

| Example                                                                                                | What it demonstrates                                             | Prerequisites                                  |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ---------------------------------------------- |
| [First application](/get-started/first-application/)                                                   | A finite CLI command and injected service.                       | The tutorial project.                          |
| [First HTTP route](/get-started/first-http/)                                                           | A validated route on Node or Bun.                                | The tutorial project.                          |
| [CLI](https://github.com/efkit-ts/efkit/tree/main/examples/example-cli)                                | A greeting module and Pino logging.                              | No external service.                           |
| [gRPC](https://github.com/efkit-ts/efkit/tree/main/examples/example-grpc)                              | Unary gRPC and proto generation.                                 | `grpcurl` for the documented client call.      |
| [Kafka](https://github.com/efkit-ts/efkit/tree/main/examples/example-kafka)                            | A consumer and publisher sharing a KafkaJS instance.             | A dedicated Kafka broker and topics.           |
| [tRPC, JSON-RPC and Socket.IO](https://github.com/efkit-ts/efkit/tree/main/examples/example-protocols) | A tRPC and JSON-RPC HTTP server and a separate Socket.IO server. | A Socket.IO client for the documented message. |
| [uWebSockets](https://github.com/efkit-ts/efkit/tree/main/examples/example-uws)                        | HTTP, streaming, and HTTP-hosted WebSockets.                     | A supported native Node platform.              |
| [UI](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui-ripple)                           | Server-rendered pages, layouts, and slots with Ripple.           | Node.js and the workspace dependencies.        |
| [UI on React](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui-react)                   | The same pages, layouts, and slots with React components.        | Node.js and the workspace dependencies.        |

Run the CLI example from the repository root with `pnpm example:cli Ada`.
The other example READMEs contain their setup and commands.
