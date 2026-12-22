import type { ModuleClass, ModuleContext } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { Dispatcher } from "@efkit/events";
import { Cause, Context, Effect, Exit, Fiber, Schema } from "effect";
import { HttpServer } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { describe, expect, it } from "vitest";
import type { ActionContext } from "../src/index.js";
import { Action, refresh, UiPlatform, UseUi } from "../src/index.js";

class Directory extends Context.Service<Directory, { readonly find: (id: string) => string }>()(
  "test/Directory",
) {}

class FindUser extends Schema.TaggedClass<FindUser>()("users.find", { id: Schema.String }) {}

class Rename extends Schema.TaggedClass<Rename>()("users.rename", {
  id: Schema.String,
  name: Schema.String,
}) {}

const found: unknown[] = [];

@Action(FindUser)
class FindUserAction {
  *handle({ payload }: ActionContext<typeof FindUser>) {
    found.push(payload);
    return { name: (yield* Directory).find(payload.id) };
  }
}

@Action(Rename)
class RenameAction {
  handle(_context: ActionContext<typeof Rename>) {
    refresh();
    return "done";
  }
}

let announce: (dispatcher: Dispatcher) => void = () => {};

@Module()
@UseLayer({ token: Directory, use: { find: (id: string) => `user-${id}` } })
@UseUi("/users", { routes: [], actions: [FindUserAction, RenameAction] })
class UsersModule {
  onApplicationExecute(module: ModuleContext) {
    announce(module.get(Dispatcher));
  }
}

@Module({ visibility: "global" })
@UseLayer(UiPlatform, { render: async () => ({ head: "", body: "" }) })
class RendererModule {}

@Module()
@UseModule(RendererModule)
@UseModule(UsersModule)
@UseUi("/", { routes: [] })
class AppModule {}

const server = HttpServer.make({
  address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
  serve: () => Effect.void,
});

/** Starts the application and hands the dispatcher of the module that lists the actions to `run`. */
function withDispatcher<A>(run: (dispatcher: Dispatcher) => Promise<A>): Promise<A> {
  const ready = new Promise<Dispatcher>((resolve) => {
    announce = resolve;
  });
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkScoped(
          createApplication(AppModule).pipe(Effect.provideService(HttpServer.HttpServer, server)),
        );
        const result = yield* Effect.promise(async () => run(await ready));
        yield* Fiber.interrupt(fiber);
        return result;
      }),
    ),
  );
}

const dispatch = (name: string, input: unknown) =>
  withDispatcher((dispatcher) => Effect.runPromiseExit(dispatcher.dispatchEffect(name, input)));

describe("@UseUi actions", () => {
  it("runs the handler in its module with the plain input decoded into the action's class, and answers its value", async () => {
    found.length = 0;
    const exit = await dispatch("users.find", { _tag: "users.find", id: "7" });
    expect(exit).toEqual(Exit.succeed({ name: "user-7" }));
    expect(found).toHaveLength(1);
    expect(found[0]).toBeInstanceOf(FindUser);
  });

  it("refuses an input its Schema cannot decode before the handler runs", async () => {
    found.length = 0;
    const exit = await dispatch("users.find", { _tag: "users.find", id: 7 });
    expect(Exit.isFailure(exit) && Schema.isSchemaError(Cause.squash(exit.cause))).toBe(true);
    expect(found).toEqual([]);
  });

  it("fails an action nobody declared", async () => {
    const exit = await dispatch("users.none", {});
    expect(Exit.isFailure(exit) && String(Cause.squash(exit.cause))).toContain(
      "No dispatcher handler registered for users.none",
    );
  });

  it("asks for a refresh only while the actions route runs it", async () => {
    const exit = await dispatch("users.rename", { _tag: "users.rename", id: "7", name: "Ada" });
    expect(Exit.isFailure(exit)).toBe(true);
  });

  it("rejects a handler that is not an action class made with Schema.TaggedClass", () => {
    expect(() => Action(undefined as never)).toThrow("Schema.TaggedClass");
    expect(() => Action(Schema.Struct({ id: Schema.String }))).toThrow("Schema.TaggedClass");
  });

  it("fails at startup when two actions share one tag", async () => {
    @Action(FindUser)
    class Again {
      handle(_context: ActionContext<typeof FindUser>) {}
    }

    @Module()
    @UseUi("/other", { routes: [], actions: [Again] })
    class OtherModule {}

    @Module()
    @UseModule(RendererModule)
    @UseModule(UsersModule)
    @UseModule(OtherModule)
    @UseUi("/", { routes: [] })
    class Clash {}

    await expect(
      Effect.runPromise(
        createApplication(Clash as ModuleClass).pipe(
          Effect.provideService(HttpServer.HttpServer, server),
        ),
      ),
    ).rejects.toThrow(/declared twice|registered more than once/);
  });

  it("rejects an action that is not marked with @Action()", () => {
    class Unmarked {
      handle() {}
    }
    class Host {}
    expect(() => UseUi("/", { routes: [], actions: [Unmarked] })(Host)).toThrow(
      "Unmarked must be marked with @Action()",
    );
  });
});
