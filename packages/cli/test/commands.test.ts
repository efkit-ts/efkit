import type {
  CliInvocationContext,
  CommandContext,
  CommandFields,
  CommandModel,
  CommandPayload,
} from "@efkit/cli";
import type { Class, ModuleClass } from "@efkit/core/contracts";
import type { EventErrorContext } from "@efkit/events";
import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import {
  CliInvocation,
  CliMiddlewareId,
  CliModule,
  CliPayloadMiddleware,
  Command,
  CommandLifecycle,
  commandFlags,
  declarations,
  Optional,
  Switch,
  UseCli,
} from "@efkit/cli";
import { CliInvocationLifecycle } from "@efkit/cli";
import { Module, documentation, serviceKey, UseLayer, UseModule, createToken } from "@efkit/core";
import { applyDecorators, metadata, SetMetadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { EventModule, Middleware, OnError, OnStage, UseMiddleware } from "@efkit/events";
import { Effect, Schema } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { commandBindings } from "../src/commands/bindings.js";

function run(root: ModuleClass, args: readonly string[]) {
  return Effect.runPromise(
    createApplication(root, { app: { logger: { level: "None" } } }).pipe(
      Effect.provideService(CliInvocation, { name: "test-cli", version: "1.0.0", args }),
      Effect.provide(NodeServices.layer),
    ),
  );
}

const Payload = <const Fields extends CommandFields>(fields: Fields) => {
  const { flags, decode } = commandFlags(fields);
  return applyDecorators(
    UseMiddleware(CliPayloadMiddleware, { decode }, { id: CliMiddlewareId.payload }),
    (target: Class) => {
      metadata.set(declarations.payload, target, flags);
    },
  );
};

const fields = { user: { name: Schema.NonEmptyString }, count: Schema.Int };
type Payload = CommandPayload<typeof fields>;

describe("@efkit/cli", () => {
  it("dispatches colon-separated names and rejects invalid labels", async () => {
    const calls: unknown[] = [];
    @Command({ command: "module:add" })
    @Payload({ count: Schema.Int })
    class Handler {
      handle(context: CommandContext<{ count: number }>) {
        calls.push(context.payload.count);
      }
    }
    @Module()
    @UseCli({ handlers: [Handler] })
    class Root {}
    await run(Root, ["module:add", "--count=2"]);
    expect(calls).toEqual([2]);
    for (const command of ["a::b", "a:", ":a", "toString"]) {
      expect(() => Command({ command })).toThrow(TypeError);
    }
  });

  it("rejects a second CliModule use on one module", async () => {
    @Module()
    @UseModule(CliModule.configure({ handlers: [] }))
    @UseModule(CliModule.configure({ handlers: [] }))
    class Root {}
    await expect(run(Root, [])).rejects.toThrow("CliModule is unique: Root uses it more than once");
  });

  it("UseCli resolves its options from a generator that reads a provider", async () => {
    const calls: unknown[] = [];
    @Command({ command: "generated" })
    class Handler {
      handle() {
        calls.push("generated");
      }
    }
    const Handlers = createToken<readonly (typeof Handler)[]>("handlers");
    @Module()
    @UseLayer(Handlers, [Handler])
    @UseCli(function* () {
      return { handlers: yield* serviceKey(Handlers) };
    })
    class Root {}
    await run(Root, ["generated"]);
    expect(calls).toEqual(["generated"]);
  });

  it("decodes optional and boolean flags including nested groups", async () => {
    const calls: unknown[] = [];
    const flags = { name: Schema.String, options: { count: Optional(Schema.Int), force: Switch } };
    expectTypeOf<CommandPayload<typeof flags>["options"]["count"]>().toEqualTypeOf<
      number | undefined
    >();
    expectTypeOf<CommandPayload<typeof flags>["options"]["force"]>().toEqualTypeOf<boolean>();
    @Command({ command: "flags" })
    @Payload(flags)
    class Handler {
      handle(context: CommandContext<CommandPayload<typeof flags>>) {
        calls.push(context.payload);
      }
    }
    @Module()
    @UseCli({ handlers: [Handler] })
    class Root {}
    await run(Root, ["flags", "--name=one"]);
    await run(Root, ["flags", "--name=two", "--options.count=2", "--options.force"]);
    expect(calls).toEqual([
      { name: "one", options: { force: false } },
      { name: "two", options: { count: 2, force: true } },
    ]);
    await expect(run(Root, ["flags", "--name=three", "--options.count=bad"])).rejects.toMatchObject(
      { _tag: "ShowHelp" },
    );
    await expect(run(Root, ["flags", "--options.force"])).rejects.toMatchObject({
      _tag: "ShowHelp",
    });
    await expect(run(Root, ["flags", "--name=three", "--unknown=x"])).rejects.toMatchObject({
      _tag: "ShowHelp",
    });
    expect(calls).toHaveLength(2);
  });

  it("replaces the payload attachment by its built-in ID", async () => {
    const calls: unknown[] = [];
    @Middleware()
    class CustomPayload {
      @OnStage(CommandLifecycle, "validate")
      validate(context: CommandContext) {
        Object.assign(context, { payload: { count: 99 } });
      }
    }
    @Command({ command: "custom" })
    @Payload({ count: Schema.Int })
    @UseMiddleware(CustomPayload, undefined, { id: CliMiddlewareId.payload, replace: true })
    class Handler {
      handle(context: CommandContext) {
        calls.push(context.payload);
      }
    }
    @Module()
    @UseCli({ handlers: [Handler] })
    class Root {}
    await run(Root, ["custom", "--count=2"]);
    expect(calls).toEqual([{ count: 99 }]);
  });

  it("shows the Operation description, or its summary, as a command's help text", () => {
    @Command({ command: "described" })
    @SetMetadata(documentation.operation, { description: "Greet a user." })
    class Described {
      handle() {}
    }
    @Command({ command: "summarized" })
    @SetMetadata(documentation.operation, { summary: "Greet briefly." })
    class Summarized {
      handle() {}
    }
    @Command({ command: "plain" })
    class Plain {
      handle() {}
    }
    @Module()
    @UseCli({ handlers: [Described, Summarized, Plain] })
    class Root {}
    const graph = inspectModuleGraph(Root, metadata.fork());
    expect(commandBindings(graph, CliModule).map(({ model }) => model)).toEqual([
      { command: "described", doc: "Greet a user." },
      { command: "summarized", doc: "Greet briefly." },
      { command: "plain" },
    ]);
  });

  it("dispatches a named command with a decoded nested payload and closes its scope", async () => {
    const calls: unknown[] = [];
    const model = { command: "cmd" } satisfies CommandModel;
    let invocation: CliInvocationContext | undefined;

    @Middleware()
    class InvocationStages {
      @OnStage(CliInvocationLifecycle, "command")
      command(context: CliInvocationContext) {
        invocation = context;
        calls.push(context.input.args);
        return Effect.addFinalizer(() =>
          Effect.sync(() => {
            calls.push("invocation closed");
          }),
        );
      }

      @OnStage(CliInvocationLifecycle, "out")
      out(context: CliInvocationContext) {
        expect(context).toBe(invocation);
        calls.push(["out", context.result]);
      }
    }

    @Middleware()
    class Stages {
      @OnStage(CliInvocationLifecycle, "command")
      unreachable() {
        throw new Error("Feature-local hooks must not run on the root invocation");
      }

      @OnStage(CommandLifecycle, "validate")
      validate(context: CommandContext<Payload>) {
        expect(context.parent).toBe(invocation);
        calls.push(context.payload.count);
      }

      @OnStage(CommandLifecycle, "result")
      result(context: CommandContext) {
        calls.push(context.result);
        context.result = { status: "done" };
      }
    }

    @Command(model)
    @Payload(fields)
    class CommandHandler {
      handle(context: CommandContext<Payload>) {
        calls.push(context.input.command, context.payload);
        return Effect.acquireRelease(Effect.succeed("done"), () =>
          Effect.sync(() => {
            calls.push("closed");
          }),
        );
      }
    }

    @Command({ command: "other" })
    class OtherHandler {
      handle() {
        throw new Error("Unselected command ran");
      }
    }

    @Module()
    @UseCli({ handlers: [CommandHandler, OtherHandler] })
    @UseModule(EventModule.configure({ middleware: [Stages] }))
    class Commands {}

    @Module()
    @UseModule(Commands)
    @UseCli({ handlers: [] })
    @UseModule(EventModule.configure({ middleware: [InvocationStages] }))
    class Root {}

    const args = ["cmd", "--user.name=Ada Lovelace", "--count=2"];
    await run(Root, args);
    expect(calls).toEqual([
      args,
      2,
      "cmd",
      { user: { name: "Ada Lovelace" }, count: 2 },
      "done",
      "closed",
      ["out", { status: "done" }],
      "invocation closed",
    ]);
  });

  it("rejects a guard hook on a CLI command", () => {
    // @ts-expect-error CLI commands do not expose a guard stage.
    expect(() => OnStage(CommandLifecycle, "guard")).toThrow("Unknown middleware stage");
  });

  it.each([
    ["cmd", "--name=Ada", "--count=1"],
    ["cmd", "--user.name=Ada"],
    ["cmd", "--user.name=", "--count=1"],
    ["cmd", "--user.name=Ada", "--count=abc"],
  ])("rejects malformed or undeclared flags before dispatch: %j %j %j", async (...args) => {
    const calls: string[] = [];
    @Command({ command: "cmd" })
    @Payload(fields)
    class CommandHandler {
      handle() {
        calls.push("handle");
      }
    }

    @Module()
    @UseCli({ handlers: [CommandHandler] })
    class Root {}

    await expect(run(Root, args)).rejects.toMatchObject({ _tag: "ShowHelp" });
    expect(calls).toEqual([]);
  });

  it("reports usage and output failures to the root and command failures to their owner", async () => {
    const reports: unknown[] = [];
    const outputs: unknown[] = [];
    const failure = new Error("command failed");
    const outputFailure = new Error("output failed");

    @Middleware()
    class Output {
      @OnStage(CliInvocationLifecycle, "out")
      out(context: CliInvocationContext) {
        outputs.push(context.result);
        if (context.result !== undefined) {
          throw outputFailure;
        }
      }
    }

    @OnError(Error)
    class RootErrors {
      handle(context: EventErrorContext) {
        reports.push(["root", context.step, context.input]);
      }
    }

    @OnError(Error)
    class FeatureErrors {
      handle(context: EventErrorContext) {
        reports.push(["feature", context.step, context.input]);
      }
    }

    @Command({ command: "cmd" })
    @Payload({ count: Schema.Int })
    class CommandHandler {
      handle(context: CommandContext<{ count: number }>) {
        if (context.payload.count === 1) {
          throw failure;
        }
        return context.payload.count;
      }
    }

    @Module()
    @UseCli({ handlers: [CommandHandler], errorHandlers: [FeatureErrors] })
    class Feature {}

    @Module()
    @UseModule(Feature)
    @UseCli({ handlers: [], errorHandlers: [RootErrors] })
    @UseModule(EventModule.configure({ middleware: [Output] }))
    class Root {}

    await run(Root, ["--help"]);
    expect(reports).toEqual([]);
    await expect(run(Root, ["missing"])).rejects.toMatchObject({ _tag: "ShowHelp" });
    await expect(run(Root, ["cmd", "--count=abc"])).rejects.toMatchObject({ _tag: "ShowHelp" });
    await expect(run(Root, ["cmd", "--count=1"])).rejects.toBe(failure);
    await expect(run(Root, ["cmd", "--count=0"])).rejects.toBe(outputFailure);
    expect(outputs).toEqual([undefined, 0]);
    expect(reports).toEqual([
      ["root", "cli.invocation", expect.objectContaining({ _tag: "ShowHelp" })],
      ["feature", "cli.command", expect.objectContaining({ _tag: "ShowHelp" })],
      ["feature", "cli.command", failure],
      ["root", "cli.invocation", outputFailure],
    ]);
  });

  it("rejects duplicate command names during composition", async () => {
    @Command({ command: "cmd" })
    class First {
      handle() {}
    }
    @Command({ command: "cmd" })
    class Second {
      handle() {}
    }

    @Module()
    @UseCli({ handlers: [First, Second] })
    class Root {}

    await expect(run(Root, ["cmd"])).rejects.toThrow("Multiple CLI handlers for cmd");
  });
});
