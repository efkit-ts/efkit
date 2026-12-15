import type { UiPageModule } from "@efkit/ui-platform";
import { Module, UseLayer, UseModule, serviceKey } from "@efkit/core";
import { Get, UseHttp } from "@efkit/http";
import { Page, UseUi } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { requestResources } from "../fixtures/request-resources";
import { RequestUser } from "../fixtures/request-user";
import { requestUser } from "../fixtures/request-user-provider";
import { Boom, RequestFacts } from "../fixtures/request.tsrx";
import { serve } from "./serve";

@Get("/api/users")
class ListUsers {
  handle() {
    return HttpServerResponse.json([{ id: 1 }, { id: 2 }]);
  }
}

@Page(RequestFacts, "/request")
@UseLayer(requestUser)
class RequestModule implements UiPageModule<string> {
  *load() {
    const user = yield* serviceKey(RequestUser);
    return `load:user-${user.id}`;
  }
}

@Page(RequestFacts, "/slow")
@UseModule(RequestModule)
class SlowModule implements UiPageModule<string> {
  *load() {
    yield* serviceKey(RequestUser);
    yield* Effect.sleep(2000);
    return "slow";
  }
}

/** Acquires a request value, then its component fails the render. */
@Page(Boom, "/boom")
@UseModule(RequestModule)
class BoomModule implements UiPageModule<string> {
  *load() {
    yield* serviceKey(RequestUser);
    return "never rendered";
  }
}

@Module()
@UseHttp({ handlers: [ListUsers] })
class ApiModule {}

@Module()
@UseModule(ApiModule)
@UseUi({ path: "/", routes: [RequestModule, SlowModule, BoomModule] })
class AppModule {}

const counts = () => ({ ...requestResources });

describe("concurrent page requests", () => {
  it("give concurrent requests their own request-lifetime values and release each", async () => {
    Object.assign(requestResources, { acquired: 0, released: 0, sequence: 0 });
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const [first, second] = await Promise.all([app.get("/request"), app.get("/request")]);
      const fact = (response: { body: string }, name: string) =>
        new RegExp(`class="${name}"><!--\\[-->([^<]*)`).exec(response.body)![1]!;
      const loads = [first, second].map((response) => fact(response, "load"));
      const hooks = [first, second].map((response) => fact(response, "hook"));
      expect(new Set(loads).size).toBe(2);
      // The component query shares the request's operation with load(): one value per request.
      expect(hooks).toEqual(loads.map((load) => load.replace("load:", "hook:")));
      expect(counts()).toMatchObject({ acquired: 2, released: 2 });
    } finally {
      await app.close();
    }
  });

  it("release the request's values when the render fails", async () => {
    Object.assign(requestResources, { acquired: 0, released: 0, sequence: 0 });
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await app.get("/boom");
      expect(response.status).toBe(500);
      expect(counts()).toMatchObject({ acquired: 1, released: 1 });
    } finally {
      await app.close();
    }
  });

  it("stop an abandoned request's work and release its values", async () => {
    Object.assign(requestResources, { acquired: 0, released: 0, sequence: 0 });
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      await app.abandon("/slow", 50);
      expect(counts()).toMatchObject({ acquired: 1, released: 1 });
    } finally {
      await app.close();
    }
  });

  it("serve API handlers and pages from one application", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const api = await app.get("/api/users");
      expect(api.status).toBe(200);
      expect(JSON.parse(api.body)).toEqual([{ id: 1 }, { id: 2 }]);
      const page = await app.get("/boom");
      expect(page.status).toBe(500);
      expect((await app.get("/nowhere")).status).toBe(404);
    } finally {
      await app.close();
    }
  });
});
