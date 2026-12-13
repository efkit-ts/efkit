# @efkit/cli

[![npm](https://img.shields.io/npm/v/@efkit/cli/alpha)](https://www.npmjs.com/package/@efkit/cli)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/cli/cli)

Declare commands as Efkit event handlers. Effect CLI parses arguments and
generates `--help`; the selected handler runs with Efkit DI, middleware and
scoped cleanup. The host supplies the invocation and platform services.
On Node.js, `NodeServices.layer` includes Effect's `Terminal` for interactive
input and output.

```ts
import type { CommandContext, CommandPayload } from "@efkit/cli";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation, Command, UseCli } from "@efkit/cli";
import { Module } from "@efkit/core";
import { Operation } from "@efkit/schema";
import { Payload } from "@efkit/schema/cli";
import { Effect, Schema, Terminal } from "effect";

const name = Schema.NonEmptyString;
const fields = { user: { name } };

@Command({ command: "cmd" })
@Operation({ description: "Greet a user." })
@Payload(fields)
class CmdCommandHandler {
  handle(ctx: CommandContext<CommandPayload<typeof fields>>) {
    return Effect.flatMap(Terminal.Terminal, (terminal) =>
      terminal.display(`Hello, ${ctx.payload.user.name}!\n`),
    );
  }
}

@Module()
@UseCli({ handlers: [CmdCommandHandler] })
class AppModule {}

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provideService(CliInvocation, {
      name: "example",
      version: "1.0.0",
      args: process.argv.slice(2),
    }),
    Effect.provide(NodeServices.layer),
  ),
);
```

```sh
node dist/cli.js cmd --user.name="Ada"
```

Keys become flag names: `@Payload({ name })` declares `--name`,
and `@Payload({ user: { name } })` declares `--user.name`. Nested plain objects
group flags; schema leaves decode and validate their text values. The first
version supports single text values. Omit `@Payload` for a
command with no flags. Unknown flags and missing required flags fail before
dispatch. Invalid values fail in the selected command's `validate` stage.

`@Operation({ description })` from
[`@efkit/schema`](../../schemas/schema/README.md#operation-and-response-metadata) is the
text `--help` shows for a command. A command without a description shows its
`summary` instead.

## Optional and boolean flags

Use `Optional(schema)` for an optional text flag and `Switch` for a boolean
flag, both imported from `@efkit/cli`. An absent optional flag is omitted
from the payload; an absent switch is `false`.

```ts
const fields = { name: Schema.String, adapter: Optional(Schema.String), force: Switch };
```

Command names may include colon-separated segments, such as `module:add`.

The [command lifecycle](../../../docs/lifecycles.md#cli-one-lifecycle-per-command)
starts with `@OnStage(CliInvocationLifecycle, "command")`, which runs before
Effect CLI selects a command. Use global middleware for app-wide hooks, or
`@UseCli({ handlers: [] })` to attach root-local hooks when commands live in
feature modules. The selected command runs its own `CommandLifecycle`:
`validate` → `handle` → `result`. After the command scope closes, the outer
`@OnStage(CliInvocationLifecycle, "out")` hook can read the command's final
`context.result`, format it and write it to stdout. Successful `--help` also
reaches `out`, but has no command result.

Register `@OnError()` handlers with `@UseCli({ handlers, errorHandlers })`.
Usage errors before the command event and `out` failures go to the root
module; schema validation, handler and result failures go to the command's
owner. Successful `--help` does not dispatch an error. Error handlers
report failures without swallowing them.

Interactive prompts and the work between them belong in the handler. A handler's
return value is not printed automatically; opt in by writing from an `out`
hook. Keep listeners out of the CLI module graph so the application can exit
when the command finishes.

See the [gRPC example](../../../examples/example-grpc/README.md) for a runnable command
that exports a server contract without starting the server.

## Middleware replacement

`CliMiddlewareId.payload` identifies the middleware attached by `@Payload`.
See [replacing middleware](https://github.com/efkit-ts/efkit/blob/main/apps/docs/src/content/docs/fundamentals/events.md#replacing-middleware).
