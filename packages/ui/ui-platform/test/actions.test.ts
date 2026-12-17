import type { ModuleClass } from "@efkit/core/contracts";
import type { Scope } from "effect";
import { createApplication } from "@efkit/app";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Schema } from "effect";
import { HttpEffect, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { describe, expect, it } from "vitest";
import type { ActionContext } from "../src/index.js";
import { Action, refreshHeader, refresh, ServerAction, UiPlatform, UseUi } from "../src/index.js";

class Directory extends Context.Service<Directory, { readonly find: (id: string) => string }>()(
  "test/Directory",
) {}

const FindUser = ServerAction.make("users.find", {
  input: Schema.Struct({ id: Schema.String }),
  output: Schema.Struct({ name: Schema.String }),
});

const Rename = ServerAction.make("users.rename", {
  input: Schema.Struct({ id: Schema.String, name: Schema.String }),
});

@Action(FindUser)
class FindUserAction {
  *handle({ payload }: ActionContext<typeof FindUser>) {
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

@Module()
@UseLayer({ token: Directory, use: { find: (id: string) => `user-${id}` } })
@UseUi("/users", { routes: [], actions: [FindUserAction, RenameAction] })
class UsersModule {}

@Module({ visibility: "global" })
@UseLayer(UiPlatform, { render: async () => ({ head: "", body: "" }) })
class RendererModule {}

@Module()
@UseModule(RendererModule)
@UseModule(UsersModule)
@UseUi("/", { routes: [] })
class AppModule {}

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

/** Serves the application in process, posts once, and returns the status, headers and body. */
function post(
  root: ModuleClass,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const served = Deferred.makeUnsafe<HttpApp, unknown>();
  const server = HttpServer.make({
    address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
    serve: (app) => Deferred.succeed(served, app),
  });
  const request = HttpServerRequest.fromWeb(
    new Request(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
  const send = Effect.flatMap(Deferred.await(served), (app) =>
    Effect.scoped(
      Effect.gen(function* () {
        const response = yield* Deferred.make<HttpServerResponse.HttpServerResponse>();
        yield* Effect.exit(
          HttpEffect.toHandled(app, (_, result) => Deferred.succeed(response, result)).pipe(
            Effect.provideService(HttpServerRequest.HttpServerRequest, request),
          ),
        );
        const web = HttpServerResponse.toWeb(yield* Deferred.await(response));
        return {
          status: web.status,
          headers: web.headers,
          body: yield* Effect.promise(() => web.text()),
        };
      }),
    ),
  );
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkScoped(
          createApplication(root).pipe(Effect.provideService(HttpServer.HttpServer, server)),
        );
        const result = yield* send;
        yield* Fiber.interrupt(fiber);
        const exit = yield* Fiber.await(fiber);
        if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
          return yield* Effect.failCause(exit.cause);
        }
        return result;
      }),
    ),
  );
}

const call = "/_$_efkit_ui_$_/call/";

describe("@UseUi actions", () => {
  it("runs the handler in its module with the input its Schema decoded, and answers its value", async () => {
    const response = await post(AppModule, `${call}users.find`, { id: "7" });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ name: "user-7" });
  });

  it("refuses an input its Schema cannot decode before the handler runs", async () => {
    const response = await post(AppModule, `${call}users.find`, { id: 7 });
    expect(response.status).not.toBe(200);
  });

  it("answers 404 for an action nobody declared, and 403 to a cross-site call", async () => {
    expect((await post(AppModule, `${call}users.none`, {})).status).toBe(404);
    const cross = await post(
      AppModule,
      `${call}users.find`,
      { id: "7" },
      { origin: "http://evil.test" },
    );
    expect(cross.status).toBe(403);
  });

  it("says in its answer that the action asked for the page to refresh", async () => {
    const response = await post(AppModule, `${call}users.rename`, { id: "7", name: "Ada" });
    expect(response.status).toBe(200);
    expect(response.headers.get(refreshHeader)).toBe("1");
  });

  it("rejects an action that is not defined with ServerAction.make, and a name that is not a name", () => {
    expect(() => Action(undefined as never)).toThrow("ServerAction.make");
    expect(() => ServerAction.make("bad name", { input: Schema.String })).toThrow("letters");
  });
});
