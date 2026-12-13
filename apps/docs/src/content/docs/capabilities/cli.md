---
title: CLI applications
description: Register commands and run them through the host.
---

To create or modify an Efkit project, use the [Efkit CLI](/tooling/scaffolding/).
This page is about writing your own commands.

`@efkit/cli` uses Effect CLI to parse arguments and dispatch registered
handlers. The host supplies `CliInvocation` and platform services. The
[first application](/get-started/first-application/) builds and runs a finite
command with a service.

Declare a handler with `@Command`, then include it in
`UseCli({ handlers: [...] })`. `@Payload` from `@efkit/schema/cli` can declare
schema-backed flags. Here `name` becomes the required `--name` flag:

```ts
import { Command, UseCli, type CommandContext, type CommandPayload } from "@efkit/cli";
import { Module } from "@efkit/core";
import { Payload } from "@efkit/schema/cli";
import { Schema } from "effect";

const fields = { name: Schema.NonEmptyString };

@Command({ command: "greet" })
@Payload(fields)
class Greet {
  handle(context: CommandContext<CommandPayload<typeof fields>>) {
    console.log(`Hello, ${context.payload.name}!`);
  }
}

@Module()
@UseCli({ handlers: [Greet] })
class CliModule {}
```

In the same entry point, start the module with Node platform services and the
actual arguments:

```ts
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { Effect } from "effect";

NodeRuntime.runMain(
  createApplication(CliModule).pipe(
    Effect.provideService(CliInvocation, {
      name: "greetings",
      version: "1.0.0",
      args: process.argv.slice(2),
    }),
    Effect.provide(NodeServices.layer),
  ),
);
```

Build the entry point with the Efkit compiler, then run its output:

```sh
node dist/cli.js greet --name Ada
```

Use the actual output path if it differs. A handler's return value is not
printed; the handler or middleware writes its own output.

The [CLI package guide](https://github.com/efkit-ts/efkit/tree/main/packages/cli/cli)
describes flags and middleware. See the [`@efkit/cli` reference](/api/cli/)
and [`@efkit/schema/cli` reference](/api/schema--cli/).
