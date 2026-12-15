import type { ModuleClass } from "@efkit/core/contracts";
import type {
  UiComponent,
  UiEnvironment,
  UiPageInput,
  UiPageModule,
  UiPlatformContract,
  UiView,
} from "@efkit/ui-platform";
import type { Scope } from "effect";
import { createApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Layout, Page, UiPlatform, UseUi } from "@efkit/ui-platform";
import { Cause, Context, Deferred, Effect, Exit, Fiber } from "effect";
import { HttpEffect, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { describe, expect, it } from "vitest";

class Greeting {
  hello(name: string) {
    return `Hello ${name}`;
  }
}

class Title extends Context.Service<Title, string>()("test/Title") {}

const record: string[] = [];

interface ViewProps extends Record<string, unknown> {
  readonly children?: unknown;
  readonly environment: UiEnvironment;
  readonly params: Readonly<Record<string, string>>;
  readonly data: unknown;
  readonly parents: readonly unknown[];
}

/** Awaits each component with its props: the layouts outside, the page inside. */
const stubRenderer: UiPlatformContract = {
  async render(view: UiView) {
    const render = async (component: UiComponent, props: ViewProps) =>
      String(await component(props as never));
    let body = await render(view.page.component, view.page.props as ViewProps);
    for (const { component, environment } of view.layouts.toReversed()) {
      body = await render(component, {
        children: body,
        environment,
        params: view.page.props.params,
        data: view.page.props.data,
        parents: view.page.props.parents,
      });
    }
    return { head: "", body };
  },
};

async function LayoutComponent(props: ViewProps) {
  const title = await props.environment.run(function* () {
    return yield* Title;
  });
  return `<layout title="${title}">${String(props.children)}</layout>`;
}

function PageComponent(props: ViewProps) {
  const data = JSON.stringify(props.data);
  const parents = JSON.stringify(props.parents);
  const params = JSON.stringify(props.params);
  return `<page params=${params} data=${data} parents=${parents}/>`;
}

@Layout(LayoutComponent)
@UseLayer(Title, "Efkit")
class AppLayoutModule {}

@Page(PageComponent, { path: "/", layout: AppLayoutModule })
class HomeModule {}

@Page(PageComponent, "/users")
@UseLayer(Greeting)
class UsersModule implements UiPageModule<string> {
  *load(input: UiPageInput) {
    record.push("users");
    const greeting = yield* serviceKey(Greeting);
    return `users:${greeting.hello(input.path)}`;
  }
}

@Page(PageComponent, { path: "/:id", parent: UsersModule })
class UserModule implements UiPageModule<string> {
  *load(input: UiPageInput) {
    record.push("user");
    const greeting = yield* serviceKey(Greeting);
    return `${String(input.parents[0])}|user:${greeting.hello(input.params.id ?? "")}`;
  }
}

/** Reads a service its module cannot see. */
@Page(PageComponent, "/hidden")
class HiddenModule implements UiPageModule<string> {
  *load() {
    yield* serviceKey(Title);
    return "hidden";
  }
}

@Page(PageComponent, "/fail")
class FailModule implements UiPageModule<string> {
  *load(): Generator<unknown, string, unknown> {
    throw new Error("load failed");
  }
}

@Module({ visibility: "global" })
@UseLayer(UiPlatform, stubRenderer)
class StubRendererModule {}

@Module()
@UseModule(StubRendererModule)
@UseUi({ path: "/", pages: [HomeModule, UsersModule, UserModule, HiddenModule, FailModule] })
class AppModule {}

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

/** Runs the application until `done` settles; an application failure fails the test. */
const runUntil = Effect.fnUntraced(function* (
  application: Effect.Effect<void, unknown>,
  done: Effect.Effect<{ status: number; body: string }, unknown>,
) {
  const fiber = yield* Effect.forkScoped(application);
  const stopped = Effect.flatMap(Fiber.await(fiber), (exit) =>
    Exit.isSuccess(exit)
      ? Effect.die("The application stopped early")
      : Effect.failCause(exit.cause),
  );
  const result = yield* Effect.exit(Effect.raceFirst(done, stopped));
  yield* Fiber.interrupt(fiber);
  const exit = yield* Fiber.await(fiber);
  if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
    return yield* Effect.failCause(exit.cause);
  }
  return yield* result;
}, Effect.scoped);

/** Serves one application in process, sends one request, and returns the status and body. */
function get(root: ModuleClass, path: string): Promise<{ status: number; body: string }> {
  const served = Deferred.makeUnsafe<HttpApp, unknown>();
  const server = HttpServer.make({
    address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
    serve: (app) => Deferred.succeed(served, app),
  });
  const request = HttpServerRequest.fromWeb(new Request(`http://localhost${path}`));
  const send = Effect.flatMap(Deferred.await(served), (app) =>
    Effect.scoped(
      Effect.gen(function* () {
        const response = yield* Deferred.make<HttpServerResponse.HttpServerResponse>();
        // `toHandled` answers a failed request with 500 and a miss with 404, as the server does.
        yield* Effect.exit(
          HttpEffect.toHandled(app, (_, result) => Deferred.succeed(response, result)).pipe(
            Effect.provideService(HttpServerRequest.HttpServerRequest, request),
          ),
        );
        const result = yield* Deferred.await(response);
        const web = HttpServerResponse.toWeb(result);
        return { status: web.status, body: yield* Effect.promise(() => web.text()) };
      }),
    ),
  );
  return Effect.runPromise(
    runUntil(
      createApplication(root).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
        Effect.onExit((exit) =>
          Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
        ),
      ),
      send,
    ),
  );
}

describe("UI pages", () => {
  it("serves a page's @Get route inside its layout, each reading its module's services", async () => {
    const response = await get(AppModule, "/");
    expect(response.status).toBe(200);
    expect(response.body).toContain(
      '<layout title="Efkit"><page params={} data=undefined parents=[]/></layout>',
    );
  });

  it("nests a page's route under its parent page's and runs each load() in order", async () => {
    record.length = 0;
    const response = await get(AppModule, "/users/42");
    expect(response.status).toBe(200);
    expect(response.body).toContain(
      'params={"id":"42"} data="users:Hello /users/:id|user:Hello 42"',
    );
    expect(record).toEqual(["users", "user"]);
  });

  it("fails a page whose load() reads a service its module cannot see", async () => {
    const response = await get(AppModule, "/hidden");
    expect(response.status).toBe(500);
  });

  it("fails a page whose load() fails", async () => {
    const response = await get(AppModule, "/fail");
    expect(response.status).toBe(500);
  });

  it("answers 404 outside the pages, as HTTP does", async () => {
    const response = await get(AppModule, "/nowhere");
    expect(response.status).toBe(404);
  });

  it("fails startup when no module provides a renderer", async () => {
    @Module()
    @UseUi({ path: "/", pages: [HomeModule] })
    class NoRenderer {}
    await expect(get(NoRenderer, "/")).rejects.toThrow("Missing provider: efkit/ui/UiPlatform");
  });
});
